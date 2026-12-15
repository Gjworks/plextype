import { z } from "zod";

import { defineApi } from "@/core/action/defineApi";
import { beginPasskeyRegistration } from "@/modules/user/passkey/ceremony";

// 로그인한 회원이 패스키를 등록하기 시작한다. 방금 로그인한 세션이 아니면 password가 있어야 한다.
// 비밀번호를 맞혀 보는 데 쓰이지 않게 회원당 5분에 10번까지만 받는다.
export const POST = defineApi({
  name: "passkey.registerOptions",
  auth: "member",
  rateLimit: { limit: 10, window: 300 },
  input: z.object({ password: z.string().max(200).optional() }),
  handler: ({ request, input, viewer }) => beginPasskeyRegistration(request, viewer!.id, request.cookies.get("accessToken")?.value, input.password || undefined),
});
