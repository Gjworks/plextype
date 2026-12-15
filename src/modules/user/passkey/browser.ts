// 브라우저에서 패스키를 만들고 쓰는 코드와 본인 재확인 요청. 서버의 옵션(base64url 문자열)을 WebAuthn API가 받는 바이트로 바꾸고,
// 결과를 다시 base64url로 바꿔 /api/auth/passkey/* 와 /api/auth/reverify/* 에 보낸다. 클라이언트 컴포넌트에서만 가져온다.

export class PasskeyClientError extends Error {
  // cancelled: 회원이 창을 닫았거나 시간이 지났다. 다시 누르면 된다.
  // unsupported: 이 브라우저나 기기는 패스키를 쓸 수 없다.
  constructor(public code: "cancelled" | "unsupported" | "failed", message: string, public fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "PasskeyClientError";
  }
}

const toBytes = (value: string) => {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
};
const toBase64Url = (value: ArrayBuffer) => (
  btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
);

// 패스키는 HTTPS(또는 localhost)에서만, WebAuthn을 지원하는 브라우저에서만 쓸 수 있다.
export const passkeySupported = () => typeof window !== "undefined" && window.isSecureContext && typeof window.PublicKeyCredential === "function";

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    const error = new PasskeyClientError("failed", result?.message || "요청을 처리하지 못했습니다.", result?.fieldErrors);
    (error as PasskeyClientError & { serverCode?: string }).serverCode = result?.code;
    throw error;
  }
  return result.data as T;
}

// 브라우저가 던지는 오류를 회원에게 보일 문구로 바꾼다. 취소와 시간 초과는 같은 이름(NotAllowedError)으로 온다.
const fromBrowser = (error: unknown) => {
  if (error instanceof PasskeyClientError) return error;
  const name = (error as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "AbortError") return new PasskeyClientError("cancelled", "패스키 확인이 취소되었습니다.");
  if (name === "InvalidStateError") return new PasskeyClientError("failed", "이 기기에는 이미 패스키가 등록되어 있습니다.");
  return new PasskeyClientError("failed", "패스키를 사용할 수 없습니다. 다시 시도해주세요.");
};

const unsupported = () => new PasskeyClientError("unsupported", "이 브라우저에서는 패스키를 사용할 수 없습니다.");

type RegistrationOptions = {
  challengeId: string;
  publicKey: Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & {
    challenge: string;
    user: { id: string; name: string; displayName: string };
    excludeCredentials: { type: "public-key"; id: string; transports?: AuthenticatorTransport[] }[];
  };
};

// 이 기기에 패스키를 만들어 계정에 등록한다. password는 서버가 본인 확인을 요구할 때(code PASSWORD_REQUIRED) 다시 불러 넘긴다.
export async function registerPasskey(name: string, password?: string) {
  if (!passkeySupported()) throw unsupported();
  const { challengeId, publicKey } = await post<RegistrationOptions>("/api/auth/passkey/register/options", { password });
  try {
    const credential = await navigator.credentials.create({
      publicKey: {
        ...publicKey,
        challenge: toBytes(publicKey.challenge),
        user: { ...publicKey.user, id: toBytes(publicKey.user.id) },
        excludeCredentials: publicKey.excludeCredentials.map((item) => ({ ...item, id: toBytes(item.id) })),
      },
    }) as PublicKeyCredential | null;
    if (!credential) throw new PasskeyClientError("cancelled", "패스키 확인이 취소되었습니다.");

    const response = credential.response as AuthenticatorAttestationResponse;
    // 공개키를 SPKI로 내주는 메서드가 없는 오래된 브라우저는 지원하지 않는다(서버가 CBOR를 해석하지 않는다).
    const spki = typeof response.getPublicKey === "function" ? response.getPublicKey() : null;
    if (!spki || typeof response.getAuthenticatorData !== "function") throw unsupported();

    return await post<{ id: number }>("/api/auth/passkey/register/verify", {
      challengeId,
      name,
      transports: typeof response.getTransports === "function" ? response.getTransports() : [],
      response: {
        clientDataJSON: toBase64Url(response.clientDataJSON),
        authenticatorData: toBase64Url(response.getAuthenticatorData()),
        publicKey: toBase64Url(spki),
        algorithm: response.getPublicKeyAlgorithm(),
      },
    });
  } catch (error) {
    throw fromBrowser(error);
  }
}

type LoginOptions = { challengeId: string; publicKey: { rpId: string; challenge: string; timeout: number; userVerification: UserVerificationRequirement } };

// 이 사이트에 등록된 패스키로 로그인한다. 성공하면 서버가 로그인 쿠키를 설정한다.
export async function signInWithPasskey(remember?: boolean) {
  if (!passkeySupported()) throw unsupported();
  const { challengeId, publicKey } = await post<LoginOptions>("/api/auth/passkey/login/options", {});
  try {
    const credential = await navigator.credentials.get({ publicKey: { ...publicKey, challenge: toBytes(publicKey.challenge) } }) as PublicKeyCredential | null;
    if (!credential) throw new PasskeyClientError("cancelled", "패스키 확인이 취소되었습니다.");

    const response = credential.response as AuthenticatorAssertionResponse;
    return await post<unknown>("/api/auth/passkey/login/verify", {
      challengeId,
      credentialId: toBase64Url(credential.rawId),
      userHandle: response.userHandle?.byteLength ? toBase64Url(response.userHandle) : null,
      remember,
      response: {
        clientDataJSON: toBase64Url(response.clientDataJSON),
        authenticatorData: toBase64Url(response.authenticatorData),
        signature: toBase64Url(response.signature),
      },
    });
  } catch (error) {
    throw fromBrowser(error);
  }
}

type ReverifyOptions = {
  challengeId: string;
  publicKey: LoginOptions["publicKey"] & { allowCredentials: { type: "public-key"; id: string; transports?: AuthenticatorTransport[] }[] };
};

// 로그인한 회원이 자기 패스키로 본인 재확인을 한다(src/core/utils/auth/reverify.ts). 세션은 그대로이고 확인 시각만 새로 남는다.
// 등록한 패스키가 없으면 serverCode가 "NO_PASSKEY"인 오류를 던진다. 그때는 비밀번호로 확인한다.
export async function reverifyWithPasskey() {
  if (!passkeySupported()) throw unsupported();
  const { challengeId, publicKey } = await post<ReverifyOptions>("/api/auth/reverify/passkey/options", {});
  try {
    const credential = await navigator.credentials.get({
      publicKey: {
        ...publicKey,
        challenge: toBytes(publicKey.challenge),
        allowCredentials: publicKey.allowCredentials.map((item) => ({ ...item, id: toBytes(item.id) })),
      },
    }) as PublicKeyCredential | null;
    if (!credential) throw new PasskeyClientError("cancelled", "패스키 확인이 취소되었습니다.");

    const response = credential.response as AuthenticatorAssertionResponse;
    await post<unknown>("/api/auth/reverify/passkey/verify", {
      challengeId,
      credentialId: toBase64Url(credential.rawId),
      userHandle: response.userHandle?.byteLength ? toBase64Url(response.userHandle) : null,
      response: {
        clientDataJSON: toBase64Url(response.clientDataJSON),
        authenticatorData: toBase64Url(response.authenticatorData),
        signature: toBase64Url(response.signature),
      },
    });
  } catch (error) {
    throw fromBrowser(error);
  }
}

// 비밀번호로 본인 재확인을 한다. 틀리면 fieldErrors.password가 담긴 오류를 던진다.
export const reverifyWithPassword = (password: string) => post<unknown>("/api/auth/reverify/password", { password });
