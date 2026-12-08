import "server-only";
import extensionSettings from "@extensions/settings";
import { installedSettings } from "@/packages/installedSettings";
import {
  mergeSettingsDefinitions, parseSettingValues, serializeSettingValues, settingKey,
  type SettingFields, type SettingsDefinition, type SettingValues,
} from "./define";
import { getSettingsByKeysQuery, upsertSettingsQuery } from "./settings.query";

// 쉬운 설치 패키지, 프로젝트 확장 순서로 합친 설정 선언 목록. 관리자의 확장 설정 화면이 이 목록으로 폼을 그린다.
export const getSettingsDefinitions = () => mergeSettingsDefinitions([...installedSettings, extensionSettings]);

// 선언한 타입으로 바꾼 현재 값. 저장된 적 없는 필드는 기본값이다.
export async function getSettings<F extends SettingFields>(definition: SettingsDefinition<F>): Promise<SettingValues<F>> {
  const keys = Object.keys(definition.fields).map((name) => settingKey(definition.group, name));
  const rows = await getSettingsByKeysQuery(keys);
  return parseSettingValues(definition, Object.fromEntries(rows.map((row) => [row.key, row.value])));
}

// input에 든 필드만 검증해 저장한다. 오류가 하나라도 있으면 저장하지 않고 필드별 오류를 돌려준다.
export async function saveSettings(definition: SettingsDefinition, input: Record<string, unknown>) {
  const { values, fieldErrors } = serializeSettingValues(definition, input);
  if (Object.keys(fieldErrors).length > 0) return { saved: false as const, fieldErrors };
  await upsertSettingsQuery(Object.entries(values).map(([name, value]) => ({
    key: settingKey(definition.group, name),
    value,
    group: definition.group,
    label: definition.fields[name].label,
    description: definition.fields[name].description,
    isPublic: false,
  })));
  return { saved: true as const, fieldErrors: {} };
}
