import { SignJWT, jwtVerify } from "jose";
import { createHmac, randomUUID } from "node:crypto";
import prisma from "@/core/utils/db/prisma";
import redis from "@/core/utils/redis/redis";
import { hashRefreshToken } from "./refreshToken";
import { timeToSeconds } from "@/core/utils/date/timeToSeconds";

type TokenType = "access" | "refresh";
interface BaseTokenPayload {
  id: number; accountId: string; isAdmin: boolean | null;
  groups?: number[]; nickName?: string | null; tokenType: TokenType; exp: number;
  sessionVersion: string; credentialVersion: string;
  // 이 토큰이 속한 기기 세션(UserSession)의 id.
  sid: string;
}
// reused: 서명과 세션은 맞지만 이미 다른 값으로 갱신된 리프레시 토큰.
type Inspection<T> = { status: "valid"; payload: T } | { status: "reused"; sessionId: string } | { status: "invalid" };
const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters long");
  return new TextEncoder().encode(secret);
};
const sessionKey = (id: number) => `auth:version:${id}`;
const credentialVersion = (password: string) => createHmac("sha256", getJwtSecret()).update(password).digest("hex");

// 회원의 모든 기기 세션을 끝낸다(강제 로그아웃, 계정 정지, 동시 로그인 금지).
// Version keys deliberately do not expire: deleting Redis state fails closed for old tokens.
export async function revokeUserSessions(id: number) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid user ID");
  await redis.set(sessionKey(id), randomUUID());
  await prisma.userSession.deleteMany({ where: { userId: id } });
}
// 기기 하나의 세션만 끝낸다. 그 세션의 액세스·리프레시 토큰은 바로 거절되고 다른 기기는 그대로 로그인되어 있다.
export async function revokeSession(sessionId: string) {
  await prisma.userSession.deleteMany({ where: { id: sessionId } });
}
async function issue(payload: object, tokenType: TokenType, expiresIn: string | undefined) {
  const id = (payload as { id: number }).id;
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Invalid user ID");
  if (typeof (payload as { sid?: unknown }).sid !== "string" || !(payload as { sid: string }).sid) throw new Error("Session ID required");
  const user = await prisma.user.findUnique({ where: { id }, select: { password: true, status: true } });
  if (!user || (user.status && user.status !== "active")) throw new Error("Inactive account");
  await redis.set(sessionKey(id), randomUUID(), "NX");
  const version = await redis.get(sessionKey(id));
  if (!version) throw new Error("Session store unavailable");
  const expected = payload as Partial<BaseTokenPayload>;
  if (expected.sessionVersion && expected.sessionVersion !== version) throw new Error("Session revoked");
  if (expected.credentialVersion && expected.credentialVersion !== credentialVersion(user.password)) throw new Error("Credentials changed");
  const duration = tokenType === "access" ? Math.min(timeToSeconds(expiresIn || "1h"), 3600) : timeToSeconds(expiresIn || "4h");
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Invalid token lifetime");
  return new SignJWT({ ...payload, tokenType, sessionVersion: version, credentialVersion: credentialVersion(user.password) })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuedAt().setJti(randomUUID())
    .setExpirationTime(Math.floor(Date.now() / 1000) + duration).sign(getJwtSecret());
}
async function inspect<T extends BaseTokenPayload>(token: string, tokenType: TokenType): Promise<Inspection<T>> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), { algorithms: ["HS256"], requiredClaims: ["exp", "iat", "jti"] });
    if (payload.tokenType !== tokenType || !Number.isSafeInteger(payload.id) || Number(payload.id) <= 0 || typeof payload.sessionVersion !== "string" || typeof payload.sid !== "string") return { status: "invalid" };
    const id = Number(payload.id);
    const sid = payload.sid;
    const [user, version] = await Promise.all([
      prisma.user.findUnique({ where: { id }, select: { accountId: true, nickName: true, password: true, status: true, isAdmin: true, userGroups: { select: { groupId: true } },
        sessions: { where: { id: sid }, select: { refreshTokenHash: true, expiresAt: true } } } }),
      redis.get(sessionKey(id)),
    ]);
    if (!user || (user.status && user.status !== "active") || !version || version !== payload.sessionVersion) return { status: "invalid" };
    if (payload.credentialVersion !== credentialVersion(user.password)) return { status: "invalid" };
    const session = user.sessions[0];
    if (!session || session.expiresAt.getTime() <= Date.now()) return { status: "invalid" };
    if (tokenType === "refresh" && session.refreshTokenHash !== hashRefreshToken(token)) return { status: "reused", sessionId: sid };
    return { status: "valid", payload: { ...payload, id, accountId: user.accountId, nickName: user.nickName,
      isAdmin: Boolean(user.isAdmin), groups: user.userGroups.map(g => g.groupId) } as unknown as T };
  } catch {
    return { status: "invalid" };
  }
}
const verifyByType = async <T extends BaseTokenPayload>(token: string, tokenType: TokenType): Promise<T | null> => {
  const result = await inspect<T>(token, tokenType);
  return result.status === "valid" ? result.payload : null;
};
export const sign = (payload: object, expiresIn = process.env.ACCESSTOKEN_EXPIRES_IN) => issue(payload, "access", expiresIn);
export const refresh = (payload: object, expiresIn = process.env.REFRESHTOKEN_EXPIRES_IN) => issue(payload, "refresh", expiresIn);
export const verify = (token: string) => verifyByType<BaseTokenPayload & { tokenType: "access" }>(token, "access");
export const refreshVerify = (token: string) => verifyByType<BaseTokenPayload & { tokenType: "refresh" }>(token, "refresh");
// 갱신할 때 쓴다. refreshVerify와 달리 이미 갱신된 옛 토큰(reused)을 그 밖의 거절과 구분해 돌려준다.
export const inspectRefreshToken = (token: string) => inspect<BaseTokenPayload & { tokenType: "refresh" }>(token, "refresh");
