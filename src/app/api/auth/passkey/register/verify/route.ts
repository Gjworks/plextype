import { z } from "zod";

import { defineApi } from "@/core/action/defineApi";
import { recordAudit } from "@/core/utils/audit/audit";
import { finishPasskeyRegistration } from "@/modules/user/passkey/ceremony";
import { PASSKEY_SECURITY_PATH } from "@/modules/user/passkey/paths";
import { revalidatePath } from "next/cache";

const base64Url = z.string().min(1).max(8192).regex(/^[A-Za-z0-9_-]+$/);

// 브라우저가 만든 패스키를 검증하고 회원의 계정에 저장한다.
export const POST = defineApi({
  name: "passkey.register",
  auth: "member",
  rateLimit: { limit: 10, window: 300 },
  input: z.object({
    challengeId: z.string().min(1).max(64),
    name: z.string().trim().min(1, "패스키 이름을 입력해주세요.").max(80),
    transports: z.array(z.string().max(20)).max(8).default([]),
    response: z.object({ clientDataJSON: base64Url, authenticatorData: base64Url, publicKey: base64Url, algorithm: z.number().int() }),
  }),
  handler: async ({ request, input, viewer }) => {
    const passkey = await finishPasskeyRegistration(request, viewer!.id, input);
    // 계정에 새 로그인 수단이 생기는 일이라 누가 언제 했는지 남긴다.
    await recordAudit({ action: "passkey.register", actor: { id: viewer!.id, accountId: viewer!.accountId }, targetType: "passkey", targetId: String(passkey.id), summary: "패스키 등록" });
    revalidatePath(PASSKEY_SECURITY_PATH);
    return { id: passkey.id };
  },
});
