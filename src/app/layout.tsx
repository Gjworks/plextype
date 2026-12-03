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
            ico에 sizes="any"를 주면 Chrome이 SVG보다 ico를 고르므로 실제 크기를 적는다. */}
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" media="(prefers-color-scheme: light)" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" media="(prefers-color-scheme: light)" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-dark-32x32.png" media="(prefers-color-scheme: dark)" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-dark-16x16.png" media="(prefers-color-scheme: dark)" />
        <link rel="shortcut icon" href="/favicon.ico" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="gjworks" />
        <meta name="apple-mobile-web-app-status-bar-style" content={themePreference === "dark" ? "black-translucent" : "default"} />
        <meta name="theme-color" content={themePreference === "dark" ? APP_THEME_COLORS.dark : APP_THEME_COLORS.light} />
        <meta name="msapplication-TileColor" content={themePreference === "dark" ? APP_THEME_COLORS.dark : APP_THEME_COLORS.light} />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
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
