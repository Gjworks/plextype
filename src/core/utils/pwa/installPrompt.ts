// 브라우저의 PWA 설치 프롬프트(beforeinstallprompt)를 페이지 로드 직후부터 붙잡아 둔다.
// 이 이벤트는 페이지당 한 번, 대개 React가 그려지기 전에 발생한다. 설치 버튼은 로그인 확인이 끝난 뒤에야
// 마운트되므로 버튼 안에서 리스너를 달면 이벤트를 놓친다. 그래서 head의 인라인 스크립트가 먼저 받아
// window에 보관하고, 버튼은 보관된 값을 읽는다.

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const PROMPT_KEY = "__pwaInstallPrompt";

// 보관된 프롬프트가 생기거나 사라질 때 window에서 발생하는 이벤트 이름.
export const PWA_INSTALL_PROMPT_CHANGE_EVENT = "pwa-install-prompt-change";

// head에 인라인으로 넣는 스크립트. 문자열로 실행되므로 위 상수를 값으로 끼워 넣는다.
export const pwaInstallPromptScript = `
(function () {
  var notify = function () {
    window.dispatchEvent(new Event("${PWA_INSTALL_PROMPT_CHANGE_EVENT}"));
  };
  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    window["${PROMPT_KEY}"] = event;
    notify();
  });
  window.addEventListener("appinstalled", function () {
    window["${PROMPT_KEY}"] = null;
    notify();
  });
})();
`;

export const getPwaInstallPrompt = (): BeforeInstallPromptEvent | null => {
  if (typeof window === "undefined") return null;
  return ((window as any)[PROMPT_KEY] as BeforeInstallPromptEvent | null | undefined) ?? null;
};

// 프롬프트는 한 번만 띄울 수 있으므로 사용한 뒤에는 비운다.
export const clearPwaInstallPrompt = () => {
  if (typeof window === "undefined") return;
  (window as any)[PROMPT_KEY] = null;
  window.dispatchEvent(new Event(PWA_INSTALL_PROMPT_CHANGE_EVENT));
};
