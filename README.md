# Plextype

회원, 게시판, 관리자, 알림, 첨부파일을 기본으로 갖춘 Next.js 웹 프레임워크입니다. 코어는 업데이트를 계속 받을 수 있게 두고, 프로젝트마다 다른 기능은 `src/extensions`에 쌓는 구조입니다.

![서비스의 기본부터 프로젝트만의 확장까지](docs/readme/features.png)

이 README는 두 저장소에 같은 내용으로 실립니다.

- `Gjworks/gjworks_web`: 원본 저장소. Plextype 코어와 gjworks.kr 전용 확장(`src/extensions`)을 함께 개발합니다.
- `Gjworks/plextype`: 배포판. 원본에서 전용 확장을 걸러낸 코어만 들어 있고, 새 프로젝트는 여기서 시작합니다.

## 기술 스택

| 영역 | 사용 기술 |
|---|---|
| 프레임워크 | Next.js 16 (App Router), React 19, TypeScript |
| 스타일 | Tailwind CSS 4 |
| DB | PostgreSQL, Prisma 7 |
| 세션·캐시 | Redis (ioredis) |
| 인증 | JWT access·refresh 토큰 쿠키, 리프레시 토큰 회전, QR 로그인 |
| 알림 | SSE 실시간 알림, Web Push(VAPID), Firebase FCM |
| 실행 환경 | Node.js 26 |

## 기본 기능

- 회원: 가입, 로그인, 프로필, 그룹, 비밀번호 변경·재설정, 로그인 시도 제한
- 게시판: 게시판 모듈, 글·댓글·분류, 그룹별 권한, 스킨
- 관리자: 대시보드, 회원·게시판·사이트·인증·알림·업로드·메일 설정
- 알림: 알림함, 실시간 토스트, 브라우저·모바일 푸시, PWA
- 첨부파일: 형식·용량 검사, 이미지 보정, 권한에 따른 파일 열람
- 통합 검색, 다크 모드, 최초 설치 화면

## 구조와 흐름

작게 시작해 필요한 흐름부터 차례로 연결합니다.

1. 코어를 단단하게: 회원, 게시판, 관리자, 설정처럼 서비스가 굴러가는 데 필요한 기본값을 코어가 맡습니다.
2. 서비스를 연결: 웹 화면, 서버 액션, API, 앱 인증과 알림을 같은 운영 상태 위에서 잇습니다.
3. 모듈을 확장: 프로젝트별 화면과 기능은 `src/extensions`에 두어 코어 업데이트와 분리합니다.

### 서비스를 지탱하는 기반

웹·관리자 화면과 Flutter 클라이언트가 같은 Next.js 서버에 붙고, 코어 모듈이 Redis, PostgreSQL, 파일 저장소를 씁니다. 주요 호출과 저장소 의존 관계만 그렸습니다.

![모듈과 데이터 기반](docs/readme/foundation.svg)

### 역할이 나뉜 요청 처리

화면은 서버 액션만 부르고, 서버 액션이 인증·권한 확인과 업무 로직을, 쿼리 파일이 DB 접근을 맡습니다. 점선은 Trigger가 연결된 액션이 성공했을 때 이어지는 알림 처리이며, Web Push와 FCM은 설정에 따라 실행됩니다.

![서버 액션의 처리 흐름과 알림 분기](docs/readme/request.svg)

### 코어 위에 더하는 확장

위쪽은 코어와 프로젝트의 레지스트리를 합쳐 스킨과 관리자 구성을 만드는 경로이고, 아래쪽은 실행 중 이벤트를 처리하는 Trigger 경로입니다. 두 경로는 서로 다른 역할을 합니다.

![화면 구성 레지스트리와 이벤트 확장](docs/readme/extensions.svg)

### 모듈별 모델, 하나의 스키마

코어와 확장의 Prisma 모델을 각자 위치에서 관리하고 하나의 스키마로 합칩니다. 스키마를 합치고 Client를 만드는 것만으로는 DB가 바뀌지 않으며, DB 반영은 마이그레이션으로 따로 합니다.

![Prisma 스키마 통합](docs/readme/schema.svg)

## 시작하기

Node.js 26, PostgreSQL, Redis가 필요합니다. `npm run setup`이 질문에 답한 값으로 `.env`를 만들고, 패키지 설치, 마이그레이션, Prisma Client 생성, 관리자 계정 seed까지 실행합니다.

```bash
git clone --no-tags git@github.com:Gjworks/plextype.git
cd plextype
npm run setup
npm run dev
```

