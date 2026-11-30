import "dotenv/config";
import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const databaseUrl = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(databaseUrl.hostname)) throw new Error("Password recovery integration tests require a local PostgreSQL host");
const setup = new PrismaClient();
const database = `fantasy_recovery_test_${Date.now()}`;
await setup.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
await setup.$disconnect();
databaseUrl.pathname = `/${database}`;
process.env.DATABASE_URL = databaseUrl.toString();
process.env.DIRECT_URL = databaseUrl.toString();
process.env.RECOVERY_CODE_SECRET ??= "isolated-integration-test-recovery-secret";
const migration = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy", "--schema", "backend/prisma/schema.prisma"], { env: process.env, encoding: "utf8" });
assert.equal(migration.status, 0, migration.stderr);
const [{ app }, { prisma }] = await Promise.all([import("../src/app.js"), import("../src/lib/prisma.js")]);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const port = (server.address() as { port: number }).port;
const call = async (path: string, method = "GET", body?: unknown, token?: string) => {
  const response = await fetch(`http://127.0.0.1:${port}/api${path}`, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: response.status === 204 ? null : await response.json() as any };
};

test("registration, admin retrieval, one-time recovery, rotation and session revocation", async () => {
  const suffix = Math.random().toString(36).slice(2);
  const admin = await prisma.user.create({ data: { email: `admin-${suffix}@example.test`, name: "Recovery Admin", role: "ADMIN", passwordHash: "unused" } });
  const legacy = await prisma.user.create({ data: { email: `legacy-${suffix}@example.test`, name: "Legacy Member", passwordHash: "unused" } });
  const adminLogin = await call("/auth/login", "POST", { email: admin.email, password: "unused" });
  assert.equal(adminLogin.status, 401);
  const bcrypt = await import("bcrypt");
  await prisma.user.update({ where: { id: admin.id }, data: { passwordHash: await bcrypt.default.hash("AdminPassword123", 12) } });
  const signedInAdmin = await call("/auth/login", "POST", { email: admin.email, password: "AdminPassword123" });
  assert.equal(signedInAdmin.status, 200);
  const adminToken = signedInAdmin.data.token as string;

  const registered = await call("/auth/register", "POST", { name: "New Member", email: `new-${suffix}@example.test`, password: "MemberPassword123" });
  assert.equal(registered.status, 201);
  const userId = registered.data.user.id as string;
  const oldSession = registered.data.token as string;

  const recoveryRows = await call("/admin/recovery-codes", "GET", undefined, adminToken);
  assert.equal(recoveryRows.status, 200);
  assert.ok(recoveryRows.data.some((row: any) => row.user.id === legacy.id));
  assert.ok(await prisma.passwordRecoveryCode.findUnique({ where: { userId: legacy.id } }));
  assert.ok(!JSON.stringify(recoveryRows.data).includes("encryptedCode"));
  const initial = await call(`/admin/recovery-codes/${userId}/reveal`, "GET", undefined, adminToken);
  assert.equal(initial.status, 200);
  assert.match(initial.data.code as string, /^FSP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  const base = { identifier: `new-${suffix}@example.test`, password: "UpdatedPassword123", confirmPassword: "UpdatedPassword123" };
  assert.equal((await call("/auth/recover-password", "POST", { ...base, code: "FSP-AAAA-AAAA-AAAA" })).status, 400);
  assert.equal((await call("/auth/recover-password", "POST", { ...base, code: initial.data.code })).status, 200);
  assert.equal((await call("/auth/me", "GET", undefined, oldSession)).status, 401);
  assert.equal((await call("/auth/recover-password", "POST", { ...base, code: initial.data.code })).status, 400);

  const rotated = await call(`/admin/recovery-codes/${userId}/reveal`, "GET", undefined, adminToken);
  assert.equal(rotated.status, 200);
  assert.notEqual(rotated.data.code, initial.data.code);
  const forcedRotation = await call(`/admin/recovery-codes/${userId}/generate`, "POST", {}, adminToken);
  assert.equal(forcedRotation.status, 200);
  assert.notEqual(forcedRotation.data.code, rotated.data.code);
  assert.equal((await call("/auth/recover-password", "POST", { ...base, code: rotated.data.code })).status, 400);
  assert.equal((await call("/auth/recover-password", "POST", { ...base, code: forcedRotation.data.code })).status, 200);
  assert.equal((await call("/auth/login", "POST", { email: base.identifier, password: "UpdatedPassword123" })).status, 200);
  assert.equal((await call("/auth/login", "POST", { email: base.identifier, password: "MemberPassword123" })).status, 401);
});

test.after(async () => { await prisma.$disconnect(); await new Promise<void>(resolve => server.close(() => resolve())); });
