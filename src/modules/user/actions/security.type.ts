// 회원의 로그인·보안 화면(/user/security)이 받는 값.

export type SecuritySession = {
  id: string;
  // 지금 이 화면을 보고 있는 기기의 세션.
  current: boolean;
  // 로그인 경로(web, mobile, qr, passkey, social:<제공자>).
  client: string | null;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
};

export type SecurityPasskey = {
  id: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export type SecurityOverview = {
  sessions: SecuritySession[];
  // 인증 설정에서 패스키를 껐으면 false이고 passkeys는 비어 있다.
  passkeyEnabled: boolean;
  passkeys: SecurityPasskey[];
  // 방금 로그인한 세션이면 패스키를 등록할 때 비밀번호를 묻지 않는다.
  freshLogin: boolean;
};
