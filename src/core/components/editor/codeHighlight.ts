// Tiptap 문서를 HTML로 바꾼 결과에서 코드 블록(<pre><code>)을 찾아 Shiki로 강조한다. 서버에서 부른다.
// 결과의 <pre>에는 plextype-shiki-block 클래스가 붙는다. 모양은 PostContentStyles(modules/posts/tpl/default/contentStyles.tsx)가 정한다.
import { codeToHtml } from "shiki";
import { CODE_THEME } from "./codeTheme";

// 다크 모드의 코드 글자색. 다른 테마로 바꾸면 키·문자열의 색 계열이 통째로 달라지므로,
// 라이트 테마의 색상(hue)은 그대로 두고 어두운 배경에서 읽히도록 밝기만 올린다.
const toDarkCodeColor = (hex: string) => {
  const value = hex.replace('#', '').slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  let hue = 0;
  if (delta) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
  }
  const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  // 본문색처럼 아주 어두운 색은 색조를 거의 빼서 밝은 회색으로, 나머지는 채도를 조금 낮춰 파스텔 톤으로 만든다.
  const nextSaturation = lightness < 0.2 ? saturation * 0.18 : Math.min(saturation, 0.85) * 0.82;
  const nextLightness = lightness < 0.2 ? 0.86 : 0.68 + lightness * 0.16;
  return `hsl(${Math.round(((hue * 60) + 360) % 360)} ${Math.round(nextSaturation * 100)}% ${Math.round(nextLightness * 100)}%)`;
};

const withDarkCodeColors = (html: string) =>
  html.replace(/--shiki-dark:(#[0-9a-fA-F]{6,8})/g, (_match, hex: string) => `--shiki-dark:${toDarkCodeColor(hex)}`);

const decodeHtmlEntities = (value: string) =>
  value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

export const highlightCodeBlocks = async (html: string) => {
  const codeBlockRegex = /<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/g;
  const matches = [...html.matchAll(codeBlockRegex)];

  if (matches.length === 0) return html;

  let highlightedHtml = html;

  for (const match of matches) {
    const codeAttrs = match[1] || "";
    const language = codeAttrs.match(/language-([A-Za-z0-9_-]+)/)?.[1] || 'typescript';
    const code = decodeHtmlEntities(match[2]);
    let shikiHtml: string;

    try {
      shikiHtml = await codeToHtml(code, {
        lang: language,
        themes: { light: CODE_THEME, dark: CODE_THEME },
      });
    } catch {
      shikiHtml = await codeToHtml(code, {
        lang: 'text',
        themes: { light: CODE_THEME, dark: CODE_THEME },
      });
    }

    const styledHtml = withDarkCodeColors(shikiHtml).replace('<pre class="', '<pre class="plextype-shiki-block ');

    highlightedHtml = highlightedHtml.replace(match[0], styledHtml);
  }

  return highlightedHtml;
};