- 브라우저에서 `http://localhost:3000`으로 접속합니다.
- setup의 DB·Redis 호스트 기본값은 Docker Compose용인 `postgres`, `redis`입니다. 로컬에 직접 띄운 PostgreSQL·Redis를 쓰면 `localhost`로 입력합니다.
- 관리자 비밀번호 기본값(`password1234`)과 DB 비밀번호 기본값은 예시이므로 setup에서 직접 입력합니다.
- `.env`는 저장소에 올리지 않습니다. 서버와 로컬은 각자 setup으로 만듭니다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run setup` | `.env` 생성, 설치, DB 초기화, 관리자 계정 생성 |
| `npm run dev` | 개발 서버 (포트 3000) |
| `npm run build` / `npm run start` | 운영 빌드와 실행 |
| `npm run prisma:sync` | 코어와 확장의 스키마·마이그레이션을 루트 `prisma/`로 합침 |
| `npm run prisma:generate` | `prisma:sync` 후 Prisma Client 생성 |
| `npm run migrate:dev -- --to <core\|기능 경로> --name <이름>` | 마이그레이션을 만들어 개발 DB에 적용하고 원본 폴더로 옮김 |
| `npm run extensions:check` / `extensions:sync` | 확장의 `routes.json`과 `src/app` 연결 파일을 검사·동기화 |
| `npm run plextype -- <명령>` | Store 패키지를 명령 줄에서 설치·업데이트·제거 (`connect`, `list`, `install`, `migrate`, `remove`, `adopt` 등) |
| `npm run migrate:deploy` | 스키마를 합치고 아직 적용되지 않은 마이그레이션을 개발 DB에 적용 |
| `npm run db:seed` | seed 실행 |
| `npm run release` | 버전과 변경 이력을 올리고 태그와 GitHub Release를 만들어 push. 올리는 대상은 "릴리스" 참고 |

`migrate:reset`과 `dbpush:push`는 DB 내용을 지우거나 마이그레이션 기록 없이 구조를 바꾸므로 개발 DB에서만 씁니다.

## 폴더 구조

```text
src/
├── app/            Next.js 라우트. (modules)는 코어 화면, (extensions)는 확장 연결 파일, api는 HTTP API
├── core/           공용 컴포넌트, 훅, 인증·DB·트리거 유틸, 코어 Prisma 원본
├── modules/        코어 모듈: user, posts, document, comment, attachment, notification, admin, installer
├── layouts/        기본·관리자·인증 레이아웃
├── widgets/        여러 화면이 함께 쓰는 복합 UI
├── extensions/     프로젝트 전용 기능. 배포판에는 들어 있지 않다
├── packages/       쉬운 설치로 Store에서 받은 패키지. 설치기가 관리한다
├── instrumentation.ts  서버가 뜰 때 백그라운드 작업 실행기를 시작한다
└── proxy.ts        요청 출처 검사와 페이지 접근 제어. 코어 proxy에 프로젝트 확장을 연결한다
prisma/             prisma:sync가 만드는 결과물. 직접 고치지 않는다
scripts/            스키마·라우트 동기화, 배포판 준비, 테스트
docs/readme/        이 README가 쓰는 이미지
setup.mjs           최초 설치 스크립트
```

데이터는 `화면(.tsx) → 서버 액션(*.action.ts) → 쿼리(*.query.ts)` 순서로만 흐릅니다. 화면에서 쿼리 파일을 직접 가져오지 않습니다.

## 코어와 확장

- 코어(`src/core`, `src/modules`, `src/layouts`, `src/widgets`)는 배포판으로 나가는 영역입니다. 프로젝트 요구는 먼저 확장으로 해결하고, 코어는 여러 프로젝트에 공통으로 필요한 변경만 넣습니다.
- 확장은 `src/extensions/<기능>/` 한 폴더에 화면, 액션, API, 스키마를 모읍니다. 라우트는 기능의 `routes.json`에 적고 `npm run extensions:sync`로 `src/app`에 연결합니다.
- 메뉴·스킨·레이아웃은 `src/extensions/registry.tsx`에서, 코어 이벤트에 붙는 로직은 트리거(`src/core/utils/trigger`)로 등록합니다.
- Store의 패키지는 관리자의 쉬운 설치나 `npm run plextype`으로 `src/packages`에 설치합니다. 라우트 연결과 메뉴·스킨 등록이 설치와 함께 되며, 직접 고치는 대신 같은 key로 `src/extensions`에 등록하거나 내 확장으로 가져와 씁니다. 설치기는 `src/modules/installer/README.md`, 패키지 규칙은 `src/extensions/store/README.md`에 있습니다.

### 서버 액션과 API 만들기

새 서버 액션은 `defineAction`, 새 HTTP API는 `defineApi`(둘 다 `src/core/action`)로 만듭니다. 인증, 요청 제한, 입력 검증, 오류 처리를 같은 순서로 처리하므로 핸들러에는 업무 로직만 둡니다.

```ts
// src/extensions/example/actions/example.action.ts
"use server";
import { z } from "zod";
import { ActionError, defineAction } from "@/core/action/defineAction";
import * as query from "./example.query";

export const saveExampleAction = defineAction({
  name: "example.save",
  auth: "member",
  input: z.object({ id: z.coerce.number().int().positive(), title: z.string().min(1, "제목을 입력해주세요.") }),
  rateLimit: { limit: 10, window: 60 },
  handler: async ({ input, viewer }) => {
    const example = await query.findExample(input.id);
    if (!example) throw new ActionError("대상을 찾을 수 없습니다.");
    return { success: true, message: "저장했습니다.", data: await query.updateExample(input.id, input.title, viewer!.id) };
  },
});
```

```ts
// src/extensions/example/api/example/route.ts
import { z } from "zod";
import { defineApi } from "@/core/action/defineApi";
import * as query from "../../actions/example.query";

