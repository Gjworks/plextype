import { createHash, createPublicKey, timingSafeEqual, verify as verifySignature, type KeyObject } from "node:crypto";

// 패스키(WebAuthn) 등록과 로그인 응답의 검증. DB와 네트워크를 쓰지 않는 순수 함수만 둔다.
// 챌린지 발급과 저장, 자격 증명 조회는 부르는 쪽(src/modules/user/passkey)이 한다.
//
// 인증기의 제조사 증명(attestation)은 받지 않는다("none"). 어떤 기기든 받는 사이트에는 필요가 없고,
// 받지 않으면 브라우저가 주는 SPKI 공개키만으로 등록할 수 있어 CBOR·COSE 해석이 빠진다.
// 그래서 등록 때 받는 공개키는 회원이 자기 계정에 스스로 정하는 값이다. 로그인한 회원만 등록할 수 있게 하는 것은 부르는 쪽의 몫이다.

// 받는 서명 알고리즘(COSE 번호). 브라우저가 SPKI로 내주는(getPublicKey) 세 가지다. 앞의 것을 먼저 고르게 한다.
export const PASSKEY_ALGORITHMS = [-7, -8, -257] as const;
export type PasskeyAlgorithm = (typeof PASSKEY_ALGORITHMS)[number];

// 인증기 데이터의 flags 비트.
const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_ATTESTED_CREDENTIAL = 0x40;
// rpIdHash(32) + flags(1) + signCount(4).
const AUTH_DATA_HEADER = 37;
// 규격이 정한 자격 증명 ID의 최대 길이(바이트).
const MAX_CREDENTIAL_ID_BYTES = 1023;

export class PasskeyError extends Error {
  constructor(public code: string) {
    super(code);
    this.name = "PasskeyError";
  }
}

const fail = (code: string): never => { throw new PasskeyError(code); };

export const toBase64Url = (value: Uint8Array) => Buffer.from(value).toString("base64url");
export const fromBase64Url = (value: string) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]*$/.test(value)) fail("invalid_encoding");
  return Buffer.from(value, "base64url");
};

export type PasskeyExpectation = {
  // 서버가 발급한 챌린지(base64url). 한 번만 쓰이게 하는 것은 부르는 쪽이 한다.
  challenge: string;
  // 응답을 만든 페이지의 origin으로 받아들일 값. 사이트 자신의 주소만 넣는다.
  // 같은 등록 도메인의 다른 하위 도메인도 같은 rpId로 서명을 받을 수 있으므로, origin을 고정해야 그런 페이지가 받은 서명을 거절할 수 있다.
  origins: string[];
  rpId: string;
};

const sha256 = (value: Uint8Array | string) => createHash("sha256").update(value).digest();
const equal = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

// clientDataJSON: 브라우저가 서명 대상에 넣는 값. 어떤 동작(type)을 어느 페이지(origin)에서 어떤 챌린지로 했는지 담는다.
function checkClientData(clientDataJSON: Buffer, type: "webauthn.create" | "webauthn.get", expected: PasskeyExpectation) {
  let data: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown };
  try { data = JSON.parse(clientDataJSON.toString("utf8")); }
  catch { return fail("invalid_client_data"); }
  if (data.type !== type) fail("wrong_type");
  if (typeof data.challenge !== "string" || !equal(Buffer.from(data.challenge), Buffer.from(expected.challenge))) fail("wrong_challenge");
  if (typeof data.origin !== "string" || !expected.origins.includes(data.origin)) fail("wrong_origin");
  // 다른 사이트에 끼워 넣은 프레임에서 만든 응답은 받지 않는다.
  if (data.crossOrigin === true) fail("cross_origin");
}

// 인증기 데이터의 앞부분. 회원이 직접 승인했는지(UP)와 지문·얼굴·화면 잠금으로 본인 확인을 했는지(UV)를 모두 요구한다.
// 패스키 하나로 로그인이 끝나므로, 기기만 가진 사람이 통과하지 못하게 UV 없는 응답은 받지 않는다.
function checkAuthenticatorData(authenticatorData: Buffer, expected: PasskeyExpectation) {
  if (authenticatorData.length < AUTH_DATA_HEADER) fail("invalid_authenticator_data");
  if (!equal(authenticatorData.subarray(0, 32), sha256(expected.rpId))) fail("wrong_rp_id");
  const flags = authenticatorData[32];
  if (!(flags & FLAG_USER_PRESENT)) fail("user_not_present");
  if (!(flags & FLAG_USER_VERIFIED)) fail("user_not_verified");
  return { flags, signCount: authenticatorData.readUInt32BE(33) };
}

