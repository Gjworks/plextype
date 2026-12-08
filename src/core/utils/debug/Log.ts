import { log } from "@/core/utils/log/logger";

// 전역 Log(globalThis.Log)로 쓰던 예전 로거. 이 이름을 쓰는 확장이 계속 동작하도록 남겨 두고, 출력은 log로 넘긴다.
// 그래서 운영에서는 다른 로그와 같은 한 줄 JSON으로 나오고 비밀번호·토큰 필드가 가려진다.
// 새 코드는 Log가 아니라 log(@/core/utils/log/logger)를 쓴다.
export default class Log {
  static info(params: unknown) {
    log.info("legacy.log", { value: params });
  }

  static warn(params: unknown) {
    log.warn("legacy.log", { value: params });
  }

  static error(params: unknown) {
    log.error("legacy.log", { value: params });
  }
}
