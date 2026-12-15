// 본인 재확인(이미 로그인한 회원에게 패스키나 비밀번호를 다시 받는 것)의 판정과 주소.
// 요청·쿠키·DB에 닿지 않아 브라우저 코드와 테스트가 함께 쓴다. 저장과 조회는 reverify.ts가 한다.

// 되돌리기 어려운 관리자 작업(인증 설정 변경, 관리자 권한 변경, 회원 삭제) 전에 요구하는 본인 확인의 유효 시간(초).
// 관리자 재확인 주기도 이보다 짧게는 적용하지 않는다: 확인 직후 다시 묻는 일이 없게 한다.
export const SENSITIVE_REVERIFY_SECONDS = 900;

// 재확인이 필요해 거절한 응답의 code. 화면은 이 값으로 재확인 절차를 시작한다.
export const REVERIFY_REQUIRED_CODE = "REVERIFY_REQUIRED";

export const REVERIFY_PATH = "/auth/reverify";

// verifiedAt: 마지막으로 본인 확인을 한 시각(ms). 알 수 없으면(null) 확인하지 않은 것으로 본다.
export const isVerificationStale = (verifiedAt: number | null, windowSeconds: number, now = Date.now()) => (
  verifiedAt === null || now - verifiedAt > windowSeconds * 1000
);

// 관리자 재확인에서 로그인 자체를 본인 확인으로 칠지. 패스키를 등록한 회원의 로그인은 치지 않는다:
// 어떤 수단으로 로그인했든 로그인할 때마다 관리자 화면에 처음 들어가면서 한 번 확인받는다.
// 비밀번호를 알아낸 사람이 로그인만으로 관리자 화면에 들어가지 못하게 하고, 로그인 수단에 따라 동작이 갈리지 않게 한다.
// 패스키가 없는 회원은 방금 넣은 비밀번호를 다시 묻게 될 뿐이라 로그인을 확인으로 친다.
export const loginCountsForAdmin = (hasPasskey: boolean) => !hasPasskey;

// 관리자 재확인 주기(초). 설정값이 너무 짧거나 0이어도 SENSITIVE_REVERIFY_SECONDS보다 짧아지지 않는다.
export const adminReverifyWindow = (intervalSeconds: number) => Math.max(intervalSeconds, SENSITIVE_REVERIFY_SECONDS);

// 재확인 화면의 주소. returnPath는 확인한 뒤 돌아갈 같은 사이트 안의 경로이며, 그 밖의 값은 붙이지 않는다.
export const reverifyHref = (returnPath?: string | null) => (
  returnPath && returnPath.startsWith("/") && !returnPath.startsWith("//")
    ? `${REVERIFY_PATH}?redirect=${encodeURIComponent(returnPath)}`
    : REVERIFY_PATH
);
