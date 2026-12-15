import { cookies, headers } from "next/headers";

import { ActionError, type ConfirmIdentityRule } from "@/core/action/pipeline";
import { verify } from "@/core/utils/auth/jwtAuth";
import { timeToSeconds } from "@/core/utils/date/timeToSeconds";
import prisma from "@/core/utils/db/prisma";
import redisClient from "@/core/utils/redis/redis";
import { getAuthSettingsRuntimeAction } from "@/modules/user/actions/auth-settings";

import { REVERIFY_REQUIRED_CODE, SENSITIVE_REVERIFY_SECONDS, adminReverifyWindow, isVerificationStale, loginCountsForAdmin } from "./reverifyPolicy";

// 본인 재확인의 서버 쪽 상태: 이미 로그인한 회원이 패스키나 비밀번호로 마지막에 본인 확인을 한 시각을 기기 세션마다 본다.
// 쓰는 곳은 둘이다.
// 1. 액션·API가 직접 요구한다: defineAction·defineApi의 confirmIdentity, 또는 confirmIdentityRejection(). 사이트 설정과 관계없이 동작한다.
// 2. 관리자 재확인: 인증 설정의 "관리자 재확인"(adminReverifyEnabled)을 켠 사이트에서만 동작한다.
//    - 관리자 화면(/admin)과 관리자 액션은 마지막 본인 확인이 재확인 주기(adminReverifyInterval)보다 오래되면 막힌다.
//    - 되돌리기 어려운 관리자 작업은 주기와 관계없이 SENSITIVE_REVERIFY_SECONDS 안의 확인을 요구한다.
// 본인 확인 시각은 로그인한 시각(UserSession.createdAt)과 재확인한 시각(Redis) 가운데 늦은 쪽이다.
// 다만 관리자 재확인과 loginCounts: false인 요구는 패스키를 등록한 회원의 로그인을 치지 않아, 로그인한 뒤 따로 확인을 받는다(loginCountsForAdmin).
// 재확인 시각을 Redis에만 두므로 Redis가 비면 다시 묻는다.

export type ReverifySubject = { id: number; isAdmin: boolean; sessionId?: string | null };

const verifiedKey = (sessionId: string) => `auth:reverified:${sessionId}`;

// 확인 시각을 보관하는 시간(초). 이보다 긴 within이나 재확인 주기를 주어도 이 시간이 지나면 다시 묻는다.
const VERIFIED_RECORD_TTL_SECONDS = 30 * 24 * 60 * 60;

// 이 기기 세션에서 방금 본인 확인을 했다고 남긴다.
export async function markSessionVerified(sessionId: string) {
  await redisClient.set(verifiedKey(sessionId), String(Date.now()), "EX", VERIFIED_RECORD_TTL_SECONDS);
}

// 마지막으로 본인 확인을 한 시각(ms). 세션이 없거나 확인한 적이 없으면 null.
// loginCounts: false면 패스키를 쓸 수 있는 회원의 로그인을 확인으로 치지 않는다.
export async function sessionVerifiedAt(sessionId: string, userId: number, { loginCounts = true } = {}) {
  const [session, stored, hasPasskey] = await Promise.all([
    prisma.userSession.findFirst({ where: { id: sessionId, userId }, select: { createdAt: true } }),
    redisClient.get(verifiedKey(sessionId)).catch(() => null),
    loginCounts ? false : canUsePasskey(userId),
  ]);
  if (!session) return null;
  const loginAt = loginCountsForAdmin(hasPasskey) ? session.createdAt.getTime() : 0;
  return Math.max(loginAt, Number(stored) || 0) || null;
}

// 이 회원이 패스키로 본인 확인을 할 수 있는지: 사이트가 패스키를 켰고 등록한 패스키가 있다.
async function canUsePasskey(userId: number) {
  if (!(await getAuthSettingsRuntimeAction()).passkeyEnabled) return false;
  return await prisma.userPasskey.count({ where: { userId } }) > 0;
}

type StaleSubject = Pick<ReverifySubject, "id" | "sessionId">;

async function stale(subject: StaleSubject, windowSeconds: number, loginCounts = false) {
  // 세션을 알 수 없는 요청은 확인 시각도 알 수 없으므로 확인하지 않은 것으로 본다.
  if (!subject.sessionId) return true;
  return isVerificationStale(await sessionVerifiedAt(subject.sessionId, subject.id, { loginCounts }), windowSeconds);
}

// 최근 within초 안에 본인 확인을 했는지. 액션·API가 직접 요구하는 재확인의 판정이며 회원과 관리자에게 똑같이 적용한다.
export const identityConfirmRequired = (subject: StaleSubject, rule: ConfirmIdentityRule) => (
  stale(subject, rule.within, rule.loginCounts ?? true)
);

