// 코어 동작이 실행되기 전에 끼어드는 두 가지 훅의 형식과 실행 규칙. 실행된 뒤의 일은 트리거(define.ts)가 맡는다.
// - guard: 동작을 막는다. reject()를 돌려주면 그 문구로 실패한다.
// - filter: 저장할 값을 바꾼다. 돌려준 값이 다음 filter와 저장 로직으로 넘어간다.
// 등록된 훅을 읽어 실행하는 쪽은 hookHub.ts다. 이 파일은 요청·DB에 닿지 않는다.
import type { ActionResponse } from "@/core/types/actions";
import { log } from "@/core/utils/log/logger";

// 동작을 요청한 회원. 액세스 토큰에서 얻은 값이다.
export type HookViewer = { id: number; isAdmin?: boolean | null; groups?: number[] };

// 코어가 내는 guard 이벤트와 넘기는 값. 확장은 선언 병합으로 자기 이벤트를 더한다.
// defineAction으로 만든 액션은 액션 이름이 곧 이벤트 이름이고 { input, viewer }를 넘긴다.
export interface GuardEvents {
  // 댓글을 쓰거나 고치기 직전. id가 null이면 새 댓글이다.
  "comment.saving": { input: { id: number | null; documentId: number; parentId: number | null; content: string }; viewer: HookViewer };
  // 글을 쓰거나 고치기 직전. id가 없으면 새 글이다.
  "document.saving": { input: { id?: number | null; mid: string; moduleId: number; title?: string | null; content?: string | null; categoryId?: number | null; extraFieldData?: Record<string, unknown> }; viewer: HookViewer };
  // 회원을 만들거나 고치기 직전. 가입, 프로필 수정, 관리자의 회원 편집이 모두 지난다.
  // 권한 확인을 통과한 삭제 요청. 댓글과 글은 작성자 또는 관리자가, 회원은 관리자 또는 본인(탈퇴)이 지운다.
  "comment.removing": { input: { id: number; documentId: number; userId: number | null }; viewer: HookViewer };
  "document.removing": { input: { id: number; mid: string; moduleId: number; userId: number | null }; viewer: HookViewer };
  "user.removing": { input: { id: number; accountId: string } };
  // 크기·확장자·실제 형식 검사를 통과한 업로드. 저장하기 직전이며 파일 내용은 넘기지 않는다.
  "attachment.uploading": { input: { name: string; size: number; mimeType: string; extension: string }; viewer: { id: number } };
  // 아이디·비밀번호 로그인 요청. 잠금 확인을 지난 뒤이고 비밀번호를 확인하기 전이다. 비밀번호는 넘기지 않는다.
  "auth.signingIn": { input: { accountId: string; ip: string | null; client: "web" | "mobile" } };
  "user.saving": { input: { id?: number | null; accountId?: string; email_address?: string; nickName?: string }; isNew: boolean; isProfileUpdate: boolean };
}

// 코어가 내는 filter 이벤트. value는 바꿀 값, context는 판단에 쓰는 주변 정보다.
export interface FilterEvents {
  // 저장 직전의 댓글 본문.
  "comment.content": { value: string; context: { documentId: number; viewer: HookViewer } };
  // 저장 직전의 글 본문. 에디터가 만든 문자열(Tiptap JSON 또는 HTML) 그대로다.
  "document.content": { value: string; context: { mid: string; viewer: HookViewer } };
}

export type Rejection = { rejected: true; message: string; fieldErrors?: Record<string, string> };

// guard가 동작을 막을 때 돌려준다. fieldErrors를 주면 폼이 해당 입력 칸에 문구를 붙인다.
export const reject = (message: string, fieldErrors?: Record<string, string>): Rejection => ({ rejected: true, message, fieldErrors });

export type GuardHandler<P = any> = (payload: P) => Promise<Rejection | void> | Rejection | void;
// 값을 바꾸지 않으려면 아무것도 돌려주지 않는다.
export type FilterHandler<V = any, C = any> = (value: V, context: C) => Promise<V | void> | V | void;

export type HookRegistration = {
  guards?: { [E in keyof GuardEvents]?: GuardHandler<GuardEvents[E]>[] } & { [event: string]: GuardHandler[] | undefined };
  filters?: { [E in keyof FilterEvents]?: FilterHandler<FilterEvents[E]["value"], FilterEvents[E]["context"]>[] } & { [event: string]: FilterHandler[] | undefined };
};

// 패키지는 루트의 hooks.ts에서, 프로젝트는 src/extensions/hooks.ts에서 이 결과를 export default로 내보낸다.
export const defineHooks = (config: HookRegistration) => config;

export const GUARD_FAILED_MESSAGE = "요청을 확인하지 못했습니다. 잠시 후 다시 시도해주세요.";

// 등록 순서대로 실행하고 처음 막은 guard의 응답을 돌려준다. 모두 통과하면 null이다.
// guard가 예외를 던지면 통과시키지 않는다. 검사가 고장 났을 때 막아야 할 요청이 지나가지 않게 하기 위함이다.
export async function runGuardsWith(sources: HookRegistration[], event: string, payload: unknown): Promise<ActionResponse<never> | null> {
  for (const source of sources) {
    for (const guard of source.guards?.[event] ?? []) {
      try {
        const result = await guard(payload);
        if (result?.rejected) {
          return { success: false, type: "error", message: result.message, ...(result.fieldErrors ? { fieldErrors: result.fieldErrors } : {}) };
        }
      } catch (error) {
        log.error("hook.guard_failed", { event, error });
        return { success: false, type: "error", message: GUARD_FAILED_MESSAGE };
      }
    }
  }
  return null;
}

// 등록 순서대로 값을 이어 넘긴다. filter가 예외를 던지면 그 filter만 건너뛰고 직전 값을 유지한다.
// 값을 다듬는 일이 실패했다고 저장 자체를 막지 않기 위함이므로, 막아야 하는 검사는 filter가 아니라 guard로 만든다.
export async function applyFiltersWith<V>(sources: HookRegistration[], event: string, value: V, context: unknown): Promise<V> {
  let current = value;
  for (const source of sources) {
    for (const filter of source.filters?.[event] ?? []) {
      try {
        const next = await filter(current, context);
        if (next !== undefined) current = next as V;
      } catch (error) {
        log.error("hook.filter_failed", { event, error });
      }
    }
  }
  return current;
}