export const GET = defineApi({
  name: "example.list",
  auth: "guest",
  input: z.object({ page: z.coerce.number().int().positive().default(1) }),
  handler: async ({ input }) => query.findExamples(input.page),
});
```

- `auth`는 `guest`(누구나), `member`(로그인한 회원), `admin`(관리자), `{ permission: "<key>" }`(그 기능 권한을 받은 회원)이고 생략하면 `member`입니다. `defineApi`는 `{ token: "<scope>" }`로 회원이 발급한 API 토큰도 받습니다.
- 입력은 `FormData`와 객체를 모두 받습니다. `FormData`의 값은 문자열이므로 숫자와 불리언은 `z.coerce`로 받습니다.
- 사용자에게 보여줄 실패는 `ActionError`로 던집니다. 그 밖의 예외는 서버 로그에만 남고 응답에는 고정 문구가 나갑니다.
- `defineApi`의 응답은 성공이면 `{ success: true, type: "success", message: "", data }`, 실패면 `{ success: false, type: "error", code, message, data: null }`입니다. 상태 코드는 인증 없음 401, 권한 없음 403, 입력 오류 422(`fieldErrors` 포함), 요청 제한 429(`Retry-After` 헤더), 내부 오류 500입니다.
- `confirmIdentity: { within: 300 }`을 달면 최근 300초 안에 패스키나 비밀번호로 본인 확인을 한 회원만 실행합니다. 오래되었으면 `code: "REVERIFY_REQUIRED"`로 실패하고, 화면은 `withIdentityCheck`(`@/modules/user/passkey/identityCheck`)로 호출을 감싸 확인받은 뒤 다시 실행합니다. 사용법은 확장 가이드(`src/extensions/docs/_docs/extensions.md`)의 "중요한 작업 전에 본인 재확인 받기"에 있습니다.
- `rateLimit`은 로그인한 요청은 회원별로, 비로그인 요청은 IP별로 셉니다. Redis에 닿지 못하면 요청을 통과시키지 않고 실패로 처리합니다.

### 코어 동작에 끼어들기

코어 파일을 고치지 않고 코어 동작을 막거나, 저장할 값을 바꾸거나, 끝난 뒤에 일을 더합니다. 세 가지는 등록하는 곳이 다릅니다.

| 종류 | 시점 | 할 수 있는 일 | 등록하는 곳 |
|---|---|---|---|
| guard | 실행 전 | `reject()`로 동작을 막는다 | `src/extensions/hooks.ts`의 `guards` |
| filter | 저장 직전 | 저장할 값을 바꿔 돌려준다 | `src/extensions/hooks.ts`의 `filters` |
| 트리거 | 성공한 뒤 | 알림 같은 부수 작업을 실행한다 | `src/extensions/triggerRegistry.ts` |

```ts
// src/extensions/hooks.ts
import { defineHooks, reject } from "@/core/utils/trigger/hooks";

export default defineHooks({
  guards: {
    "comment.saving": [({ input }) => {
      if (input.content.includes("광고")) return reject("사용할 수 없는 단어가 있습니다.", { content: "사용할 수 없는 단어가 있습니다." });
    }],
  },
  filters: {
    "comment.content": [(value) => value.trim()],
  },
});
```

코어가 내는 이벤트는 아래와 같고, 넘기는 값의 타입은 `src/core/utils/trigger/hooks.ts`의 `GuardEvents`·`FilterEvents`에 있습니다.

| 이벤트 | 종류 | 시점 |
|---|---|---|
| `comment.saving`, `document.saving`, `user.saving` | guard | 댓글·글·회원을 만들거나 고치기 직전. 코어의 권한 확인을 통과한 요청만 온다 |
| `comment.removing`, `document.removing`, `user.removing` | guard | 댓글·글·회원을 지우기 직전. 코어의 권한 확인을 통과한 요청만 온다 |
| `attachment.uploading` | guard | 크기·확장자·형식 검사를 통과한 파일을 저장하기 직전. 파일 이름·크기·형식만 온다 |
| `auth.signingIn` | guard | 아이디·비밀번호 로그인에서 비밀번호를 확인하기 전. 아이디·IP·클라이언트 종류만 온다 |
| `comment.content`, `document.content` | filter | 댓글·글 본문을 저장하기 직전 |
| `comment.saved`, `comment.removed`, `document.saved`, `document.removed`, `user.saved`, `user.removed` | 트리거 | 저장·삭제에 성공한 뒤 |
| `auth.signedIn`, `auth.signinFailed` | 트리거 | 로그인 세션을 발급한 뒤, 아이디·비밀번호 로그인이 틀린 뒤 |

- `defineAction`으로 만든 액션은 따로 연결하지 않아도 액션 이름(`name`)으로 guard와 트리거를 받습니다. guard에는 `{ input, viewer }`가, 트리거에는 `{ args: [input], result, viewer }`가 넘어갑니다.
- guard는 패키지, 프로젝트 순서로 실행하고 처음 막은 곳에서 멈춥니다. guard가 예외를 던지면 요청을 통과시키지 않고 실패로 처리합니다.
- filter가 예외를 던지면 그 filter만 건너뜁니다. 반드시 막아야 하는 검사는 guard로 만듭니다.
- 트리거는 응답을 기다리게 하지 않고 실행하며 실패해도 원래 동작에 영향을 주지 않습니다.
- 코어의 변경 액션(저장·수정·삭제)은 `wrapAction`(`src/core/action/wrapAction.ts`)으로 감싸져 있어, 이벤트 표에 없는 동작에도 guard와 트리거를 붙일 수 있습니다. 이벤트 이름은 `<모듈 폴더>.<액션 이름에서 Action을 뺀 것>`입니다(예: `posts.removePostsAdmin`, `user.resetPassword`). guard에는 `{ args, viewer }`가, 트리거에는 `{ args, result }`가 넘어가며 `args`는 그 액션이 받은 인자 그대로입니다. 이 guard는 액션의 권한 확인보다 먼저 실행되므로 `viewer`가 `null`일 수 있습니다. 감싼 액션은 각 `*.action.ts` 파일의 끝에 모여 있습니다.
- 등록에 `queue: true`를 주면 그 핸들러는 요청 안에서 실행되지 않고 작업 큐로 넘어갑니다. 실패하면 재시도되고(30초, 2분, 8분 뒤) 서버가 내려가도 남으므로, 메일·푸시·외부 API 호출에 씁니다. 큐의 핸들러는 요청 밖에서 실행되어 `cookies()`·로그인 세션·`context.args`를 쓸 수 없고, `data`와 `context.result`는 JSON으로 바뀐 값입니다(Date는 문자열). 두 번 실행해도 결과가 같게 만듭니다.
- `trigger.json`의 등록에는 `"queue": true`를, `defineTriggers`의 등록에는 `queue: true`와 큐에서 등록을 다시 찾을 `name`("<모듈 ID>.<하는 일>")을 적습니다.
- 자기 이벤트를 내려면 `runGuards`·`applyFilters`(`src/core/utils/trigger/hookHub.ts`)와 `dispatchTrigger`(`src/core/utils/trigger/triggerHub.ts`)를 부릅니다. 타입은 `GuardEvents`·`FilterEvents`와 트리거의 `TriggerEvents`(`src/core/utils/trigger/define.ts`)를 선언 병합으로 넓혀 붙입니다.
- Store 패키지는 루트의 `hooks.ts`와 `triggers.ts`가 설치와 함께 연결됩니다.

### 기능 권한과 설정 선언하기

관리자가 아닌 회원에게 특정 기능만 맡기려면 권한을 선언합니다. 선언한 권한은 관리자의 `회원 설정 > 기능 권한`에 나타나고, 거기서 회원 그룹에 맡깁니다.

```ts
// src/extensions/permissions.ts
import { definePermissions } from "@/core/utils/permission/define";

