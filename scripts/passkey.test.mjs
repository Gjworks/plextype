import assert from 'node:assert/strict';
import { createHash, createSign, generateKeyPairSync, randomBytes, sign as rawSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';

// src/core/utils/auth/webauthn.ts의 검증을 소프트웨어로 만든 인증기로 확인한다.
// 인증기는 실제 기기처럼 rpId 해시·flags·서명 횟수를 담은 인증기 데이터를 만들고 개인키로 서명한다.
const require = createRequire(import.meta.url);
const compiled = ts.transpileModule(readFileSync(new URL('../src/core/utils/auth/webauthn.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const webauthn = {};
new Function('require', 'exports', compiled)(require, webauthn);

const b64 = value => Buffer.from(value).toString('base64url');
const sha256 = value => createHash('sha256').update(value).digest();
const UP = 0x01, UV = 0x04, AT = 0x40;
const site = { origins: ['https://example.test'], rpId: 'example.test' };

function authenticator(algorithm = -7) {
  const keys = algorithm === -7 ? generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    : algorithm === -8 ? generateKeyPairSync('ed25519')
    : generateKeyPairSync('rsa', { modulusLength: 2048 });
  const credentialId = randomBytes(32);
  let counter = 0;
  const authData = ({ rpId = site.rpId, flags, attested = false, signCount = ++counter }) => {
    const header = Buffer.alloc(37);
    sha256(rpId).copy(header, 0);
    header[32] = flags;
    header.writeUInt32BE(signCount, 33);
    if (!attested) return header;
    const length = Buffer.alloc(2);
    length.writeUInt16BE(credentialId.length);
    // 자격 증명 ID 뒤의 COSE 공개키는 검증이 읽지 않으므로 아무 바이트나 둔다.
    return Buffer.concat([header, Buffer.alloc(16), length, credentialId, Buffer.from([0xa0])]);
  };
  const clientData = (type, challenge, origin = site.origins[0], extra = {}) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...extra }));
  return {
    algorithm,
    credentialId: b64(credentialId),
    publicKey: b64(keys.publicKey.export({ format: 'der', type: 'spki' })),
    create(challenge, { flags = UP | UV | AT, origin, rpId, extra } = {}) {
      return {
        clientDataJSON: b64(clientData('webauthn.create', challenge, origin, extra)),
        authenticatorData: b64(authData({ rpId, flags, attested: true, signCount: 0 })),
        publicKey: this.publicKey,
        algorithm,
      };
    },
    get(challenge, { flags = UP | UV, origin, rpId, signCount, type = 'webauthn.get' } = {}) {
      const clientDataJSON = clientData(type, challenge, origin);
      const authenticatorData = authData({ rpId, flags, signCount });
      const signed = Buffer.concat([authenticatorData, sha256(clientDataJSON)]);
      const signature = algorithm === -8 ? rawSign(null, signed, keys.privateKey) : createSign('sha256').update(signed).sign(keys.privateKey);
      return { clientDataJSON: b64(clientDataJSON), authenticatorData: b64(authenticatorData), signature: b64(signature) };
    },
  };
}

const rejects = (fn, code) => assert.throws(fn, error => error.name === 'PasskeyError' && error.code === code, `expected ${code}`);

test('a registered passkey signs in with each supported algorithm', () => {
  for (const algorithm of [-7, -8, -257]) {
    const device = authenticator(algorithm);
    const registered = webauthn.verifyPasskeyRegistration(device.create('register-challenge'), { ...site, challenge: 'register-challenge' });
    assert.deepEqual(registered, { credentialId: device.credentialId, publicKey: device.publicKey, algorithm, signCount: 0 });
    const result = webauthn.verifyPasskeyAssertion(device.get('login-challenge'), registered, { ...site, challenge: 'login-challenge' });
    assert.equal(result.signCount, 1);
  }
});

test('registration rejects the wrong ceremony, challenge, site and missing user verification', () => {
  const device = authenticator();
  const expected = { ...site, challenge: 'c1' };
  rejects(() => webauthn.verifyPasskeyRegistration(device.create('other'), expected), 'wrong_challenge');
  rejects(() => webauthn.verifyPasskeyRegistration(device.create('c1', { origin: 'https://evil.example.test' }), expected), 'wrong_origin');
  rejects(() => webauthn.verifyPasskeyRegistration(device.create('c1', { rpId: 'evil.test' }), expected), 'wrong_rp_id');
  rejects(() => webauthn.verifyPasskeyRegistration(device.create('c1', { flags: UP | AT }), expected), 'user_not_verified');
  rejects(() => webauthn.verifyPasskeyRegistration(device.create('c1', { flags: UV | AT }), expected), 'user_not_present');
  rejects(() => webauthn.verifyPasskeyRegistration(device.create('c1', { flags: UP | UV }), expected), 'missing_credential');
  rejects(() => webauthn.verifyPasskeyRegistration(device.create('c1', { extra: { crossOrigin: true } }), expected), 'cross_origin');
  // 로그인 응답을 등록에 쓸 수 없다.
  rejects(() => webauthn.verifyPasskeyRegistration({ ...device.create('c1'), clientDataJSON: device.get('c1').clientDataJSON }, expected), 'wrong_type');
  // 선언한 알고리즘과 다른 종류의 키, 약한 RSA 키는 받지 않는다.
  rejects(() => webauthn.verifyPasskeyRegistration({ ...device.create('c1'), algorithm: -257 }, expected), 'unsupported_algorithm');
  const weak = generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey.export({ format: 'der', type: 'spki' });
  rejects(() => webauthn.verifyPasskeyRegistration({ ...device.create('c1'), algorithm: -257, publicKey: b64(weak) }, expected), 'unsupported_algorithm');
  rejects(() => webauthn.verifyPasskeyRegistration({ ...device.create('c1'), publicKey: b64('not a key') }, expected), 'invalid_public_key');
});

test('sign-in rejects forged, replayed-elsewhere and cloned responses', () => {
  const device = authenticator();
  const stored = { publicKey: device.publicKey, algorithm: -7, signCount: 0 };
  const expected = { ...site, challenge: 'c2' };
  rejects(() => webauthn.verifyPasskeyAssertion(device.get('other'), stored, expected), 'wrong_challenge');
  // 같은 도메인의 다른 하위 도메인 페이지가 받아 낸 서명.
  rejects(() => webauthn.verifyPasskeyAssertion(device.get('c2', { origin: 'https://files.example.test' }), stored, expected), 'wrong_origin');
  rejects(() => webauthn.verifyPasskeyAssertion(device.get('c2', { rpId: 'evil.test' }), stored, expected), 'wrong_rp_id');
  rejects(() => webauthn.verifyPasskeyAssertion(device.get('c2', { flags: UP }), stored, expected), 'user_not_verified');
  rejects(() => webauthn.verifyPasskeyAssertion(device.get('c2', { type: 'webauthn.create' }), stored, expected), 'wrong_type');

  // 다른 기기의 키로 한 서명, 서명 뒤에 바꾼 인증기 데이터.
  rejects(() => webauthn.verifyPasskeyAssertion(authenticator().get('c2'), stored, expected), 'invalid_signature');
  const tampered = device.get('c2', { flags: UP });
  const bytes = Buffer.from(tampered.authenticatorData, 'base64url');
  bytes[32] = UP | UV;
  rejects(() => webauthn.verifyPasskeyAssertion({ ...tampered, authenticatorData: b64(bytes) }, stored, expected), 'invalid_signature');
  rejects(() => webauthn.verifyPasskeyAssertion({ ...device.get('c2'), signature: b64('garbage') }, stored, expected), 'invalid_signature');

  // 서명 횟수가 저장된 값보다 커지지 않으면 복제된 키로 본다. 세지 않는 인증기(늘 0)는 통과한다.
  rejects(() => webauthn.verifyPasskeyAssertion(device.get('c2', { signCount: 5 }), { ...stored, signCount: 5 }, expected), 'sign_count_rollback');
  rejects(() => webauthn.verifyPasskeyAssertion(device.get('c2', { signCount: 0 }), { ...stored, signCount: 5 }, expected), 'sign_count_rollback');
  assert.equal(webauthn.verifyPasskeyAssertion(device.get('c2', { signCount: 6 }), { ...stored, signCount: 5 }, expected).signCount, 6);
  assert.equal(webauthn.verifyPasskeyAssertion(device.get('c2', { signCount: 0 }), stored, expected).signCount, 0);
});

test('malformed input is rejected as a passkey error instead of crashing', () => {
  const expected = { ...site, challenge: 'c3' };
  const device = authenticator();
  rejects(() => webauthn.verifyPasskeyRegistration({ ...device.create('c3'), clientDataJSON: 'not base64url!' }, expected), 'invalid_encoding');
  rejects(() => webauthn.verifyPasskeyRegistration({ ...device.create('c3'), clientDataJSON: b64('not json') }, expected), 'invalid_client_data');
  rejects(() => webauthn.verifyPasskeyRegistration({ ...device.create('c3'), authenticatorData: b64(Buffer.alloc(10)) }, expected), 'invalid_authenticator_data');
  // 자격 증명 ID의 길이가 남은 데이터보다 길다고 적힌 경우.
  const truncated = Buffer.from(device.create('c3').authenticatorData, 'base64url').subarray(0, 60);
  rejects(() => webauthn.verifyPasskeyRegistration({ ...device.create('c3'), authenticatorData: b64(truncated) }, expected), 'invalid_credential_id');
});
