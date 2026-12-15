CREATE TABLE "UserPasskey" (
  "id" SERIAL NOT NULL,
  "userId" INTEGER NOT NULL,
  "credentialId" VARCHAR(1366) NOT NULL,
  "publicKey" TEXT NOT NULL,
  "algorithm" INTEGER NOT NULL,
  "signCount" BIGINT NOT NULL DEFAULT 0,
  "transports" TEXT[],
  "name" VARCHAR(80) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),

  CONSTRAINT "UserPasskey_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserPasskey_credentialId_key" ON "UserPasskey"("credentialId");
CREATE INDEX "idx_user_passkey_user" ON "UserPasskey"("userId");

ALTER TABLE "UserPasskey" ADD CONSTRAINT "UserPasskey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
