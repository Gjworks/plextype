"use client";

// HTML을 해석하는 도중에 바로 실행되어야 하는 인라인 스크립트(테마·파비콘 맞춤처럼 첫 화면이 그려지기 전에 끝나야 하는 것)를 넣는다.
// - 서버가 보낸 HTML에서는 type이 text/javascript라 브라우저가 실행한다.
// - 브라우저에서 React가 다시 그릴 때는 type을 text/plain으로 둔다. DOM으로 끼워 넣은 script는 어차피 실행되지 않고,
//   React는 실행되지 않을 script를 그리면 개발 모드에서 경고하기 때문이다.
// - 두 값이 서로 다르므로 suppressHydrationWarning으로 서버 쪽 값을 그대로 두게 한다.
const InlineScript = ({ html }: { html: string }) => (
  <script
    type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
    suppressHydrationWarning
    dangerouslySetInnerHTML={{ __html: html }}
  />
);

export default InlineScript;
