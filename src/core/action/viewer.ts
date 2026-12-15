import "server-only";
import { cookies, headers } from "next/headers";
import { verify } from "@/core/utils/auth/jwtAuth";
import { clientIpFrom, type Viewer } from "./pipeline";

// 웹은 accessToken 쿠키로, 앱은 Authorization: Bearer 헤더로 같은 액세스 토큰을 보낸다. 헤더가 있으면 헤더를 쓴다.
export async function getViewer(): Promise<Viewer | null> {
  const header = (await headers()).get("authorization");
  const token = header?.match(/^Bearer (.+)$/i)?.[1] || (await cookies()).get("accessToken")?.value;
  const verified = token ? await verify(token) : null;
  if (!verified?.id) return null;
  return {
    id: verified.id,
    accountId: verified.accountId,
    isAdmin: Boolean(verified.isAdmin),
    groups: verified.groups ?? [],
    nickName: verified.nickName,
    sessionId: verified.sid,
  };
}

// 전달 헤더는 프록시가 덮어쓰지 않는 환경에서는 위조할 수 있다. 요청 제한의 단위로만 쓰고 신원 확인에는 쓰지 않는다.
export async function getClientIp() {
  const requestHeaders = await headers();
  return clientIpFrom(requestHeaders.get("x-forwarded-for"), requestHeaders.get("x-real-ip"));
}
