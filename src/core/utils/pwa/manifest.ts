import type { MetadataRoute } from "next";
import { getPublicSiteSettingsAction } from "@/modules/admin/actions/settings.action";
import { PWA_ICONS, type PwaIconTheme } from "./iconTheme";

// 웹 앱 매니페스트를 만든다. 아이콘만 테마에 따라 다르고 나머지는 같다(id가 같으므로 같은 앱으로 취급된다).
export async function buildWebManifest(theme: PwaIconTheme): Promise<MetadataRoute.Manifest> {
  const siteSettings = await getPublicSiteSettingsAction();
  const appName = siteSettings.data?.appName || "plextype";
  const projectTitle = siteSettings.data?.projectTitle || appName;
  const icons = PWA_ICONS[theme];

  return {
    name: projectTitle,
    short_name: appName,
    description: `${projectTitle} web application`,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    launch_handler: {
      client_mode: "navigate-existing",
    } as any,
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: icons.icon192, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: icons.icon192, sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: icons.icon512, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: icons.icon512, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
