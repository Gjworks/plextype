import { getExtensionSettingsAdminAction } from "@/modules/admin/actions/extension-settings.action";
import ExtensionSettingsPage from "@/modules/admin/tpl/extensionSettings";
import { getAdminMenuRegistry } from "@/core/registry/adminRegistry";

export default async function Page() {
  const result = await getExtensionSettingsAdminAction();
  if (!result.success || !result.data)
    return (
      <p role="alert" className="p-6">
        {result.message}
      </p>
    );
  const tabs = getAdminMenuRegistry().find((menu) => menu.id === "settings")?.items ?? [];
  return <ExtensionSettingsPage initial={result.data} tabs={tabs} />;
}