export default definePermissions([
  { key: "store.review", label: "상품 심사", description: "등록된 상품을 승인하거나 반려합니다." },
]);
```

```ts
// 액션과 API: 권한을 받은 회원과 관리자만 통과한다
export const approveProductAction = defineAction({ name: "store.product.approve", auth: { permission: "store.review" }, /* ... */ });

// 그 밖의 서버 코드
import { can } from "@/core/utils/permission/can";
if (!await can(viewer, "store.review")) return null;
```

- 관리자는 모든 권한을 가집니다. 대상을 고르지 않은 권한은 관리자만 쓸 수 있습니다.
- `key`는 부여 내용이 저장되는 이름이므로 한 번 정한 뒤에는 바꾸지 않습니다.
- 게시판의 목록·읽기·쓰기·댓글 권한은 게시판 설정에서 따로 다룹니다. 두 권한은 `Permission` 테이블을 함께 쓰며 기능 권한은 `moduleType`이 `capability`입니다.

기능의 설정은 선언만 하면 관리자의 `Settings > 확장 설정`에 입력 칸이 생깁니다. 값은 `AppSetting`에 `<group>.<필드 이름>` 키로 저장됩니다.

```ts
// src/extensions/store/settings.ts
import { defineSettings } from "@/core/utils/settings/define";

export const storeSettings = defineSettings({
  group: "store",
  label: "Store",
  fields: {
    reviewRequired: { type: "boolean", default: true, label: "심사 후 공개" },
    feeRate: { type: "number", default: 10, min: 0, max: 100, label: "수수료(%)" },
    payout: { type: "select", default: "manual", label: "정산 방식", options: [{ value: "manual", label: "수동" }, { value: "auto", label: "자동" }] },
  },
});

// src/extensions/settings.ts: 화면에 보일 묶음을 모은다
import { storeSettings } from "./store/settings";
export default [storeSettings];

// 값 읽기: 선언한 타입으로 돌아오고, 저장된 적 없는 필드는 기본값이다
import { getSettings } from "@/core/utils/settings/store";
const { feeRate } = await getSettings(storeSettings);
```

- 필드 종류는 `string`, `number`, `boolean`, `select`입니다. 저장된 값이 선언과 맞지 않으면 기본값을 씁니다.
- 비밀번호·API 키는 `type: "secret"`으로 선언합니다. 암호화해 저장하고(서버의 `SECRET_KEY` 필요) 관리자 화면에는 저장 여부만 보이며, 비워 두고 저장하면 기존 값을 그대로 둡니다. 그 밖의 타입은 평문으로 저장됩니다. `getSettings()`는 secret 필드를 풀어서 돌려주므로 그 값을 화면이나 로그로 내보내지 않습니다.
- Store 패키지는 루트의 `permissions.ts`와 `settings.ts`가 설치와 함께 연결됩니다.

### 백그라운드 작업과 예약

메일·푸시 발송처럼 오래 걸리거나 실패하면 다시 해야 하는 일은 응답 안에서 하지 않고 작업으로 큐에 넣습니다. 큐는 Redis에 있고, 서버가 뜰 때 시작되는 실행기(`src/instrumentation.ts`)가 꺼내 실행합니다.

```ts
// src/extensions/store/jobs/sendReceipt.ts
import { defineJob } from "@/core/utils/job/define";

export const sendReceiptJob = defineJob<{ orderId: number }>({
  name: "store.sendReceipt",
  retries: 3,
  handler: async ({ orderId }) => { /* 메일 발송 */ },
});

