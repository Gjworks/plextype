import "server-only";
import extensionSettings from "@extensions/settings";
import { installedSettings } from "@/packages/installedSettings";
import {
  mergeSettingsDefinitions, parseSettingValues, secretFieldNames, serializeSettingValues, settingKey,
  type SettingFields, type SettingsDefinition, type SettingValues,
} from "./define";
import { decryptSecret, encryptSecret, secretEncryptionReady } from "@/core/utils/crypto/secret";
import { log } from "@/core/utils/log/logger";
import { getSettingsByKeysQuery, upsertSettingsQuery } from "./settings.query";

// 쉬운 설치 패키지, 프로젝트 확장 순서로 합친 설정 선언 목록. 관리자의 확장 설정 화면이 이 목록으로 폼을 그린다.
export const getSettingsDefinitions = () => mergeSettingsDefinitions([...installedSettings, extensionSettings]);

// 선언한 타입으로 바꾼 현재 값. 저장된 적 없는 필드는 기본값이다.
export async function getSettings<F extends SettingFields>(definition: SettingsDefinition<F>): Promise<SettingValues<F>> {
  const keys = Object.keys(definition.fields).map((name) => settingKey(definition.group, name));
  const rows = await getSettingsByKeysQuery(keys);
  const values = parseSettingValues(definition, Object.fromEntries(rows.map((row) => [row.key, row.value]))) as Record<string, unknown>;
  for (const name of secretFieldNames(definition)) {
    if (!values[name]) continue;
    try {
      values[name] = decryptSecret(String(values[name]));
    } catch {
      // SECRET_KEY가 바뀌면 풀 수 없다. 값이 없는 것으로 다루고 다시 입력하게 한다.
      log.warn("settings.secret_unreadable", { group: definition.group, field: name });
      values[name] = "";
    }
  }
  return values as SettingValues<F>;
}

// input에 든 필드만 검증해 저장한다. 오류가 하나라도 있으면 저장하지 않고 필드별 오류를 돌려준다.
export async function saveSettings(definition: SettingsDefinition, input: Record<string, unknown>) {
  const { values, fieldErrors } = serializeSettingValues(definition, input);
  if (Object.keys(fieldErrors).length > 0) return { saved: false as const, fieldErrors };
  for (const name of secretFieldNames(definition)) {
    if (!(name in values)) continue;
    if (!secretEncryptionReady()) return { saved: false as const, fieldErrors: { [name]: "서버에 SECRET_KEY가 없어 비밀 값을 저장할 수 없습니다." } };
    values[name] = encryptSecret(values[name]);
  }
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
