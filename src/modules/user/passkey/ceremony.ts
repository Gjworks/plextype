import "server-only";
import { randomBytes } from "node:crypto";

import { ActionError } from "@/core/action/pipeline";
import { verify } from "@/core/utils/auth/jwtAuth";
import { verifyPassword } from "@/core/utils/auth/password";
import {
  PASSKEY_ALGORITHMS, PasskeyError, toBase64Url, verifyPasskeyAssertion, verifyPasskeyRegistration,
  type PasskeyAssertionResponse, type PasskeyExpectation, type PasskeyRegistrationResponse,
} from "@/core/utils/auth/webauthn";
import redisClient from "@/core/utils/redis/redis";
import { getAuthSettingsRuntimeAction } from "@/modules/user/actions/auth-settings";
import * as passkeyQuery from "@/modules/user/actions/passkey.query";
import { sessionVerifiedAt } from "@/core/utils/auth/reverify";
import { isVerificationStale } from "@/core/utils/auth/reverifyPolicy";
import { originFromHeaders } from "@/modules/user/social/flow";

// 패스키 등록·로그인·본인 재확인의 서버 쪽 절차: 챌린지를 발급해 Redis에 두고, 돌아온 응답을 그 챌린지로 검증한다.
// 응답 자체의 검증은 src/core/utils/auth/webauthn.ts가 하고, 여기서는 설정·회원·저장소를 다룬다.

// 회원이 기기에서 승인을 마치는 데 주는 시간(초). 지나면 처음부터 다시 한다.
const CHALLENGE_TTL_SECONDS = 300;
// 회원 한 명이 등록할 수 있는 패스키 수. 기기와 비밀번호 관리자를 여럿 써도 남는 넉넉한 값이다.
export const MAX_PASSKEYS_PER_USER = 10;
// 로그인하거나 본인 재확인을 한 지 이 시간(초) 안이면 등록 전에 비밀번호를 다시 묻지 않는다.
// 오래 열려 있던 세션을 다른 사람이 쓰게 되었을 때 자기 패스키를 심어 계정을 계속 쓰는 것을 막는다.
export const FRESH_LOGIN_SECONDS = 900;

type ChallengeRecord = { challenge: string; purpose: "register" | "login" | "reverify"; userId?: number };

const challengeKey = (id: string) => `passkey:challenge:${id}`;

async function saveChallenge(record: Omit<ChallengeRecord, "challenge">) {
  const id = randomBytes(18).toString("base64url");
  const challenge = randomBytes(32).toString("base64url");
  await redisClient.set(challengeKey(id), JSON.stringify({ ...record, challenge }), "EX", CHALLENGE_TTL_SECONDS);
  return { id, challenge };
}

// 한 번 쓴 챌린지는 지운다. 가로챈 응답을 다시 보내도 통과하지 않는다.
async function consumeChallenge(id: string, purpose: ChallengeRecord["purpose"]): Promise<ChallengeRecord | null> {
  const raw = await redisClient.getdel(challengeKey(id));
  if (!raw) return null;
  try {
    const record = JSON.parse(raw) as ChallengeRecord;
    return record.purpose === purpose ? record : null;
  } catch {
    return null;
  }
}

// 패스키는 사이트 주소(rpId)에 묶인다. 운영에서는 설정된 사이트 주소(NEXT_PUBLIC_DEFAULT_URL)만 받아들인다:
// 요청의 Host 헤더를 따르면, 같은 도메인의 다른 하위 도메인 페이지가 받아 낸 서명을 그 주소인 척 보내 통과시킬 수 있다.
// 개발 환경과 주소를 설정하지 않은 사이트는 요청 주소를 쓴다.
function passkeySite(request: Request): PasskeyExpectation & { origin: string } {
  const requestOrigin = originFromHeaders(request.headers, new URL(request.url).origin);
  let configured: string | null = null;
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_DEFAULT_URL) {
    try { configured = new URL(process.env.NEXT_PUBLIC_DEFAULT_URL).origin; } catch { configured = null; }
  }
  if (configured && configured !== requestOrigin) {
    throw new ActionError("패스키는 사이트의 기본 주소로 접속했을 때만 쓸 수 있습니다.", { status: 400, code: "PASSKEY_ORIGIN_MISMATCH" });
  }
  const origin = configured ?? requestOrigin;
  return { origin, origins: [origin], rpId: new URL(origin).hostname, challenge: "" };
}

async function requireEnabled() {
  const settings = await getAuthSettingsRuntimeAction();
  if (!settings.passkeyEnabled) throw new ActionError("이 사이트는 패스키를 사용하지 않습니다.", { status: 403, code: "PASSKEY_DISABLED" });
  return settings;
}

