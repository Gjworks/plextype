// 확장이 선언하는 설정의 형식과 값 변환 규칙. 선언만 하면 관리자의 확장 설정 화면에 입력 칸이 생긴다.
// 요청·DB에 닿지 않아 클라이언트 컴포넌트에서도 가져올 수 있다. 값을 읽고 쓰는 쪽은 store.ts다.

type FieldBase = {
  // 관리자 화면의 입력 칸 이름과 도움말.
  label: string;
  description?: string;
};

export type SettingField =
  | (FieldBase & { type: "string"; default: string; maxLength?: number })
  | (FieldBase & { type: "number"; default: number; min?: number; max?: number })
  | (FieldBase & { type: "boolean"; default: boolean })
  | (FieldBase & { type: "select"; default: string; options: Array<{ value: string; label: string }> });

export type SettingFields = Record<string, SettingField>;

export type SettingsDefinition<F extends SettingFields = SettingFields> = {
  // 설정 묶음의 이름(예: "store"). AppSetting의 group이 되고 key는 "<group>.<필드 이름>"이 된다. 한 번 정한 뒤에는 바꾸지 않는다.
  group: string;
  // 관리자 화면의 묶음 제목.
  label: string;
  description?: string;
  fields: F;
};

export type SettingValues<F extends SettingFields> = {
  [K in keyof F]: F[K] extends { type: "number" } ? number : F[K] extends { type: "boolean" } ? boolean : string;
};

// 비밀번호·API 키처럼 암호화해야 하는 값은 이 방식으로 선언하지 않는다. 값이 평문으로 저장된다.
export const defineSettings = <F extends SettingFields>(definition: SettingsDefinition<F>) => definition;

export const settingKey = (group: string, field: string) => `${group}.${field}`;

// 저장된 문자열을 선언한 타입의 값으로 바꾼다. 저장된 값이 없거나 선언과 맞지 않으면 기본값을 쓴다.
export function parseSettingValue(field: SettingField, raw: string | null | undefined): string | number | boolean {
  if (raw === null || raw === undefined) return field.default;
  if (field.type === "boolean") return raw === "true" ? true : raw === "false" ? false : field.default;
  if (field.type === "number") {
    const value = Number(raw);
    return raw.trim() !== "" && Number.isFinite(value) ? value : field.default;
  }
  if (field.type === "select") return field.options.some((option) => option.value === raw) ? raw : field.default;
  return raw;
}

export function parseSettingValues<F extends SettingFields>(definition: SettingsDefinition<F>, stored: Record<string, string | null | undefined>) {
  const values: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(definition.fields)) {
    values[name] = parseSettingValue(field, stored[settingKey(definition.group, name)]);
  }
  return values as SettingValues<F>;
}

// 입력을 검증해 저장할 문자열로 바꾼다. 선언에 없는 필드는 버리고, 입력에 없는 필드는 건드리지 않는다.
// 맞지 않는 값이 있으면 필드별 오류를 돌려주고 아무것도 저장하지 않게 한다.
export function serializeSettingValues(definition: SettingsDefinition, input: Record<string, unknown>) {
  const values: Record<string, string> = {};
  const fieldErrors: Record<string, string> = {};
  for (const [name, field] of Object.entries(definition.fields)) {
    if (!(name in input)) continue;
    const raw = input[name];
    if (field.type === "boolean") {
      if (raw === true || raw === "true") values[name] = "true";
      else if (raw === false || raw === "false") values[name] = "false";
      else fieldErrors[name] = "예 또는 아니오로 정해주세요.";
    } else if (field.type === "number") {
      const value = typeof raw === "number" ? raw : Number(String(raw ?? "").trim() || NaN);
      if (!Number.isFinite(value)) fieldErrors[name] = "숫자를 입력해주세요.";
      else if (field.min !== undefined && value < field.min) fieldErrors[name] = `${field.min} 이상이어야 합니다.`;
      else if (field.max !== undefined && value > field.max) fieldErrors[name] = `${field.max} 이하여야 합니다.`;
      else values[name] = String(value);
    } else if (field.type === "select") {
      if (field.options.some((option) => option.value === raw)) values[name] = String(raw);
      else fieldErrors[name] = "목록에 있는 값을 골라주세요.";
    } else {
      const value = String(raw ?? "");
      if (field.maxLength !== undefined && value.length > field.maxLength) fieldErrors[name] = `${field.maxLength}자 이하로 입력해주세요.`;
      else values[name] = value;
    }
  }
  return { values, fieldErrors };
}

// 같은 group을 여러 곳이 선언하면 나중 것(프로젝트 확장)을 쓴다.
export function mergeSettingsDefinitions(sources: SettingsDefinition[][]) {
  const merged = new Map<string, SettingsDefinition>();
  for (const source of sources) for (const definition of source) merged.set(definition.group, definition);
  return [...merged.values()];
}
