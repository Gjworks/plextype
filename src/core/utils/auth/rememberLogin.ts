// 로그인 화면의 "로그인 유지" 선택을 서버에 알리는 쿠키. 체크박스(RememberLoginField)가 브라우저에서 쓰고,
// 폼을 보내지 않는 로그인 수단(소셜 로그인, QR, 패스키)이 세션을 만들 때 읽는다.
// 회원 자신의 브라우저가 정하는 값이고, 서버는 인증 설정이 로그인 유지를 허용할 때만 따른다.
export const REMEMBER_LOGIN_COOKIE = "rememberLogin";
// 소셜 로그인 화면을 다녀오는 시간(STATE_TTL_SECONDS)만큼만 남긴다.
export const REMEMBER_LOGIN_COOKIE_MAX_AGE = 600;

type CookieReader = { get: (name: string) => { value: string } | undefined };

export const wantsRememberLogin = (cookies: CookieReader) => cookies.get(REMEMBER_LOGIN_COOKIE)?.value === "1";
