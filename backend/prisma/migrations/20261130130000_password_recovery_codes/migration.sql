ALTER TYPE "AdminActionType" ADD VALUE 'RECOVERY_CODE_ADMIN_GENERATED';

CREATE TABLE "PasswordRecoveryCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "encryptedCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    CONSTRAINT "PasswordRecoveryCode_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "PasswordRecoveryEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordRecoveryEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PasswordRecoveryCode_userId_key" ON "PasswordRecoveryCode"("userId");
CREATE UNIQUE INDEX "PasswordRecoveryCode_codeHash_key" ON "PasswordRecoveryCode"("codeHash");
CREATE INDEX "PasswordRecoveryCode_usedAt_createdAt_idx" ON "PasswordRecoveryCode"("usedAt", "createdAt");
CREATE INDEX "PasswordRecoveryEvent_userId_createdAt_idx" ON "PasswordRecoveryEvent"("userId", "createdAt");
ALTER TABLE "PasswordRecoveryCode" ADD CONSTRAINT "PasswordRecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
