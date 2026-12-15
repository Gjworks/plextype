// 화면을 만드는 쪽(회원 스킨, 프로젝트 확장)이 주소를 직접 적지 않도록 한곳에 둔다.

// 패스키로 로그인하는 화면. 로그인 화면의 "패스키로 로그인" 버튼이 여기로 보낸다.
export const PASSKEY_SIGNIN_PATH = "/auth/passkey";

// 로그인한 회원이 패스키나 비밀번호로 본인 확인을 다시 하는 화면의 주소는 REVERIFY_PATH(@/core/utils/auth/reverifyPolicy)다.

// 회원이 로그인된 기기와 패스키를 관리하는 화면.
export const PASSKEY_SECURITY_PATH = "/user/security";
