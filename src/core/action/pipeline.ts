// defineAction과 defineApi가 함께 쓰는 판정 로직. 요청·쿠키·DB에 닿지 않아 단독으로 테스트한다.
import type { z } from "zod";

// 요청한 사람. 액세스 토큰을 검증해 얻으며 비로그인이면 null이다.
export type Viewer = {
  id: number;
  accountId: string;
  isAdmin: boolean;
  groups: number[];
  nickName?: string | null;
  // 이 요청의 액세스 토큰이 속한 기기 세션(UserSession)의 id. 본인 재확인 여부를 세션 단위로 본다.
  sessionId?: string;
};

// guest는 누구나, member는 로그인한 회원, admin은 관리자만 통과한다.
// { permission }은 그 기능 권한(src/core/utils/permission)을 받은 회원과 관리자만 통과한다.
export type AuthRule = "guest" | "member" | "admin" | { permission: string };

// 실행하기 전에 요구하는 본인 재확인(src/core/utils/auth/reverify.ts).
export type ConfirmIdentityRule = {
  // 이 시간(초) 안에 패스키나 비밀번호로 본인 확인을 한 회원만 통과한다. 오래되었으면 code "REVERIFY_REQUIRED"로 거절한다.
  within: number;
  // 로그인도 본인 확인으로 칠지. 생략하면 친다(방금 로그인한 회원에게는 다시 묻지 않는다).
  // false면 패스키를 등록한 회원은 로그인한 뒤 따로 확인해야 통과한다. 패스키가 없는 회원의 로그인은 그래도 친다:
  // 방금 넣은 비밀번호를 다시 받는 것은 확인을 더하지 못한다.
  loginCounts?: boolean;
};

export type RateLimitRule = {
  // window초 동안 허용하는 횟수.
  limit: number;
  window: number;
  // 횟수를 세는 단위. 생략하면 로그인한 요청은 회원, 비로그인 요청은 IP로 센다.
  by?: "viewer" | "ip";
};

export type ActionErrorOptions = {
  // API 응답의 HTTP 상태. 서버 액션에서는 쓰이지 않는다.
  status?: number;
  // 클라이언트가 문구 대신 분기에 쓰는 값.
  code?: string;
  fieldErrors?: Record<string, string>;
};

// 핸들러가 사용자에게 보여줄 실패를 알릴 때 던진다. 이 밖의 예외는 내부 오류로 보고 문구를 숨긴다.
export class ActionError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string>;

  constructor(message: string, options: ActionErrorOptions = {}) {
    super(message);
    this.name = "ActionError";
    this.status = options.status ?? 400;
    this.code = options.code ?? "BAD_REQUEST";
    this.fieldErrors = options.fieldErrors;
  }
}

export const INTERNAL_ERROR_MESSAGE = "요청을 처리하지 못했습니다.";

// FormData를 일반 객체로 바꾼다. 같은 이름이 여러 번 오면 배열로 모은다. 이미 객체면 그대로 돌려준다.
export function toPlainInput(input: unknown): unknown {
  if (typeof FormData === "undefined" || !(input instanceof FormData)) return input;
  const plain: Record<string, unknown> = {};
  for (const key of new Set(input.keys())) {
    const values = input.getAll(key);
    plain[key] = values.length > 1 ? values : values[0];
  }
  return plain;
}

// hasPermission은 기능 권한을 조회하는 함수다. 이 파일이 DB에 닿지 않도록 부르는 쪽이 넘긴다.
export async function authorize(rule: AuthRule, viewer: Viewer | null, hasPermission: (viewer: Viewer, key: string) => Promise<boolean>) {
  if (rule === "guest") return;
  if (!viewer?.id) throw new ActionError("로그인이 필요합니다.", { status: 401, code: "UNAUTHORIZED" });
  if (rule === "admin" && !viewer.isAdmin) throw new ActionError("관리자 권한이 필요합니다.", { status: 403, code: "FORBIDDEN" });
  if (typeof rule === "object" && !await hasPermission(viewer, rule.permission)) {
    throw new ActionError("이 기능을 사용할 권한이 없습니다.", { status: 403, code: "FORBIDDEN" });
  }
}

// 스키마가 없으면 입력을 그대로 돌려준다. 실패하면 필드별 첫 오류를 담아 던진다.
export function validateInput<S extends z.ZodType>(schema: S | undefined, input: unknown): z.output<S> {
  if (!schema) return input as z.output<S>;
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0]?.toString();
    if (field && !fieldErrors[field]) fieldErrors[field] = issue.message;
  }
  throw new ActionError(parsed.error.issues[0]?.message || "입력값을 확인해주세요.", {
    status: 422, code: "INVALID_INPUT", fieldErrors,
  });
}

// 요청 제한에 쓸 주체. 셀 대상이 없으면 null을 돌려주고, 부르는 쪽은 제한 없이 통과시키지 않고 막는다.
export function rateLimitSubject(rule: RateLimitRule, viewer: Viewer | null, clientIp: string | null) {
  const useViewer = rule.by ? rule.by === "viewer" : Boolean(viewer?.id);
  if (useViewer) return viewer?.id ? `user:${viewer.id}` : null;
  return clientIp ? `ip:${clientIp}` : null;
}

// 프록시가 여러 주소를 이어 붙이므로 가장 앞의 주소(최초 요청자)를 쓴다.
export function clientIpFrom(forwardedFor: string | null, realIp: string | null) {
  return forwardedFor?.split(",")[0]?.trim() || realIp?.trim() || null;
}