// 관리자 화면과 관리자 액션을 쓰기 전에 다시 본인 확인을 받아야 하는지.
export async function adminReverifyRequired(subject: ReverifySubject) {
  if (!subject.isAdmin) return false;
  const settings = await getAuthSettingsRuntimeAction();
  if (!settings.adminReverifyEnabled) return false;
  return stale(subject, adminReverifyWindow(timeToSeconds(settings.adminReverifyInterval)));
}

// 되돌리기 어려운 관리자 작업 전에 다시 본인 확인을 받아야 하는지.
export async function sensitiveReverifyRequired(subject: ReverifySubject) {
  if (!subject.isAdmin) return false;
  const settings = await getAuthSettingsRuntimeAction();
  if (!settings.adminReverifyEnabled) return false;
  return stale(subject, SENSITIVE_REVERIFY_SECONDS);
}

// 지금 요청을 보낸 회원. defineAction·defineApi를 거치지 않는 서버 액션이 재확인 여부를 물을 때 쓴다.
// 앱은 Authorization 헤더로, 웹은 accessToken 쿠키로 같은 액세스 토큰을 보낸다(src/core/action/viewer.ts와 같은 순서).
export async function currentReverifySubject(): Promise<ReverifySubject | null> {
  const header = (await headers()).get("authorization");
  const token = header?.match(/^Bearer (.+)$/i)?.[1] || (await cookies()).get("accessToken")?.value;
  const verified = token ? await verify(token) : null;
  return verified?.id ? { id: verified.id, isAdmin: Boolean(verified.isAdmin), sessionId: verified.sid } : null;
}

// defineAction·defineApi를 거치지 않는 관리자 확인(requireAdmin, getAdminSession)이 쓴다.
// 설정이 꺼진 사이트에서는 토큰을 다시 검증하지 않고 바로 끝난다.
export async function currentAdminReverifyRequired() {
  if (!(await getAuthSettingsRuntimeAction()).adminReverifyEnabled) return false;
  const subject = await currentReverifySubject();
  return !subject || adminReverifyRequired(subject);
}

export const ADMIN_REVERIFY_MESSAGE = "관리자 기능을 쓰려면 본인 확인이 필요합니다. 화면을 새로 고쳐 확인해주세요.";
export const SENSITIVE_REVERIFY_MESSAGE = "이 작업은 본인 확인이 필요합니다. 확인한 뒤 다시 시도해주세요.";

export const reverifyError = (message: string) => new ActionError(message, { status: 403, code: REVERIFY_REQUIRED_CODE });

// 관리자 규칙(auth: "admin")을 통과한 요청에 쓴다. 재확인이 필요하면 REVERIFY_REQUIRED로 거절한다.
export async function assertAdminVerified(subject: ReverifySubject) {
  if (await adminReverifyRequired(subject)) throw reverifyError(ADMIN_REVERIFY_MESSAGE);
}

// defineAction을 쓰지 않는 서버 액션이 되돌리기 어려운 작업 앞에서 부른다.
// 재확인이 필요하면 그대로 돌려줄 실패 응답을, 필요 없으면 null을 준다.
export async function sensitiveReverifyRejection() {
  if (!(await getAuthSettingsRuntimeAction()).adminReverifyEnabled) return null;
  const subject = await currentReverifySubject();
  if (!subject || !await sensitiveReverifyRequired(subject)) return null;
  return { success: false as const, type: "error" as const, code: REVERIFY_REQUIRED_CODE, message: SENSITIVE_REVERIFY_MESSAGE };
}

// defineAction·defineApi의 confirmIdentity가 쓴다. 본인 확인이 rule.within초보다 오래되었으면 REVERIFY_REQUIRED로 거절한다.
export async function assertIdentityConfirmed(subject: StaleSubject, rule: ConfirmIdentityRule) {
  if (await identityConfirmRequired(subject, rule)) throw reverifyError(SENSITIVE_REVERIFY_MESSAGE);
}

// defineAction을 쓰지 않는 서버 액션이 본인 재확인을 요구할 때 부른다. 사이트 설정과 관계없이 동작한다.
// 재확인이 필요하거나 로그인하지 않았으면 그대로 돌려줄 실패 응답을, 통과하면 null을 준다.
export async function confirmIdentityRejection(rule: ConfirmIdentityRule) {
  const subject = await currentReverifySubject();
  if (subject && !await identityConfirmRequired(subject, rule)) return null;
  return { success: false as const, type: "error" as const, code: REVERIFY_REQUIRED_CODE, message: SENSITIVE_REVERIFY_MESSAGE };
}
