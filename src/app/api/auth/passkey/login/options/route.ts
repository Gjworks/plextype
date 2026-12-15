import { defineApi } from "@/core/action/defineApi";
import { beginPasskeyLogin } from "@/modules/user/passkey/ceremony";

// 패스키 로그인을 시작한다. 누구나 부를 수 있으므로 IP당 5분에 30번까지만 챌린지를 만든다.
export const POST = defineApi({
  name: "passkey.loginOptions",
  auth: "guest",
  rateLimit: { limit: 30, window: 300, by: "ip" },
  handler: ({ request }) => beginPasskeyLogin(request),
});
