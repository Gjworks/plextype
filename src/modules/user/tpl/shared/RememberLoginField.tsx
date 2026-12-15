"use client";

import { useEffect, useState } from "react";

import Checkbox from "@components/form/Checkbox";
import { REMEMBER_LOGIN_COOKIE, REMEMBER_LOGIN_COOKIE_MAX_AGE } from "@/core/utils/auth/rememberLogin";

/**
 * 로그인 폼의 "로그인 유지" 체크박스. 폼 안에 두면 체크했을 때 remember 필드가 함께 전송되고,
 * /api/auth/signin이 인증 설정의 로그인 유지 시간(rememberLoginExpiresIn)으로 세션을 만든다.
 * 인증 설정에서 로그인 유지를 허용할 때만 그린다. 허용 여부는 로그인 페이지가 rememberLogin으로 넘긴다.
 *
 * 같은 선택을 쿠키(REMEMBER_LOGIN_COOKIE)에도 적어, 폼을 보내지 않는 로그인 수단(소셜 로그인, QR, 패스키)도 따르게 한다.
 *
 * 홈 화면에 설치해 실행한 경우(PWA)에는 처음부터 체크해 둔다. 설치한 기기는 개인 기기이고, 앱처럼 쓰는 화면에서
 * 로그인을 되풀이하지 않게 하기 위해서다. 브라우저에서는 공용 기기일 수 있으므로 회원이 직접 고르게 한다.
 */
const RememberLoginField = ({ className }: { className?: string }) => {
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    // navigator.standalone은 display-mode 미디어 쿼리를 지원하지 않는 iOS Safari의 홈 화면 앱을 알아내는 값이다.
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    if (standalone) setChecked(true);
  }, []);

  useEffect(() => {
    document.cookie = `${REMEMBER_LOGIN_COOKIE}=${checked ? "1" : ""}; path=/; max-age=${checked ? REMEMBER_LOGIN_COOKIE_MAX_AGE : 0}; samesite=lax`;
  }, [checked]);

  return (
    <Checkbox
      name="remember"
      value="1"
      label="로그인 유지"
      description="개인 기기에서만 사용하세요."
      checked={checked}
      onChange={(event) => setChecked(event.target.checked)}
      className={className}
    />
  );
};

export default RememberLoginField;
