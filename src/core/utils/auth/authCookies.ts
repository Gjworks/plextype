import { timeToSeconds } from "@/core/utils/date/timeToSeconds";

const getAuthCookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge,
});

// 액세스 토큰 쿠키의 수명(초). jwtAuth가 액세스 토큰에 두는 상한(1시간)과 같아야 쿠키와 토큰이 함께 만료된다.
const getAccessTokenMaxAge = (expiresIn = process.env.ACCESSTOKEN_EXPIRES_IN || "1h") => Math.min(timeToSeconds(expiresIn), 3600);

export type AuthCookieTokens = {
  accessToken: string;
  refreshToken: string;
  // 각 쿠키의 수명(초). 리프레시 쿠키는 세션의 lifetimeSeconds와 같게 둔다.
  accessTokenMaxAge: number;
  refreshTokenMaxAge: number;
};

type CookieTarget = { cookies: { set: (cookie: { name: string; value: string } & ReturnType<typeof getAuthCookieOptions>) => unknown } };

// 로그인·갱신으로 받은 토큰을 응답의 쿠키에 싣는다.
const setAuthCookies = (response: CookieTarget, tokens: AuthCookieTokens) => {
  response.cookies.set({ name: "accessToken", value: tokens.accessToken, ...getAuthCookieOptions(tokens.accessTokenMaxAge) });
  response.cookies.set({ name: "refreshToken", value: tokens.refreshToken, ...getAuthCookieOptions(tokens.refreshTokenMaxAge) });
};

const clearAuthCookies = (response: CookieTarget) => {
  response.cookies.set({ name: "accessToken", value: "", ...getExpiredAuthCookieOptions() });
  response.cookies.set({ name: "refreshToken", value: "", ...getExpiredAuthCookieOptions() });
};

const getExpiredAuthCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 0,
});

export {
  getAccessTokenMaxAge,
  setAuthCookies,
  clearAuthCookies,
  getExpiredAuthCookieOptions,
};
