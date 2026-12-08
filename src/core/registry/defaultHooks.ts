// src/extensions/hooks.ts가 없는 프로젝트(배포판 포함)에서 @extensions/hooks가 가리키는 기본값. 등록된 훅이 없다.
import { defineHooks } from "@/core/utils/trigger/hooks";

export default defineHooks({});