// 공개키가 선언한 알고리즘의 것인지 확인하고 KeyObject로 만든다. 맞지 않는 키로는 서명 검증의 뜻이 달라진다.
function importPublicKey(spki: Buffer, algorithm: number): KeyObject {
  let key: KeyObject;
  try { key = createPublicKey({ key: spki, format: "der", type: "spki" }); }
  catch { return fail("invalid_public_key"); }
  const matches = (algorithm === -7 && key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1")
    || (algorithm === -8 && key.asymmetricKeyType === "ed25519")
    || (algorithm === -257 && key.asymmetricKeyType === "rsa" && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048);
  if (!matches) fail("unsupported_algorithm");
  return key;
}

export type PasskeyRegistrationResponse = {
  // 아래 값은 모두 base64url. 브라우저의 AuthenticatorAttestationResponse에서 읽는다.
  clientDataJSON: string;
  // getAuthenticatorData()
  authenticatorData: string;
  // getPublicKey()
  publicKey: string;
  // getPublicKeyAlgorithm()
  algorithm: number;
};

// 등록 응답을 검증하고 저장할 값을 돌려준다.
export function verifyPasskeyRegistration(response: PasskeyRegistrationResponse, expected: PasskeyExpectation) {
  checkClientData(fromBase64Url(response.clientDataJSON), "webauthn.create", expected);
  const authenticatorData = fromBase64Url(response.authenticatorData);
  const { flags, signCount } = checkAuthenticatorData(authenticatorData, expected);
  if (!(flags & FLAG_ATTESTED_CREDENTIAL)) fail("missing_credential");

  // 자격 증명 ID는 인증기 데이터에 든 값을 쓴다: aaguid(16) + 길이(2) + ID.
  const lengthOffset = AUTH_DATA_HEADER + 16;
  if (authenticatorData.length < lengthOffset + 2) fail("invalid_authenticator_data");
  const length = authenticatorData.readUInt16BE(lengthOffset);
  if (length < 1 || length > MAX_CREDENTIAL_ID_BYTES || authenticatorData.length < lengthOffset + 2 + length) fail("invalid_credential_id");
  const credentialId = authenticatorData.subarray(lengthOffset + 2, lengthOffset + 2 + length);

  const publicKey = fromBase64Url(response.publicKey);
  importPublicKey(publicKey, response.algorithm);
  return { credentialId: toBase64Url(credentialId), publicKey: toBase64Url(publicKey), algorithm: response.algorithm, signCount };
}

export type PasskeyAssertionResponse = {
  // 아래 값은 모두 base64url. 브라우저의 AuthenticatorAssertionResponse에서 읽는다.
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
};

export type StoredPasskey = { publicKey: string; algorithm: number; signCount: number };

// 로그인 응답을 검증하고 새 서명 횟수를 돌려준다.
export function verifyPasskeyAssertion(response: PasskeyAssertionResponse, stored: StoredPasskey, expected: PasskeyExpectation) {
  const clientDataJSON = fromBase64Url(response.clientDataJSON);
  checkClientData(clientDataJSON, "webauthn.get", expected);
  const authenticatorData = fromBase64Url(response.authenticatorData);
  const { signCount } = checkAuthenticatorData(authenticatorData, expected);

  // 서명 대상은 인증기 데이터와 clientDataJSON의 해시를 이어 붙인 값이다.
  // ES256 서명은 DER, RS256은 PKCS#1 v1.5로 오며 둘 다 node:crypto의 기본 해석과 같다. Ed25519는 해시를 따로 정하지 않는다.
  const key = importPublicKey(fromBase64Url(stored.publicKey), stored.algorithm);
  const signed = Buffer.concat([authenticatorData, sha256(clientDataJSON)]);
  let valid = false;
  try { valid = verifySignature(stored.algorithm === -8 ? null : "sha256", signed, key, fromBase64Url(response.signature)); }
  catch { valid = false; }
  if (!valid) fail("invalid_signature");

  // 횟수를 세는 인증기는 쓸 때마다 값이 커진다. 커지지 않았다면 개인키가 복제되어 다른 곳에서 쓰였을 수 있다.
  // 세지 않는 인증기(동기화되는 패스키)는 늘 0을 보낸다.
  if ((signCount !== 0 || stored.signCount !== 0) && signCount <= stored.signCount) fail("sign_count_rollback");
  return { signCount };
}
