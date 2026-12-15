import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import { refreshVerify, revokeSession, verify } from "@/core/utils/auth/jwtAuth";
import { clearAuthCookies } from "@/core/utils/auth/authCookies";

// 요청을 보낸 기기의 세션만 끝낸다. 다른 기기는 로그인된 채로 남는다.
// 모든 기기를 끝내는 것은 revokeUserSessions(관리자의 강제 로그아웃, 계정 정지)가 한다.
export async function POST(): Promise<Response> {
  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get("accessToken")?.value;
    const refreshToken = cookieStore.get("refreshToken")?.value;
    const verified = accessToken ? await verify(accessToken) : null;
    // 액세스 토큰이 만료된 뒤의 로그아웃도 세션을 끝낼 수 있게 리프레시 토큰으로 한 번 더 찾는다.
    const refreshVerified = !verified && refreshToken ? await refreshVerify(refreshToken) : null;
    const sessionId = verified?.sid || refreshVerified?.sid;

    if (sessionId) await revokeSession(sessionId);

    const response = NextResponse.json({ message: "Logged out successfully" });
    clearAuthCookies(response);
    return response;
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Server error during logout" },
      { status: 500 },
    );
  }
}
