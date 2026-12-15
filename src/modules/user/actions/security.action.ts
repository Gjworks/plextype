"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";

import { ActionError, defineAction } from "@/core/action/defineAction";
import { verify } from "@/core/utils/auth/jwtAuth";
import { getAuthSettingsRuntimeAction } from "@/modules/user/actions/auth-settings";
import { isFreshLogin } from "@/modules/user/passkey/ceremony";
import { PASSKEY_SECURITY_PATH } from "@/modules/user/passkey/paths";
import * as passkeyQuery from "./passkey.query";
import * as sessionQuery from "./session.query";
import type { SecurityOverview } from "./security.type";

// 지금 요청을 보낸 기기의 세션 id. 액세스 토큰의 sid다.
async function currentSessionId(userId: number) {
  const accessToken = (await cookies()).get("accessToken")?.value;
  const verified = accessToken ? await verify(accessToken) : null;
  return { accessToken, sessionId: verified?.id === userId ? verified.sid : null };
}

// 로그인·보안 화면에 보일 값: 로그인된 기기 목록과 등록한 패스키.
export const getMySecurityAction = defineAction({
  name: "user.security",
  auth: "member",
  handler: async ({ viewer }) => {
    const userId = viewer!.id;
    const [{ accessToken, sessionId }, sessions, settings] = await Promise.all([
      currentSessionId(userId),
      sessionQuery.findActiveSessionsByUserId(userId),
      getAuthSettingsRuntimeAction(),
    ]);
    const [passkeys, freshLogin] = await Promise.all([
      settings.passkeyEnabled ? passkeyQuery.findPasskeysByUserId(userId) : [],
      isFreshLogin(accessToken, userId),
    ]);
    const data: SecurityOverview = {
      sessions: sessions
        .map((session) => ({
          id: session.id,
          current: session.id === sessionId,
          client: session.client,
          userAgent: session.userAgent,
          ip: session.ip,
          createdAt: session.createdAt.toISOString(),
          lastUsedAt: session.lastUsedAt.toISOString(),
        }))
        // 지금 기기를 맨 위에 둔다.
        .sort((a, b) => Number(b.current) - Number(a.current)),
      passkeyEnabled: settings.passkeyEnabled,
      passkeys: passkeys.map((passkey) => ({
        id: passkey.id,
        name: passkey.name,
        createdAt: passkey.createdAt.toISOString(),
        lastUsedAt: passkey.lastUsedAt?.toISOString() ?? null,
      })),
      freshLogin,
    };
    return { success: true, type: "success" as const, message: "", data };
  },
});

// 다른 기기 하나를 로그아웃시킨다. 그 기기의 토큰은 바로 거절된다.
// 지금 기기는 받지 않는다: 쿠키까지 지워야 하므로 로그아웃(/api/auth/logout)이 한다.
export const revokeMySessionAction = defineAction({
  name: "user.revokeSession",
  auth: "member",
  input: z.object({ sessionId: z.string().min(1).max(36) }),
  audit: ({ input }) => ({ targetType: "session", targetId: input.sessionId, summary: "기기 로그아웃" }),
  handler: async ({ input, viewer }) => {
    const { sessionId } = await currentSessionId(viewer!.id);
    if (input.sessionId === sessionId) throw new ActionError("지금 사용 중인 기기는 로그아웃 메뉴로 로그아웃해주세요.");
    const { count } = await sessionQuery.deleteSessionOfUser(input.sessionId, viewer!.id);
    if (!count) throw new ActionError("이미 로그아웃된 기기입니다.");
    revalidatePath(PASSKEY_SECURITY_PATH);
    return { success: true, type: "success" as const, message: "기기를 로그아웃했습니다." };
  },
});

// 지금 기기만 남기고 모두 로그아웃시킨다.
export const revokeOtherSessionsAction = defineAction({
  name: "user.revokeOtherSessions",
  auth: "member",
  audit: () => ({ targetType: "session", summary: "다른 기기 모두 로그아웃" }),
  handler: async ({ viewer }) => {
    const { sessionId } = await currentSessionId(viewer!.id);
    // 지금 세션을 알 수 없으면 남길 기기를 정할 수 없다. 모두 지워 자신까지 로그아웃시키지 않는다.
    if (!sessionId) throw new ActionError("지금 기기의 로그인 상태를 확인하지 못했습니다. 새로 고친 뒤 다시 시도해주세요.");
    const { count } = await sessionQuery.deleteOtherSessionsOfUser(viewer!.id, sessionId);
    revalidatePath(PASSKEY_SECURITY_PATH);
    return { success: true, type: "success" as const, message: count ? `다른 기기 ${count}대를 로그아웃했습니다.` : "로그인된 다른 기기가 없습니다." };
  },
});

// 등록한 패스키를 지운다. 그 패스키로는 더 로그인할 수 없다(기기에 남은 패스키는 회원이 기기에서 지운다).
export const deleteMyPasskeyAction = defineAction({
  name: "user.deletePasskey",
  auth: "member",
  input: z.object({ id: z.coerce.number().int().positive() }),
  audit: ({ input }) => ({ targetType: "passkey", targetId: input.id, summary: "패스키 삭제" }),
  handler: async ({ input, viewer }) => {
    const { count } = await passkeyQuery.deletePasskeyOfUser(input.id, viewer!.id);
    if (!count) throw new ActionError("이미 삭제된 패스키입니다.");
    revalidatePath(PASSKEY_SECURITY_PATH);
    return { success: true, type: "success" as const, message: "패스키를 삭제했습니다." };
  },
});

// 본인 재확인 화면에 보일 값.
// hasPasskey: 이 회원이 패스키로 확인할 수 있는지. 없으면 화면은 비밀번호만 받는다.
// accountId·nickName: 누구로 확인하는지 화면에 적는다.
// adminInterval: 관리자 재확인을 켠 사이트의 관리자에게만 주는 재확인 주기(예: "12h"). 화면이 다시 묻기까지의 시간을 안내한다.
export const getReverifyOverviewAction = defineAction({
  name: "user.reverifyOverview",
  auth: "member",
  handler: async ({ viewer }) => {
    const settings = await getAuthSettingsRuntimeAction();
    const hasPasskey = settings.passkeyEnabled && await passkeyQuery.countPasskeysByUserId(viewer!.id) > 0;
    const adminInterval = viewer!.isAdmin && settings.adminReverifyEnabled ? settings.adminReverifyInterval : null;
    return { success: true, type: "success" as const, message: "", data: { hasPasskey, accountId: viewer!.accountId, nickName: viewer!.nickName ?? null, adminInterval } };
  },
});
