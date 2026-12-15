import { z } from "zod";

import { ActionError, defineApi } from "@/core/action/defineApi";
import { recordAudit } from "@/core/utils/audit/audit";
import { markSessionVerified } from "@/core/utils/auth/reverify";
import { finishPasskeyReverify } from "@/modules/user/passkey/ceremony";

const base64Url = z.string().min(1).max(8192).regex(/^[A-Za-z0-9_-]+$/);

// 패스키 응답을 검증하고 이 기기 세션에 본인 확인 시각을 남긴다. 세션은 새로 발급하지 않는다.
export const POST = defineApi({
  name: "reverify.passkey",
  auth: "member",
  rateLimit: { limit: 20, window: 300 },
  input: z.object({
    challengeId: z.string().min(1).max(64),
    credentialId: base64Url.max(1366),
    userHandle: base64Url.max(200).nullish(),
    response: z.object({ clientDataJSON: base64Url, authenticatorData: base64Url, signature: base64Url }),
  }),
  handler: async ({ request, input, viewer }) => {
    if (!viewer!.sessionId) throw new ActionError("로그인 상태를 확인하지 못했습니다. 다시 로그인해주세요.", { status: 401, code: "UNAUTHORIZED" });
    await finishPasskeyReverify(request, viewer!.id, input);
    await markSessionVerified(viewer!.sessionId);
    await recordAudit({ action: "auth.reverify", actor: { id: viewer!.id, accountId: viewer!.accountId }, targetType: "session", targetId: viewer!.sessionId, summary: "패스키로 본인 재확인" });
    return { verified: true };
  },
});
