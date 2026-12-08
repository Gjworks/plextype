// 쉬운 설치 패키지가 코어 이벤트 뒤에 실행할 일을 등록하는 형식.
// 패키지는 루트의 triggers.ts에서 defineTriggers의 결과를 export default로 내보내고,
// 설치기가 그것을 src/packages/installedTriggers.ts에 모아 트리거 허브(triggerHub.ts)가 읽는다.

// 이벤트를 일으킨 쪽이 넘기는 값. withTrigger로 감싼 액션은 인자(args)와 결과(result)를 넘긴다.
// queue: true로 등록한 핸들러는 result(JSON으로 바뀐 값)와 queued: true만 받는다.
export type TriggerContext = { args?: unknown[]; result?: any; queued?: boolean; [key: string]: any };

// data는 map을 result에 대어 만든 값이다. map이 없으면 빈 객체이므로 context.result를 직접 읽는다.
export type TriggerHandler<R = any> = (data: Record<string, any>, context: TriggerContext & { result: R }) => Promise<void> | void;

// 코어가 일으키는 이벤트와 context.result의 모양. defineTriggers가 이 이름의 핸들러에 타입을 붙인다.
// 자기 이벤트의 타입은 선언 병합으로 더한다: declare module "@/core/utils/trigger/define" { interface TriggerEvents { "shop.ordered": { ... } } }
// 여기에 없는 이름(wrapAction·defineAction의 액션 이름 등)도 등록할 수 있고 result는 any다.
type ActionResult<D> = { success: boolean; type?: string; message?: string; data?: D };
export interface TriggerEvents {
  "comment.saved": ActionResult<{ id: number; documentId: number; userId: number | null; parentId: number | null; content: string; [key: string]: any }>;
  "comment.removed": ActionResult<{ id: number; documentId: number; userId: number | null }>;
  "document.saved": ActionResult<{ id: number; slug?: string | null; title?: string | null; userId: number | null; [key: string]: any }>;
  "document.removed": ActionResult<{ id: number; userId: number | null; [key: string]: any }>;
  // 저장된 회원. 가입이면 _isNew가 true다.
  "user.saved": { id: number; accountId: string; email_address?: string | null; nickName?: string | null; _isNew?: boolean; [key: string]: any };
  "user.removed": { id: number; accountId: string; email_address?: string | null; nickName?: string | null; [key: string]: any };
  // source는 로그인 경로(비밀번호·QR·소셜 제공자 이름)다.
  "auth.signedIn": { userId: number; accountId: string; ip?: string | null; source: string | null };
  "auth.signinFailed": { accountId: string; ip?: string | null };
}

export type TriggerRegistration<R = any> = {
  // 이름 대신 함수를 직접 넘긴다. 이름으로 찾으면 여러 패키지의 핸들러 이름이 겹칠 수 있다.
  handler: TriggerHandler<R>;
  // trigger.json의 map과 같은 규칙: result 안의 경로("data.content") 또는 "{{경로}}"가 든 문자열.
  map?: Record<string, unknown>;
  // true면 요청 안에서 실행하지 않고 작업 큐(job/queue.ts)에 넘긴다. 메일·푸시·외부 API 호출처럼 느리거나 실패할 수 있는 일에 쓴다.
  // - 실패하면 재시도되므로 두 번 실행해도 결과가 같게 만든다.
  // - 요청 밖에서 실행된다. cookies()·headers()와 로그인 세션을 읽을 수 없고 context.args가 없다.
  // - data와 context.result는 JSON으로 저장되었다가 돌아온다(Date는 문자열).
  // trigger.json의 등록에도 같은 뜻으로 "queue": true를 쓴다.
  queue?: boolean;
  // 큐에서 이 등록을 다시 찾는 이름("<모듈 ID>.<하는 일>"). 생략하면 handler 함수의 이름을 쓴다. queue를 쓸 때는 적는다.
  name?: string;
};

// key는 이벤트 이름(예: "comment.saved").
export type PackageTriggers = Record<string, TriggerRegistration[]>;

type TypedTriggers = { [E in keyof TriggerEvents]?: TriggerRegistration<TriggerEvents[E]>[] } & { [event: string]: TriggerRegistration[] | undefined };

export const defineTriggers = (config: TypedTriggers) => config as PackageTriggers;
