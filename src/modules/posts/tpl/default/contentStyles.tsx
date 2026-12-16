export default function PostContentStyles() {
  return (
        <style dangerouslySetInnerHTML={{ __html: `
      .plextype-shiki-block {
        display: block !important;
        /* 본문 배경(#f9fafb 계열)과 같은 색이면 블록 경계가 보이지 않아, 푸른 기가 도는 한 단계 진한 배경을 쓴다. */
        background-color: #eef2f7 !important;
        border-radius: 16px;
        margin: 2.5rem 0;
        padding: 1.5rem 2rem !important; 
        font-family: 'JetBrains Mono', monospace !important;
        font-size: 14px !important;
        line-height: 1.8 !important;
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

      .dark .postContent .plextype-shiki-block {
        /* 다크 화면의 바탕과 같은 푸른 기를 띤 짙은 색. 댓글 입력창(CommentInput)의 다크 모드 코드 블록과 같다. */
        background-color: #121318 !important;
        color: var(--shiki-dark, #e4e4e7) !important;
      }

      .dark .postContent .plextype-shiki-block span {
        color: var(--shiki-dark, inherit) !important;
      }

      .postContent :not(pre) > code:not(.plextype-shiki-block code) {
        background-color: #e8f0ef !important;
        color: #41786f !important;
        border-radius: 6px;
        padding: 0.15em 0.4em;
      }

      .dark .postContent :not(pre) > code:not(.plextype-shiki-block code) {
        background-color: #183b39 !important;
        color: #7ee0d1 !important;
      }

      .postContent :not(pre) > code::before,
      .postContent :not(pre) > code::after {
        content: none;
      }
    `}} />
  );
}