const rejected = (error: unknown) => {
  if (error instanceof PasskeyError) return new ActionError("패스키를 확인하지 못했습니다. 다시 시도해주세요.", { status: 400, code: `PASSKEY_${error.code.toUpperCase()}` });
  return error;
};

// 지금 요청의 세션이 방금 본인 확인을 한 것인지. 액세스 토큰의 sid로 그 세션의 마지막 확인 시각(로그인 또는 재확인)을 본다.
export async function isFreshLogin(accessToken: string | undefined, userId: number) {
  const verified = accessToken ? await verify(accessToken) : null;
  if (!verified?.sid || verified.id !== userId) return false;
  return !isVerificationStale(await sessionVerifiedAt(verified.sid, userId), FRESH_LOGIN_SECONDS);
}

// 등록 1단계: 본인 확인을 한 뒤 브라우저에 넘길 생성 옵션을 만든다.
export async function beginPasskeyRegistration(request: Request, userId: number, accessToken: string | undefined, password?: string) {
  await requireEnabled();
  const site = passkeySite(request);
  const user = await passkeyQuery.findPasswordAndHandle(userId);
  if (!user) throw new ActionError("로그인이 필요합니다.", { status: 401, code: "UNAUTHORIZED" });

  if (!(await isFreshLogin(accessToken, userId))) {
    if (!password) throw new ActionError("본인 확인을 위해 비밀번호를 입력해주세요.", { status: 403, code: "PASSWORD_REQUIRED" });
    if (!(await verifyPassword(password, user.password))) {
      throw new ActionError("비밀번호가 일치하지 않습니다.", { status: 403, code: "PASSWORD_MISMATCH", fieldErrors: { password: "비밀번호가 일치하지 않습니다." } });
    }
  }

  const existing = await passkeyQuery.findPasskeysByUserId(userId);
  if (existing.length >= MAX_PASSKEYS_PER_USER) {
    throw new ActionError(`패스키는 ${MAX_PASSKEYS_PER_USER}개까지 등록할 수 있습니다.`, { status: 400, code: "PASSKEY_LIMIT" });
  }

  const { id, challenge } = await saveChallenge({ purpose: "register", userId });
  return {
    challengeId: id,
    publicKey: {
      rp: { id: site.rpId, name: site.rpId },
      // 인증기에 남는 회원 식별자. 개인 정보가 아닌 값을 쓴다.
      user: { id: toBase64Url(Buffer.from(user.uuid)), name: user.accountId, displayName: user.nickName },
      challenge,
      pubKeyCredParams: PASSKEY_ALGORITHMS.map((alg) => ({ type: "public-key" as const, alg })),
      timeout: CHALLENGE_TTL_SECONDS * 1000,
      attestation: "none" as const,
      // 아이디를 입력하지 않고 로그인하려면 인증기가 회원 정보를 함께 저장해야 한다(residentKey).
      authenticatorSelection: { residentKey: "required" as const, userVerification: "required" as const },
      // 같은 인증기에 두 번 등록하지 않게 한다.
      excludeCredentials: existing.map((passkey) => ({ type: "public-key" as const, id: passkey.credentialId, transports: passkey.transports })),
    },
  };
}

// 등록 2단계: 브라우저가 돌려준 응답을 검증하고 저장한다.
export async function finishPasskeyRegistration(
  request: Request,
  userId: number,
  input: { challengeId: string; name: string; transports: string[]; response: PasskeyRegistrationResponse },
) {
  await requireEnabled();
  const site = passkeySite(request);
  const record = await consumeChallenge(input.challengeId, "register");
  if (!record || record.userId !== userId) throw new ActionError("요청 시간이 지났습니다. 다시 시도해주세요.", { status: 400, code: "PASSKEY_CHALLENGE_EXPIRED" });

  let verified: ReturnType<typeof verifyPasskeyRegistration>;
  try { verified = verifyPasskeyRegistration(input.response, { ...site, challenge: record.challenge }); }
  catch (error) { throw rejected(error); }

  if (await passkeyQuery.countPasskeysByUserId(userId) >= MAX_PASSKEYS_PER_USER) {
    throw new ActionError(`패스키는 ${MAX_PASSKEYS_PER_USER}개까지 등록할 수 있습니다.`, { status: 400, code: "PASSKEY_LIMIT" });
  }
  try {
    return await passkeyQuery.createPasskey({ userId, ...verified, transports: input.transports, name: input.name });
  } catch {
    // credentialId의 유일 조건에 걸린 경우다. 이미 등록된 인증기다.
    throw new ActionError("이미 등록된 패스키입니다.", { status: 409, code: "PASSKEY_EXISTS" });
  }
}