// src/extensions/jobs.ts: 실행기가 알아야 할 작업과 예약을 모은다
import { defineJobs } from "@/core/utils/job/define";
import { sendReceiptJob } from "./store/jobs/sendReceipt";
import { closeExpiredOrdersJob } from "./store/jobs/closeExpiredOrders";

export default defineJobs({
  jobs: [sendReceiptJob],
  schedules: [{ name: "store.closeExpiredOrders", schedule: { dailyAt: "03:00" }, job: closeExpiredOrdersJob }],
});

// 액션에서 큐에 넣기
import { enqueueJob } from "@/core/utils/job/queue";
await enqueueJob(sendReceiptJob, { orderId });
await enqueueJob(sendReceiptJob, { orderId }, { delaySeconds: 600 });
```

- 작업을 만들거나 `src/extensions/jobs.ts`를 고친 뒤에는 서버를 다시 시작해야 실행기가 새 목록을 읽습니다.
- 실패한 작업은 30초, 2분, 8분처럼 간격을 늘려 가며 `retries`번(기본 3번) 다시 실행하고, 다 쓰면 실패 보관함으로 갑니다. 관리자의 `사이트 관리 > 작업 큐`에서 다시 실행하거나 지웁니다.
- `payload`는 JSON으로 저장되므로 ID 같은 작은 값만 넣고, 필요한 데이터는 핸들러에서 다시 조회합니다.
- 실행 시간이 `timeoutSeconds`(기본 300초)를 넘기면 실행하던 서버가 죽은 것으로 보고 다시 실행합니다. 같은 작업이 두 번 실행되어도 결과가 같게 만듭니다.
- 예약은 `{ dailyAt: "HH:mm" }`(한국 시간)과 `{ everySeconds: n }`을 지원합니다. 서버가 여러 대여도 한 번만 실행되며, 실행 시각은 15초까지 늦어질 수 있습니다. 서버가 꺼져 있던 동안 지나간 시각은 켜진 뒤 한 번만 실행합니다.
- 실행기는 인스턴스마다 작업을 한 번에 하나씩 처리합니다. 작업 실행을 특정 인스턴스에만 맡기려면 나머지 인스턴스에 `JOB_WORKER=off`를 줍니다.
- 코어는 매일 04:00에 `AUDIT_LOG_RETENTION_DAYS`(기본 365)일보다 오래된 감사 로그를 지웁니다. 0 이하로 두면 지우지 않습니다.
- Store 패키지는 루트의 `jobs.ts`가 설치와 함께 연결됩니다.

### 로그와 감사 로그

서버 로그는 `log`(`src/core/utils/log/logger.ts`)로 남깁니다. 운영에서는 한 줄 JSON으로, 개발에서는 읽기 쉬운 형태로 출력합니다.

```ts
import { log } from "@/core/utils/log/logger";

log.info("order.paid", { orderId, amount });
log.error("order.payment_failed", { orderId, error });
```

- 첫 인자는 `<대상>.<일어난 일>` 형식의 고정된 이름으로 쓰고, 바뀌는 값은 둘째 인자에 넣습니다. 이름에 값을 섞지 않아야 같은 종류의 로그를 모아 볼 수 있습니다.
- 이름에 `password`, `token`, `secret`, `authorization`, `cookie`, `credential`이 든 필드는 값이 `[REDACTED]`로 바뀝니다. 그래도 회원의 본문이나 개인정보를 통째로 넘기지 않습니다.
- `defineAction`·`defineApi` 안에서 남긴 로그에는 요청 ID(`requestId`), 액션 이름(`action`), 회원 ID(`userId`)가 자동으로 붙습니다. `defineApi`는 요청에 `x-request-id` 헤더가 있으면 그 값을 씁니다.

감사 로그는 누가 무엇을 했는지 DB(`AuditLog`)에 남기는 기록이며 관리자의 `사이트 관리 > 감사 로그`에서 봅니다. 코어는 관리자의 회원 생성·수정, 회원 삭제와 탈퇴, 사이트·SEO·검색 설정 변경을 남깁니다.

```ts
// defineAction: 성공했을 때만 남는다
export const approveProductAdminAction = defineAction({
  name: "store.product.approve",
  auth: "admin",
  input: z.object({ id: z.coerce.number() }),
  audit: ({ input }) => ({ targetType: "product", targetId: input.id, summary: "상품 승인" }),
  handler: async ({ input }) => { /* ... */ },
});

// 그 밖의 서버 코드: 행위자는 현재 요청의 로그인 회원으로 채워진다
await recordAudit({ action: "store.product.reject", targetType: "product", targetId: id, summary: "상품 반려" });
```

- `audit: true`는 입력을 `metadata`로 남깁니다. 대상과 설명을 정하려면 함수를 넘깁니다.
- 관리자 행위와 되돌리기 어려운 변경(삭제, 권한·설정 변경)에 씁니다. 조회에는 쓰지 않습니다.
- 기록에 실패해도 원래 동작은 실패하지 않으며 실패는 서버 로그(`audit.record_failed`)에 남습니다.
- `recordAudit`은 `src/core/utils/audit/audit.ts`에 있습니다.

### 확장 테스트

guard·filter·트리거·작업은 `scripts/test-kit.mjs`로 서버와 DB 없이 테스트합니다. `loadTs`가 TypeScript 파일을 불러오고, 그 파일이 가져오는 모듈은 테스트가 넘긴 값으로 바뀝니다. 넘기지 않은 모듈을 가져오면 테스트가 실패하므로 실제 DB나 외부 서비스에 닿지 않습니다.

```js
// src/extensions/shop/hooks.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { loadTs, runGuards } from "../../../scripts/test-kit.mjs";

