# 설치한 패키지

쉬운 설치(관리자 화면 또는 `npm run plextype`)가 Store에서 받은 패키지를 두는 곳입니다.
이 폴더 안의 내용은 설치기가 관리하므로 직접 고치지 않습니다. 업데이트하면 폴더가 통째로 바뀝니다.

- `<패키지ID>/`: 설치된 패키지의 소스. `plextype.package.json`에 버전과 파일 목록이 있습니다.
- `index.ts`: 설치된 패키지 가운데 `registry.ts(x)`를 가진 것의 등록 목록. 설치·제거 때마다 다시 만듭니다.
  코어(`src/core/registry/coreRegistry.tsx`)가 이 목록을 읽어, 패키지의 관리자 메뉴와 스킨을 따로 등록하지 않아도 쓰게 합니다.
- `installedTriggers.ts`: 설치된 패키지 가운데 `triggers.ts`를 가진 것의 트리거 목록. 설치·제거 때마다 다시 만듭니다.
  트리거 허브(`src/core/utils/trigger/triggerHub.ts`)가 이 목록을 읽어 코어 이벤트 뒤에 패키지의 핸들러를 실행합니다.
- `installedHooks.ts`: 설치된 패키지 가운데 `hooks.ts`를 가진 것의 guard·filter 목록. 설치·제거 때마다 다시 만듭니다.
  훅 허브(`src/core/utils/trigger/hookHub.ts`)가 이 목록을 읽어 코어 동작 전에 패키지의 검사와 값 변환을 실행합니다.
- `installedJobs.ts`: 설치된 패키지 가운데 `jobs.ts`를 가진 것의 작업·예약 목록. 설치·제거 때마다 다시 만듭니다.
  작업 실행기(`src/core/utils/job/start.ts`)가 서버가 뜰 때 이 목록을 읽으므로, 설치·제거한 뒤 서버를 다시 시작해야 반영됩니다.
- `installedPermissions.ts`, `installedSettings.ts`: 설치된 패키지 가운데 `permissions.ts`, `settings.ts`를 가진 것의 기능 권한·설정 선언 목록. 설치·제거 때마다 다시 만듭니다.
  관리자의 기능 권한 화면과 확장 설정 화면이 이 목록을 읽어 패키지의 권한과 설정을 보여줍니다.
- `installedLoginProviders.ts`: 설치된 패키지 가운데 `loginProviders.ts(x)`를 가진 것의 로그인 수단 목록. 설치·제거 때마다 다시 만듭니다.
  로그인·가입 화면(`src/core/utils/auth/loginProviders.ts`)이 이 목록을 읽어 버튼을 그립니다.
- `installedSocialProviders.ts`: 설치된 패키지 가운데 `socialProviders.ts`를 가진 것의 소셜 로그인 제공자 목록. 설치·제거 때마다 다시 만듭니다.
  소셜 로그인(`src/modules/user/social/registry.ts`)이 이 목록을 읽어 코어의 기본 제공자 뒤에 잇습니다.

직접 만드는 기능은 `src/extensions`에 둡니다. 패키지를 고쳐 쓰려면 여기서 고치지 말고 둘 중 하나를 씁니다.

- 기능 패키지에 남아 있는 화면만 바꿀 때: 패키지가 README에 밝힌 뷰의 key로 `src/extensions/registry.tsx`의 `views`에 자기 컴포넌트를 등록합니다. 패키지는 그대로 남아 업데이트를 받습니다.
- 등록된 단위(스킨의 화면, 레이아웃, 메뉴)만 바꿀 때: `src/extensions`에 만들어 같은 key로 등록합니다. 같은 key는 `src/extensions/registry.tsx` 쪽이 이깁니다.
- 안쪽까지 고칠 때: 쉬운 설치의 `내 확장으로 가져오기`로 패키지를 `src/extensions`로 옮깁니다.

설치와 검증의 자세한 내용은 `src/modules/installer/README.md`를 봅니다.
