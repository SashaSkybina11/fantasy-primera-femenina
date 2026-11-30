import "dotenv/config";

function required(name: string, fallback?: string) {
  const value = process.env[name] ?? fallback;
  if (!value)
    throw new Error(`Не задана обязательная переменная окружения ${name}`);
  return value;
}

export const env = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET"),
  // Keep existing deployments bootable; configure a dedicated value in production.
  recoveryCodeSecret: required("RECOVERY_CODE_SECRET", process.env.JWT_SECRET),
  frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:5173",
  isProduction:
    process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL),
  blobReadWriteToken: process.env.AVATAR_BLOB_READ_WRITE_TOKEN,
  supportBlobReadWriteToken: process.env.SUPPORT_BLOB_READ_WRITE_TOKEN ?? process.env.BLOB_READ_WRITE_TOKEN,
  supportBlobStoreId: process.env.SUPPORT_BLOB_STORE_ID ?? process.env.BLOB_STORE_ID,
  cronSecret: process.env.CRON_SECRET,
};