test("주문이 많은 회원의 댓글을 막는다", async () => {
  const hooks = loadTs("src/extensions/shop/hooks.ts", { "./actions/shop.query": { countOrders: async () => 9 } }).default;
  const result = await runGuards(hooks, "comment.saving", { input: { content: "안녕" }, viewer: { id: 1 } });
  assert.equal(result?.message, "잠시 후 다시 써주세요.");
});
```

```bash
node --test "src/extensions/**/*.test.mjs"
```

`applyFilters`, `fireTrigger`, `runJob`과 테스트 중의 로그를 담는 `logs`도 같은 파일에서 내보냅니다.

### 요청 단계 접근 제어 확장

`src/proxy.ts`는 코어 proxy(`src/core/proxy/defaultProxy.ts`)에 `@extensions/proxy`를 연결합니다. 이 경로는 `src/extensions/proxy.ts`가 있으면 그 파일을, 없으면 확장이 없는 코어 기본값(`src/core/proxy/defaultProxyExtension.ts`)을 가리키므로 파일을 만들기만 하면 적용됩니다.

```ts
// src/extensions/proxy.ts
import { NextResponse } from "next/server";
import type { ProxyExtension } from "@/core/proxy/defaultProxy";

const adminOnlyPaths = ["/user", "/auth/find", "/auth/reset-password", "/auth/register"];

