"use client";

import { useState, useTransition } from "react";
import { Save, SlidersHorizontal } from "lucide-react";
import Button from "@components/button/Button";
import { AdminEmptyState, AdminPage, AdminPanel, adminInputClass } from "@/core/components/admin/AdminPageTemplate";
import { updateExtensionSettingsAdminAction, type ExtensionSettingsView } from "../actions/extension-settings.action";

const rowClass = "grid min-w-0 gap-3 px-4 py-4 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-center";
const labelClass = "text-sm text-gray-500 dark:text-dark-400";
const helpClass = "mt-1 text-xs leading-5 text-gray-400 dark:text-dark-500";
const errorClass = "mt-1 text-xs text-red-500";

const SettingsGroup = ({ settings }: { settings: ExtensionSettingsView }) => {
  const [values, setValues] = useState(settings.values);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const setValue = (name: string, value: string | boolean) => setValues((current) => ({ ...current, [name]: value }));

  const save = () => {
    setMessage("");
    setFieldErrors({});
    startTransition(async () => {
      const result = await updateExtensionSettingsAdminAction({ group: settings.group, values });
      setSuccess(result.success);
      setMessage(result.message);
      setFieldErrors(result.fieldErrors ?? {});
    });
  };

  return (
    <AdminPanel
      title={settings.label}
      description={settings.description}
      action={<Button type="button" className="shrink-0 whitespace-nowrap" icon={<Save size={14} />} isLoading={pending} onClick={save}>저장</Button>}
    >
      <fieldset disabled={pending} className="divide-y divide-gray-100 dark:divide-dark-800">
        {Object.entries(settings.fields).map(([name, field]) => {
          const id = `${settings.group}-${name}`;
          return (
            <div key={name} className={rowClass}>
              <label htmlFor={id} className={labelClass}>{field.label}</label>
              <div className="min-w-0">
                {field.type === "boolean" ? (
                  <input id={id} type="checkbox" checked={values[name] === true} onChange={(event) => setValue(name, event.target.checked)} />
                ) : field.type === "select" ? (
                  <select id={id} value={String(values[name])} onChange={(event) => setValue(name, event.target.value)} className={`${adminInputClass} max-w-lg`}>
                    {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                ) : (
                  <input
                    id={id}
                    type={field.type === "number" ? "number" : field.type === "secret" ? "password" : "text"}
                    placeholder={field.type === "secret" && settings.secretsSet[name] ? "저장된 값이 있습니다. 바꾸려면 새 값을 입력하세요." : undefined}
                    value={String(values[name] ?? "")}
                    onChange={(event) => setValue(name, event.target.value)}
                    min={field.type === "number" ? field.min : undefined}
                    max={field.type === "number" ? field.max : undefined}
                    maxLength={field.type === "string" || field.type === "secret" ? field.maxLength : undefined}
                    className={`${adminInputClass} max-w-lg`}
                    autoComplete={field.type === "secret" ? "new-password" : "off"}
                  />
                )}
                {field.description && <p className={helpClass}>{field.description}</p>}
                {fieldErrors[name] && <p role="alert" className={errorClass}>{fieldErrors[name]}</p>}
              </div>
            </div>
          );
        })}
      </fieldset>
      {message && (
        <p role={success ? "status" : "alert"} className={`border-t border-gray-100 px-4 py-3 text-sm dark:border-dark-800 ${success ? "text-green-700 dark:text-green-400" : "text-red-500"}`}>
          {message}
        </p>
      )}
    </AdminPanel>
  );
};

export default function ExtensionSettingsPage({ initial, tabs }: { initial: ExtensionSettingsView[]; tabs: Array<{ label: string; href: string }> }) {
  return (
    <AdminPage eyebrow="Settings" title="확장 설정" tabs={tabs} activeHref="/admin/settings/extensions" icon={<SlidersHorizontal size={13} />}>
      {initial.length > 0 ? (
        <div className="space-y-6">
          {initial.map((settings) => <SettingsGroup key={settings.group} settings={settings} />)}
        </div>
      ) : (
        <AdminEmptyState title="선언된 확장 설정이 없습니다." description="설정을 선언한 기능을 설치하면 여기에 나타납니다." />
      )}
    </AdminPage>
  );
}
