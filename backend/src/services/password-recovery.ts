import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";
import type { Prisma } from "@prisma/client";

const key = createHash("sha256").update(env.recoveryCodeSecret).digest();
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function makeRecoveryCode() {
  const bytes = randomBytes(12);
  const chars = Array.from(bytes, byte => alphabet[byte % alphabet.length]);
  return `FSP-${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}
export function normalizeRecoveryCode(value: string) { return value.toUpperCase().replace(/[^A-Z0-9]/g, ""); }
export function recoveryHash(value: string) { return createHash("sha256").update(normalizeRecoveryCode(value)).digest("hex"); }
export function sameRecoveryCode(a: string, b: string) {
  const left = Buffer.from(recoveryHash(a), "hex"); const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}
export function encryptRecoveryCode(code: string) {
  const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}
export function decryptRecoveryCode(value: string) {
  const [iv, tag, data] = value.split(".");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export async function createRecoveryCode(tx: Prisma.TransactionClient, userId: string) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = makeRecoveryCode(); const codeHash = recoveryHash(code);
    try {
      await tx.passwordRecoveryCode.upsert({
        where: { userId },
        create: { userId, codeHash, encryptedCode: encryptRecoveryCode(code) },
        update: { codeHash, encryptedCode: encryptRecoveryCode(code), createdAt: new Date(), usedAt: null, attempts: 0, lockedUntil: null },
      });
      return code;
    } catch (error) {
      if (attempt === 4) throw error;
    }
  }
  throw new Error("Could not create recovery code");
}
