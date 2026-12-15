import "./globals.css";
import "@extensions/styles/style.css";
import ReactQueryProvider from "@/core/providers/ReactQueryProvider";
import { UserProvider } from "@/core/providers/UserProvider";
import Log from "@/core/utils/debug/Log";
export const dynamic = 'force-dynamic';
import { ToastContainer } from "@/core/components/toast/toast";
import { ConfirmDialogHost } from "@/core/components/confirm/ConfirmDialog";
import RealtimeNotificationListener from "@/core/components/toast/RealtimeNotificationListener";
import { getRouteSeoMetadata } from "@/core/utils/helper/matadata";
import SiteJsonLd from "@/core/components/seo/SiteJsonLd";
import InlineScript from "@/core/components/InlineScript";
import { pwaIconThemeScript } from "@/core/utils/pwa/iconTheme";
import { pwaInstallPromptScript } from "@/core/utils/pwa/installPrompt";
import UserPreferenceBootstrap from "@/core/providers/UserPreferenceBootstrap";
import PwaWebPushBootstrap from "@/core/providers/PwaWebPushBootstrap";
import { cookies } from "next/headers";
import { getNotificationSettingsRuntimeAction } from "@/modules/notification/actions/settings.action";

export async function generateMetadata() {
  return getRouteSeoMetadata();
}

const APP_THEME_COLORS = {
  light: "#ffffff",
  dark: "#141417",
} as const;

const themeInitScript = `
(function () {
  try {
    var storageKey = "userThemePreference";
    var cookieMatch = document.cookie.match(/(?:^|; )userThemePreference=([^;]*)/);
    var cookieTheme = cookieMatch ? decodeURIComponent(cookieMatch[1]) : "";
    var theme = cookieTheme || localStorage.getItem(storageKey) || "light";
    if (theme !== "light" && theme !== "dark") {
      theme = "light";
    }

    var shouldUseDark = theme === "dark";
    var root = document.documentElement;

    root.classList.toggle("dark", shouldUseDark);
    root.dataset.theme = theme;
    root.style.colorScheme = shouldUseDark ? "dark" : "light";
    localStorage.setItem(storageKey, theme);

    var themeColor = shouldUseDark ? "${APP_THEME_COLORS.dark}" : "${APP_THEME_COLORS.light}";
    var themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (!themeColorMeta) {
      themeColorMeta = document.createElement("meta");
      themeColorMeta.setAttribute("name", "theme-color");
      document.head.appendChild(themeColorMeta);
    }
    themeColorMeta.setAttribute("content", themeColor);

    var tileColorMeta = document.querySelector('meta[name="msapplication-TileColor"]');
    if (!tileColorMeta) {
      tileColorMeta = document.createElement("meta");
      tileColorMeta.setAttribute("name", "msapplication-TileColor");
      document.head.appendChild(tileColorMeta);
    }
    tileColorMeta.setAttribute("content", themeColor);
  } catch (error) {
    document.documentElement.dataset.theme = "light";
  }
})();
`;

// 운영체제 테마에 맞는 파비콘 링크를 head 끝에 하나 덧붙이고, 테마가 바뀌면 그 링크의 주소를 바꾼다.
// - 정적 아이콘 링크는 media 속성으로 테마를 나누지만, 그 속성이나 SVG 안의 prefers-color-scheme을 무시하는
//   브라우저(Safari)는 어두운 탭에서도 밝은 테마용을 고른다. 마지막에 선언한 링크를 직접 맞춰 이를 덮는다.
// - React가 그린 아이콘 링크의 href는 바꾸지 않는다. 바꾸면 React가 원래 링크를 다시 끼워 넣어 중복된다.
// - 브라우저가 아이콘을 고르기 전에 끝나도록 정적 아이콘 링크 바로 뒤에 인라인으로 둔다.
const faviconThemeScript = `
(function () {
  try {
    var query = window.matchMedia("(prefers-color-scheme: dark)");
    var link = document.createElement("link");
    link.setAttribute("rel", "icon");
    link.setAttribute("type", "image/svg+xml");
    var apply = function () {
      link.setAttribute("href", query.matches ? "/favicon-dark.svg" : "/favicon.svg");
    };
    apply();
    document.head.appendChild(link);
    if (query.addEventListener) query.addEventListener("change", apply);
    else if (query.addListener) query.addListener(apply);
  } catch (error) {}
})();
`;

const resolveThemePreference = (value?: string): "light" | "dark" => {
  if (value === "light" || value === "dark") return value;
  return "light";
};

export default async function RootLayout({ children }) {
  if (typeof globalThis.Log === "undefined") {
    globalThis.Log = Log;
  }

  const cookieStore = await cookies();
  const themePreference = resolveThemePreference(cookieStore.get("userThemePreference")?.value);
  const notificationSettings = await getNotificationSettingsRuntimeAction();

  return (
    <html
      suppressHydrationWarning
      data-theme={themePreference}
      className={`${themePreference === "dark" ? "dark " : ""}break-keep selection:bg-black selection:text-white dark:selection:bg-primary-400 dark:selection:text-white`}>
      <head>
        {/* 파비콘은 바탕이 투명하므로 탭 바의 밝기에 맞는 색을 고르게 한다.
            모든 아이콘 링크에 media를 달아 테마별로 나누고, faviconThemeScript가 현재 테마용 링크를 마지막에 덧붙인다. */}
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" media="(prefers-color-scheme: light)" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" media="(prefers-color-scheme: light)" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" media="(prefers-color-scheme: light)" />
        <link rel="icon" type="image/svg+xml" href="/favicon-dark.svg" media="(prefers-color-scheme: dark)" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-dark-32x32.png" media="(prefers-color-scheme: dark)" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-dark-16x16.png" media="(prefers-color-scheme: dark)" />
        <InlineScript html={faviconThemeScript} />
        <link rel="manifest" href="/manifest.webmanifest" />
        <InlineScript html={pwaIconThemeScript} />
        <InlineScript html={pwaInstallPromptScript} />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="gjworks" />
        <meta name="apple-mobile-web-app-status-bar-style" content={themePreference === "dark" ? "black-translucent" : "default"} />
        <meta name="theme-color" content={themePreference === "dark" ? APP_THEME_COLORS.dark : APP_THEME_COLORS.light} />
        <meta name="msapplication-TileColor" content={themePreference === "dark" ? APP_THEME_COLORS.dark : APP_THEME_COLORS.light} />
        <InlineScript html={themeInitScript} />
        <SiteJsonLd />
      </head>
      <body>
        <ReactQueryProvider>
          <UserProvider>
            <UserPreferenceBootstrap />
            <PwaWebPushBootstrap enabled={notificationSettings.pwaEnabled} />
            <RealtimeNotificationListener />

            {children}

            <ToastContainer position="top-right" />
            <ConfirmDialogHost />
            <div id="left"></div>
            <div id="right"></div>
            <div id="bottom"></div>
            <div id="modal"></div>
          </UserProvider>
        </ReactQueryProvider>
      </body>
    </html>
  );
}
