// 에디터의 코드 블록: 입력하는 동안 Shiki로 강조한다. 본문 에디터와 댓글 입력창이 함께 쓴다.
import CodeBlockShiki from "tiptap-extension-code-block-shiki";
import { CODE_THEME } from "../codeTheme";

export const shikiCodeBlock = CodeBlockShiki.configure({
  defaultTheme: CODE_THEME,
  languages: [
    "javascript", "typescript", "jsx", "tsx",
    "php",
    "sql",
    "css", "scss",
    "bash", "shell",
    "dart",
    "html", "json", "yaml",
  ],
  defaultLanguage: "typescript",
  HTMLAttributes: { class: "plextype-shiki-block" },
} as any);

// 에디터 안 코드 블록의 모양. <style>에 넣어 쓴다.
// 에디터의 코드 블록은 밝은 테마 하나로만 강조한다. 다크 모드에서도 밝은 배경을 유지하므로 글자색을 어둡게 고정한다.
export const CODE_BLOCK_CSS = `
  .plextype-shiki-block {
    display: block !important;
    background-color: #eef2f7 !important;
    color: #1f2937 !important;
    border-radius: 16px;
    margin: 2.5rem 0;
    padding: 1.5rem 2rem !important;
    font-family: 'JetBrains Mono', 'Fira Code', monospace !important;
    font-size: 14px !important;
    line-height: 1.8 !important;
    letter-spacing: -0.01em;
    overflow-x: auto !important;
    scrollbar-width: none;
    white-space: pre !important;
  }
  .plextype-shiki-block code {
    background: none !important;
    padding: 0 !important;
    color: inherit !important;
    font-family: inherit !important;
    font-size: inherit !important;
    line-height: inherit !important;
    white-space: inherit !important;
  }
  .plextype-shiki-block::-webkit-scrollbar {
    display: none;
  }
`;
