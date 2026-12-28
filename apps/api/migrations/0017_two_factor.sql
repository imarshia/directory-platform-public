-- Better Auth two-factor (TOTP) plugin tables. NOT applied automatically:
-- Deploy Admin with migrations ticked only after explicit owner approval.
ALTER TABLE "user" ADD COLUMN "twoFactorEnabled" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "twoFactor" (
  "id" TEXT PRIMARY KEY,
  "secret" TEXT NOT NULL,
  "backupCodes" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "verified" INTEGER NOT NULL DEFAULT 1,
  "failedVerificationCount" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TEXT
);
CREATE INDEX idx_two_factor_user ON "twoFactor"("userId");
CREATE INDEX idx_two_factor_secret ON "twoFactor"("secret");
