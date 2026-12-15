// 세션 목록에서 기기를 알아볼 이름을 만든다. User-Agent에서 브라우저와 운영체제만 가려내며, 모르는 값은 로그인 경로로 대신한다.
// 순서가 뜻을 가진다: Edge·Opera·삼성 인터넷은 Chrome을, Chrome은 Safari를 함께 적으므로 좁은 것부터 본다.
const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, "Edge"], [/OPR\/|Opera/, "Opera"], [/SamsungBrowser\//, "삼성 인터넷"], [/Whale\//, "웨일"],
  [/Firefox\/|FxiOS\//, "Firefox"], [/Chrome\/|CriOS\//, "Chrome"], [/Safari\//, "Safari"],
];
// iPadOS는 Mac으로 적는 경우가 있어 구분하지 못한다. Android는 Linux를 함께 적으므로 먼저 본다.
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPod/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "Mac"], [/CrOS/, "ChromeOS"], [/Linux/, "Linux"],
];

const CLIENT_LABELS: Record<string, string> = { mobile: "모바일 앱", qr: "QR 로그인", passkey: "패스키", web: "웹" };

export const describeLoginPath = (client: string | null) => {
  if (!client) return "웹";
  if (client.startsWith("social:")) return "소셜 로그인";
  return CLIENT_LABELS[client] ?? client;
};

export const describeDevice = (client: string | null, userAgent: string | null) => {
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  if (client === "mobile") return system ? `모바일 앱 · ${system}` : "모바일 앱";
  return [browser, system].filter(Boolean).join(" · ") || describeLoginPath(client);
};