export const proxyExtension: ProxyExtension = async (request, { getSession }) => {
  const { pathname } = request.nextUrl;
  if (!adminOnlyPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return;

  const session = await getSession();
  if (!session?.isAdmin) return NextResponse.redirect(new URL("/auth/signin", request.url));
};
```

- 코어가 먼저 `/storage/uploads` rewrite, 출처(CSRF) 검사, `/admin` 관리자 확인, `/user` 로그인 확인을 하고, 통과한 요청만 확장에 넘깁니다. 확장은 요청을 더 막을 수만 있고 코어가 막은 요청을 열 수는 없습니다.
- 확장이 응답을 돌려주면 그 응답으로 끝나고, 아무것도 돌려주지 않으면 코어가 요청을 통과시킵니다.
- `getSession()`은 코어가 검증한 `{ id, isAdmin }`을 돌려주며 비로그인이면 `null`입니다. 토큰을 검증할 때 DB와 Redis를 읽으므로 필요한 경로에서만 부릅니다.
- `/_next` 자산 요청에는 확장을 부르지 않습니다.
- `matcher` 같은 Next.js 정적 설정은 `src/proxy.ts`에 직접 적습니다.

## 패키지와 버전

`package.json` 한 파일을 코어와 프로젝트가 함께 고치면 코어를 병합할 때마다 충돌하므로 소유를 나눕니다.

| 항목 | 위치 | 고치는 쪽 |
|---|---|---|
| 코어가 쓰는 npm 패키지 | 루트 `package.json`의 `dependencies` | 코어 |
| 프로젝트·플러그인만 쓰는 npm 패키지 | `src/extensions/package.json` | 프로젝트 |
| Plextype 코어 버전 | `src/core/plextype.json`의 `version` | 코어 릴리스 |
| 프로젝트의 앱 이름과 버전 | 루트 `package.json`의 `name`, `version` | 프로젝트 |

- `src/extensions`는 npm workspace입니다. 루트에서 `npm install`을 한 번 실행하면 코어와 프로젝트 패키지가 함께 설치되고, 폴더가 없는 배포판에서도 그대로 동작합니다.
- 프로젝트 패키지는 `npm install <패키지> -w src/extensions`로 추가합니다. `src/extensions/package.json`이 없으면 아래 내용으로 먼저 만듭니다.
- React, Next.js, Prisma처럼 하나만 설치되어야 하는 패키지는 프로젝트에서 따로 추가하지 않고 코어 버전을 씁니다.
- Docker 이미지를 만들 때 루트 `package.json`만 복사해 `npm install`을 하면 `src/extensions/package.json`의 패키지가 빠집니다. `npm run build`는 시작할 때 이를 확인해 빠진 패키지가 있으면 `npm install`을 한 번 더 실행하므로 Dockerfile을 고치지 않아도 빌드됩니다. 이 단계에서 네트워크를 쓸 수 없는 환경이면 Dockerfile에서 소스를 복사한(`COPY . .`) 다음에 `RUN npm install`을 넣습니다.

- 원본과 배포판의 `package.json` `version`은 `0.1.0`으로 고정되어 있습니다. 릴리스가 이 줄을 바꾸면 자기 버전을 올린 프로젝트가 코어를 병합할 때마다 충돌하기 때문입니다. 프로젝트는 이 값을 자기 앱 버전으로 자유롭게 올립니다.
- `name`도 프로젝트가 자기 앱 이름으로 바꿉니다. 원본은 `plextype`에서 바꾸지 않으므로 병합 충돌이 없고, 릴리스 안내와 System Stack 위젯에 이 이름이 표시됩니다. `npm run setup`이 입력받은 `APP_NAME`으로 바꿔 주며, 나중에 바꿀 때는 `node scripts/set-app-name.mjs <이름>`을 씁니다. 이름은 영문 소문자, 숫자, `.`, `_`, `-`만 쓰고 영문 소문자나 숫자로 시작합니다.
- 관리자 대시보드의 System Stack 위젯이 앱 버전과 Plextype 버전을 따로 보여줍니다.

```json
{
  "name": "project-extensions",
  "private": true,
  "dependencies": {}
}
```

이 구조가 들어오기 전에 루트 `package.json`에 자기 패키지를 추가한 프로젝트는 코어를 병합할 때 그 패키지를 `src/extensions/package.json`으로 옮기고, 루트 `package.json`은 `version`만 자기 값으로 남깁니다.

### 릴리스

`npm run release`(`scripts/release.mjs`)는 저장소 종류에 맞는 release-it 설정을 골라 실행합니다.

| 저장소 | 설정 | 올리는 버전 | 변경 이력 |
|---|---|---|---|
| 배포판을 받아 만든 프로젝트 | `.release-it.json` | `package.json`의 `version` | `CHANGELOG.project.md` |
| Plextype 원본(`Gjworks/gjworks_web`) | `.release-it.plextype.json` | `src/core/plextype.json`의 `version` | `CHANGELOG.md` |

- 원본 저장소는 배포판으로 나가지 않는 `.github/workflows/sync-to-plextype.yml`이 있는지로 구분합니다.
- 두 경우 모두 `chore(release): v<버전>` 커밋과 `v<버전>` 태그를 만들어 push합니다. `GITHUB_TOKEN` 환경 변수가 있으면 GitHub Release도 자동으로 만들고, 없으면 내용이 채워진 작성 화면 링크를 출력합니다.
- 다음 버전은 지난 태그 이후 커밋 메시지의 `fix:`(패치), `feat:`(마이너) 접두사로 정합니다. 접두사를 쓰지 않는 프로젝트는 `npm run release -- 1.2.0`처럼 버전을 직접 줍니다.
- 프로젝트 릴리스는 `main`에 직접 쌓인 커밋만 봅니다(`--first-parent`). `git merge upstream/main`으로 들어온 코어 커밋은 프로젝트의 변경 이력과 다음 버전 계산에 들어가지 않습니다. 코어를 `rebase`로 받으면 코어 커밋이 프로젝트 이력에 직접 쌓여 이 구분이 되지 않으므로 `merge`를 씁니다.
- 프로젝트는 `CHANGELOG.md`와 `src/core/plextype.json`을 고치지 않습니다. 둘은 코어 병합으로만 바뀝니다.
- Plextype의 릴리스 태그(코어 버전)는 원본과 Plextype 저장소에만 둡니다. 프로젝트의 태그도 `v<버전>` 모양이라 섞이면 구분할 수 없으므로, 코어를 받을 때 태그는 가져오지 않습니다("코어 업데이트 받기" 참고).
- 프로젝트에서 `npm run release`를 실행하면 release-it을 부르기 전에, 이름과 해시가 Plextype 저장소의 태그와 같은 태그를 로컬에서 지우고 `remote.upstream.tagOpt`를 `--no-tags`로 맞춥니다. 대조는 `upstream` 리모트(없으면 `https://github.com/Gjworks/plextype.git`)의 태그 목록으로 하며, 목록을 가져오지 못하면 릴리스를 멈춥니다. 이미 `origin`에 올라간 Plextype 태그는 지우지 않고 지우는 명령만 출력합니다.

## DB 스키마와 마이그레이션

코어와 각 확장은 같은 모양의 `prisma` 폴더를 가집니다.

```text
src/core/prisma/                      코어
src/extensions/<기능>/prisma/          확장
  schema.prisma 또는 schema/*.prisma    스키마: 모델 정의
  migrations/<14자리 시각>_<이름>/       마이그레이션: DB를 바꾸는 SQL
```

- `npm run prisma:sync`가 이 원본들을 루트 `prisma/schema.prisma`와 `prisma/migrations`로 합칩니다. 배포 때 `prisma migrate deploy`는 합친 폴더를 읽습니다.
- 마이그레이션은 `npm run migrate:dev -- --to core --name add_user_memo`처럼 둘 곳을 정해 만듭니다. 확장은 `--to <기능 경로>`를 씁니다.
- 운영 DB 변경은 백업을 먼저 하고 `prisma migrate deploy`로만 적용합니다.

## 배포판 동기화

`Gjworks/gjworks_web`의 `main`에 push하면 `Sync to Plextype` 워크플로가 배포판을 만듭니다.

1. `src/extensions`, `src/app/(extensions)`, `src/app/(pages)`, `.github`, `AGENTS.md` 등 전용 파일을 이력에서 걸러냅니다.
2. `scripts/prepare-plextype.mjs`가 확장에 연결된 라우트 파일을 지우고 코어 기본 화면을 채웁니다.
3. 걸러낸 상태로 설치와 빌드가 되는지 검사한 뒤 `Gjworks/plextype`에 반영합니다.
4. 같은 파일로 코어 배포본을 만들어 Store에 올립니다(`scripts/publish-core.mjs`). 쉬운 설치의 코어 업데이트가 받는 파일이며, Actions secret `STORE_CORE_PUBLISH_TOKEN`이 없으면 건너뜁니다.

`prepare-plextype.mjs`는 `src/extensions`가 남아 있으면 중단하므로 원본 체크아웃에서는 실행되지 않습니다.

## 코어 잠금

배포판을 받은 프로젝트는 코어 파일을 고칠 수 없습니다. 코어를 고친 프로젝트는 코어 업데이트 때마다 충돌하고, 같은 버전인데도 프로젝트마다 동작이 달라지기 때문입니다.

배포판에는 코어 파일의 SHA-256 목록인 `src/core/plextype.lock.json`이 들어 있고, `scripts/core-lock.mjs`가 프로젝트의 파일을 이 목록과 견줍니다.

| 검사하는 때 | 연결된 곳 | 어긋나면 |
|---|---|---|
| `npm run dev` | `predev` | 개발 서버가 뜨지 않음 |
| `npm run build` | `prebuild` | 빌드 실패 |
| `git commit` | `.githooks/pre-commit`(`npm install`의 `prepare`가 등록) | 커밋 실패 |
| Claude Code의 파일 편집 | `.claude/settings.json`의 hook | 코어 경로의 편집을 실행 전에 막고, 명령 실행 뒤에도 검사 |
| 직접 실행 | `npm run core:check` | 어긋난 파일 목록을 출력 |

- **코어로 보는 것**: 배포판에 든 모든 파일의 수정과 삭제, 그리고 `src/core`, `src/modules`, `src/layouts`, `src/widgets`에 추가한 파일.
- **프로젝트의 것**: `src/extensions`, `src/app/(extensions)`, `src/app/(pages)`, `src/packages`, `public`, `README.md`, `.gitignore`, 루트 `package.json`의 `name`과 `version`, 확장이 넘겨받은 라우트 연결 파일(`npm run extensions:sync`가 만든 것).
- **코어가 바뀌는 길**: 코어 업데이트뿐입니다. 잠금 파일이 코어 파일과 함께 들어옵니다.
- **잠금 파일까지 고친 경우**: `npm run plextype -- verify`가 잠금 파일을 Store가 서명한 지금 버전의 것과 견주어 찾아냅니다. Store에 연결되어 있어야 합니다.
- **원본 저장소**(`.github/workflows/sync-to-plextype.yml`이 있는 곳)는 코어를 만드는 곳이라 검사하지 않습니다. 잠금 파일은 릴리스 워크플로가 `node scripts/core-lock.mjs --write`로 만들며 원본에는 없습니다.
- 잠금이 생기기 전에 코어를 고쳐 둔 프로젝트는 이 버전을 받은 뒤 검사가 실패합니다. 고친 내용을 `src/extensions`로 옮기고 파일을 배포판의 것으로 되돌립니다.

이 검사는 프로젝트의 사람과 AI 에이전트가 코어를 고치는 것을 막고 알리는 장치입니다. 저장소를 가진 사람이 검사 자체를 지우는 것까지 막지는 못하며, 그 경우는 Store의 서명 대조와 코어 업데이트의 충돌로 드러납니다.

## 코어 업데이트 받기

방법은 둘이고, 프로젝트마다 하나로 정합니다.

- **쉬운 설치**: 관리자의 쉬운 설치 > 코어 업데이트 탭이나 `npm run plextype -- core`로 Store의 코어 배포본을 받습니다. git의 `upstream`이 필요 없습니다. 동작은 `src/modules/installer/README.md`의 "코어 업데이트"에 있습니다.
- **git 병합**: 아래처럼 배포판 저장소를 병합합니다.

배포판에서 시작한 프로젝트는 자기 저장소를 `origin`, 배포판을 `upstream`으로 두고 코어 변경을 병합합니다.

```bash
git remote add upstream https://github.com/Gjworks/plextype.git
git config remote.upstream.tagOpt --no-tags
git fetch upstream
git merge upstream/main
npm install
npm run prisma:generate
```

`tagOpt --no-tags`는 Plextype의 릴리스 태그가 프로젝트 태그와 섞이지 않게 합니다. 받은 코어의 버전은 `src/core/plextype.json`에서 확인합니다. `git clone`은 태그도 함께 받으므로 배포판을 처음 받을 때는 `git clone --no-tags`를 씁니다. 그래도 남아 있는 Plextype 태그는 `npm run release`가 릴리스 전에 지웁니다("릴리스" 참고).

병합 뒤 새 마이그레이션이 있으면 개발 DB에는 `npm run migrate:dev`, 운영 DB에는 배포 과정의 `prisma migrate deploy`로 적용합니다. 코어 파일은 잠겨 있어 프로젝트에서 고칠 수 없으므로("코어 잠금") 변경은 확장에 둡니다.

## 검증

```bash
npm run build
npm run extensions:check
node --test scripts/sync-prisma.test.mjs scripts/prepare-plextype.test.mjs
node --test scripts/core-lock.test.mjs scripts/trigger-queue.test.mjs scripts/wrap-action.test.mjs scripts/test-kit.test.mjs
node --test scripts/define-action.test.mjs scripts/hooks.test.mjs scripts/logger.test.mjs scripts/permission-settings.test.mjs scripts/job.test.mjs
```

## 더 읽을 문서

원본 저장소를 실행하면 `/docs`에서 아래 문서를 볼 수 있습니다. 원본 파일은 `src/extensions/docs/_docs/`에 있습니다.

![문서 화면](docs/readme/docs.png)

- 시작하기, 프로젝트 구조, Extensions, Layouts & Page
- Project API: 기능별 API·스키마와 DB 적용 절차
- API Reference: 코어 HTTP API의 인증, 요청, 응답, 오류
- Posts, Components, 운영 규칙

변경 이력은 [CHANGELOG.md](CHANGELOG.md)에 있습니다.
