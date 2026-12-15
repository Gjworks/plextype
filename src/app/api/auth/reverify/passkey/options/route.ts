import { defineApi } from "@/core/action/defineApi";
import { beginPasskeyReverify } from "@/modules/user/passkey/ceremony";

// 로그인한 회원이 자기 패스키로 본인 재확인을 시작한다(src/core/utils/auth/reverify.ts). 등록한 패스키가 없으면 NO_PASSKEY(404)다.
export const POST = defineApi({
  name: "reverify.passkeyOptions",
  auth: "member",
  rateLimit: { limit: 30, window: 300 },
  handler: ({ request, viewer }) => beginPasskeyReverify(request, viewer!.id),
});
