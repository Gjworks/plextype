import { NextResponse } from "next/server";
import { z } from "zod";

import { ActionError, defineApi } from "@/core/action/defineApi";
import { issueLoginSession } from "@/core/utils/auth/loginSession";
import { wantsRememberLogin } from "@/core/utils/auth/rememberLogin";
import { runGuards } from "@/core/utils/trigger/hookHub";
import { finishPasskeyLogin } from "@/modules/user/passkey/ceremony";
import { clientIp } from "@/modules/user/social/flow";

const base64Url = z.string().min(1).max(8192).regex(/^[A-Za-z0-9_-]+$/);

// 패스키 응답을 검증하고 로그인 세션을 발급한다. 비밀번호 로그인(/api/auth/signin)과 같은 guard와 계정 상태 검사를 거친다.
export const POST = defineApi({
  name: "passkey.login",
  auth: "guest",
  rateLimit: { limit: 20, window: 300, by: "ip" },
  input: z.object({
    challengeId: z.string().min(1).max(64),
    credentialId: base64Url.max(1366),
    userHandle: base64Url.max(200).nullish(),
    // 로그인 화면의 "로그인 유지". 화면을 거치지 않고 온 요청(홈 화면 앱 등)이 직접 넘길 때 쓴다.
    remember: z.boolean().optional(),
    response: z.object({ clientDataJSON: base64Url, authenticatorData: base64Url, signature: base64Url }),
  }),
  handler: async ({ request, input }) => {
    const user = await finishPasskeyLogin(request, input);
    const ip = clientIp(request.headers);

    const rejection = await runGuards("auth.signingIn", { input: { accountId: user.accountId, ip, client: "web" } });
    if (rejection) throw new ActionError(rejection.message, { status: 403, code: "SIGNIN_REJECTED" });

    const status = user.status || "active";
    if (!user.isAdmin && status !== "active") {
      throw new ActionError(status === "pending" ? "관리자 승인 후 로그인할 수 있습니다." : "현재 사용할 수 없는 계정입니다.", { status: 403, code: "INACTIVE_ACCOUNT" });
    }

    const response = NextResponse.json({ success: true, type: "success", message: "", data: { userInfo: { id: user.id, accountId: user.accountId, nickName: user.nickName, isAdmin: user.isAdmin } } });
    await issueLoginSession(response, user, {
      ip,
      source: "passkey",
      notify: "web",
      remember: input.remember === true || wantsRememberLogin(request.cookies),
      userAgent: request.headers.get("user-agent"),
    });
    return response;
  },
});
