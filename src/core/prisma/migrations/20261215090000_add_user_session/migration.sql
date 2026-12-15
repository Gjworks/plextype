CREATE TABLE "UserSession" (
  "id" VARCHAR(36) NOT NULL,
  "userId" INTEGER NOT NULL,
  "refreshTokenHash" VARCHAR(64) NOT NULL,
  "lifetimeSeconds" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "client" VARCHAR(40),
  "userAgent" VARCHAR(255),
  "ip" VARCHAR(64),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_user_session_user" ON "UserSession"("userId");
CREATE INDEX "idx_user_session_expires" ON "UserSession"("expiresAt");

ALTER TABLE "UserSession" ADD CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 회원당 하나뿐이던 리프레시 토큰 해시는 UserSession으로 옮겨 갔다. 이전 토큰에는 sid가 없어 다시 쓸 수 없으므로 값을 옮기지 않는다.
ALTER TABLE "User" DROP COLUMN "refreshToken";
