// 설치되는 앱 아이콘을 설치하는 순간의 운영체제 테마에 맞춘다.
// 브라우저와 운영체제는 설치된 웹 앱의 아이콘을 테마에 따라 바꿔 주지 않으므로(매니페스트에 테마별 아이콘 선언이 없다),
// 설치 전에 읽히는 매니페스트와 apple-touch-icon을 테마별로 골라 주는 것이 할 수 있는 전부다.
// 설치한 뒤 테마를 바꿔도 아이콘은 그대로이며, 다시 설치해야 바뀐다.

export type PwaIconTheme = "light" | "dark";

// 어두운 테마용은 검은 판에 흰 심볼, 밝은 테마용은 흰 판에 어두운 심볼이다.
export const PWA_ICONS: Record<PwaIconTheme, { icon192: string; icon512: string; appleTouch: string }> = {
  dark: { icon192: "/icon-192.png", icon512: "/icon-512.png", appleTouch: "/apple-touch-icon.png" },
  light: { icon192: "/icon-light-192.png", icon512: "/icon-light-512.png", appleTouch: "/apple-touch-icon-light.png" },
};

// 테마를 알 수 없을 때(스크립트 미실행, 검색 로봇)는 기본 매니페스트인 어두운 테마용을 쓴다.
export const PWA_MANIFEST_PATHS: Record<PwaIconTheme, string> = {
  dark: "/manifest.webmanifest",
  light: "/manifest-light.webmanifest",
};

// head에 인라인으로 넣는 스크립트.
// - 매니페스트: 브라우저는 문서에서 첫 번째 manifest 링크를 쓴다. React가 그린 링크의 href를 바꾸면 React가 원래 링크를
//   다시 끼워 넣으므로, 밝은 테마일 때만 밝은 테마용 링크를 head 맨 앞에 끼워 넣어 기본 링크보다 앞서게 한다.
// - apple-touch-icon: 같은 크기의 링크가 둘이면 어느 쪽이 쓰일지 정해져 있지 않으므로 정적 링크를 두지 않고 여기서 하나만 만든다.
export const pwaIconThemeScript = `
(function () {
  try {
    var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var head = document.head;
    if (!dark) {
      var manifest = document.createElement("link");
      manifest.setAttribute("rel", "manifest");
      manifest.setAttribute("href", "${PWA_MANIFEST_PATHS.light}");
      head.insertBefore(manifest, head.firstChild);
    }
    var touch = document.createElement("link");
    touch.setAttribute("rel", "apple-touch-icon");
    touch.setAttribute("href", dark ? "${PWA_ICONS.dark.appleTouch}" : "${PWA_ICONS.light.appleTouch}");
    head.appendChild(touch);
  } catch (error) {}
})();
`;