// 로그인 1단계: 아이디 없이 시작한다. 브라우저가 이 사이트에 등록된 패스키를 보여 주고 회원이 고른다.
export async function beginPasskeyLogin(request: Request) {
  await requireEnabled();
  const site = passkeySite(request);
  const { id, challenge } = await saveChallenge({ purpose: "login" });
  return {
    challengeId: id,
    publicKey: { rpId: site.rpId, challenge, timeout: CHALLENGE_TTL_SECONDS * 1000, userVerification: "required" as const },
  };
}

// 로그인 2단계: 응답을 검증하고 그 패스키의 회원을 돌려준다. 세션 발급과 계정 상태 확인은 라우트가 한다.
// 등록되지 않은 패스키와 검증 실패를 같은 오류로 돌려줘, 어떤 자격 증명이 등록되어 있는지 알아낼 수 없게 한다.
export async function finishPasskeyLogin(
  request: Request,
  input: { challengeId: string; credentialId: string; userHandle?: string | null; response: PasskeyAssertionResponse },
) {
  await requireEnabled();
  const site = passkeySite(request);
  const failure = new ActionError("패스키를 확인하지 못했습니다. 다시 시도해주세요.", { status: 401, code: "PASSKEY_REJECTED" });
  const record = await consumeChallenge(input.challengeId, "login");
  if (!record) throw new ActionError("요청 시간이 지났습니다. 다시 시도해주세요.", { status: 400, code: "PASSKEY_CHALLENGE_EXPIRED" });

  return (await verifyAssertion(site, record.challenge, input, failure)).user;
}

type AssertionInput = { credentialId: string; userHandle?: string | null; response: PasskeyAssertionResponse };

// 서명을 저장된 공개키로 검증하고 그 패스키를 돌려준다. 실패는 원인과 관계없이 failure 하나로 던진다.
// expectedUserId를 주면 그 회원의 패스키만 받는다.
async function verifyAssertion(site: PasskeyExpectation, challenge: string, input: AssertionInput, failure: ActionError, expectedUserId?: number) {
  const passkey = await passkeyQuery.findPasskeyForLogin(input.credentialId);
  if (!passkey || (expectedUserId !== undefined && passkey.user.id !== expectedUserId)) throw failure;
  // 인증기가 회원 식별자를 함께 돌려주면 저장된 회원과 같은지 확인한다.
  if (input.userHandle && input.userHandle !== toBase64Url(Buffer.from(passkey.user.uuid))) throw failure;

  let signCount: number;
  try {
    ({ signCount } = verifyPasskeyAssertion(
      input.response,
      { publicKey: passkey.publicKey, algorithm: passkey.algorithm, signCount: Number(passkey.signCount) },
      { ...site, challenge },
    ));
  } catch (error) {
    if (error instanceof PasskeyError) throw failure;
    throw error;
  }
  await passkeyQuery.markPasskeyUsed(passkey.id, signCount);
  return passkey;
}

// 본인 재확인 1단계: 로그인한 회원이 등록한 패스키만 고르게 한 옵션을 만든다. 등록한 패스키가 없으면 NO_PASSKEY로 알려 비밀번호로 확인하게 한다.
export async function beginPasskeyReverify(request: Request, userId: number) {
  await requireEnabled();
  const site = passkeySite(request);
  const passkeys = await passkeyQuery.findPasskeysByUserId(userId);
  if (passkeys.length === 0) throw new ActionError("등록한 패스키가 없습니다.", { status: 404, code: "NO_PASSKEY" });
  const { id, challenge } = await saveChallenge({ purpose: "reverify", userId });
  return {
    challengeId: id,
    publicKey: {
      rpId: site.rpId, challenge, timeout: CHALLENGE_TTL_SECONDS * 1000, userVerification: "required" as const,
      allowCredentials: passkeys.map((passkey) => ({ type: "public-key" as const, id: passkey.credentialId, transports: passkey.transports })),
    },
  };
}

// 본인 재확인 2단계: 응답이 이 회원의 패스키로 서명되었는지 검증한다. 확인 시각을 남기는 것은 라우트가 한다.
export async function finishPasskeyReverify(request: Request, userId: number, input: { challengeId: string } & AssertionInput) {
  await requireEnabled();
  const site = passkeySite(request);
  const record = await consumeChallenge(input.challengeId, "reverify");
  if (!record || record.userId !== userId) throw new ActionError("요청 시간이 지났습니다. 다시 시도해주세요.", { status: 400, code: "PASSKEY_CHALLENGE_EXPIRED" });
  await verifyAssertion(site, record.challenge, input, new ActionError("패스키를 확인하지 못했습니다. 다시 시도해주세요.", { status: 401, code: "PASSKEY_REJECTED" }), userId);
}
