import { KeyRound } from "lucide-react";

import { defineLoginProviders } from "@/core/registry/defineLoginProviders";
import { getAuthSettingsRuntimeAction } from "@/modules/user/actions/auth-settings";

import { PASSKEY_SIGNIN_PATH } from "./paths";

// 인증 설정에서 패스키를 켠 사이트의 로그인·가입 화면에 "패스키로 로그인" 버튼을 낸다.
// 버튼은 패스키 로그인 화면으로 보내고, 브라우저의 패스키 선택 창은 그 화면이 띄운다.
export default defineLoginProviders(async () => (
  (await getAuthSettingsRuntimeAction()).passkeyEnabled
    ? [{ key: "passkey", label: "패스키로 로그인", href: PASSKEY_SIGNIN_PATH, icon: <KeyRound size={18} /> }]
    : []
));
