import { z } from "zod";

import { ActionError, defineApi } from "@/core/action/defineApi";
import { recordAudit } from "@/core/utils/audit/audit";
import { verifyPassword } from "@/core/utils/auth/password";
import { markSessionVerified } from "@/core/utils/auth/reverify";
import { findPasswordAndHandle } from "@/modules/user/actions/passkey.query";

// 비밀번호로 본인 재확인을 한다. 패스키가 없거나 지금 기기에서 쓸 수 없는 회원의 수단이다.
// 로그인된 세션을 가진 사람이 비밀번호를 맞혀 보는 것을 막도록 회원당 5분에 5번까지만 받는다.
export const POST = defineApi({
  name: "reverify.password",
  auth: "member",
  rateLimit: { limit: 5, window: 300 },
  input: z.object({ password: z.string().min(1, "비밀번호를 입력해주세요.").max(200) }),
  handler: async ({ input, viewer }) => {
    if (!viewer!.sessionId) throw new ActionError("로그인 상태를 확인하지 못했습니다. 다시 로그인해주세요.", { status: 401, code: "UNAUTHORIZED" });
    const user = await findPasswordAndHandle(viewer!.id);
    if (!user || !(await verifyPassword(input.password, user.password))) {
      throw new ActionError("비밀번호가 일치하지 않습니다.", { status: 403, code: "PASSWORD_MISMATCH", fieldErrors: { password: "비밀번호가 일치하지 않습니다." } });
    }
    await markSessionVerified(viewer!.sessionId);
    await recordAudit({ action: "auth.reverify", actor: { id: viewer!.id, accountId: viewer!.accountId }, targetType: "session", targetId: viewer!.sessionId, summary: "비밀번호로 본인 재확인" });
    return { verified: true };
  },
});
