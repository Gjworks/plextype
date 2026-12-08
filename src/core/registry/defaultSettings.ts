// src/extensions/settings.ts가 없는 프로젝트(배포판 포함)에서 @extensions/settings가 가리키는 기본값. 선언한 설정이 없다.
import type { SettingsDefinition } from "@/core/utils/settings/define";

const settings: SettingsDefinition[] = [];

export default settings;
