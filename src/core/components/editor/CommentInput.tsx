"use client";

// 한 줄로 시작해 내용만큼 커지는 댓글 입력창.
//
// 입력창은 화면과 입력 경험만 맡는다. 어디에 어떻게 저장할지는 onSubmit을 넘기는 쪽이 정한다.
//   <CommentInput onSubmit={(value) => saveAction({ content: JSON.stringify(value.json) })} />
//
// - 서식 툴바가 없다. 글자를 선택하면 선택 영역 근처에 서식 버블이 뜬다. 목록은 "- "나 "1. " 입력으로 만든다.
// - 첨부는 POST /api/attachments(uploadAttachment.ts)로 올라가 회원의 보관함에 쌓인다. 버튼, 붙여넣기, 끌어다 놓기가 같은 길을 탄다.
//   첨부 버튼을 누르면 뜨는 창에서 새로 올리거나 보관함의 파일을 다시 넣는다.
// - 내용은 Tiptap 문서다. StarterKit과 Image 노드만 쓰므로 이 둘을 아는 렌더러면 그대로 그릴 수 있다.
// - 일반 텍스트로 저장하는 곳은 formatting={false}로 쓰고 value.text를 저장한다. text에서 문단은 줄바꿈 하나로 나뉜다.
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import { Image } from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extension-placeholder";
import {
  ArrowUp, Bold, Camera, Check, Code, ImageUp, Lock, Italic, Link as LinkIcon, Loader2, Paperclip,
  Quote, RemoveFormatting, Smile, SquareCode, Strikethrough, X,
} from "lucide-react";
import MyFiles from "@/modules/attachment/tpl/default/myFiles";
import { CODE_BLOCK_CSS, shikiCodeBlock } from "./tiptap/codeBlock";
import { IMAGE_ACCEPT, isUploadable, uploadAttachment, type UploadedAttachment } from "./uploadAttachment";

export interface CommentInputValue {
  json: JSONContent;
  html: string;
  text: string;
}

export interface CommentInputHandle {
  focus: () => void;
  clear: () => void;
  // 이미 올라가 있는 파일(예: 보관함에서 고른 파일)을 본문에 넣는다.
  insertAttachment: (file: Pick<UploadedAttachment, "path" | "mimeType"> & { name: string }) => void;
  editor: Editor | null;
}

export interface CommentInputProps {
  // 저장한다. false를 돌려주거나 예외를 던지면 입력한 내용을 그대로 두고, 그 밖에는 입력창을 비운다.
  onSubmit: (value: CommentInputValue) => Promise<boolean | void> | boolean | void;
  onChange?: (value: CommentInputValue) => void;
  placeholder?: string;
  // 수정할 때의 처음 내용. Tiptap 문서 JSON 문자열 또는 HTML.
  initialContent?: string;
  // off: 첨부 없음, image: 이미지만, file: 첨부 API가 받는 모든 형식.
  attach?: "off" | "image" | "file";
  // 첨부 창의 "나의 보관함" 탭: 전에 올린 파일을 골라 넣는다.
  library?: boolean;
  // 이모지 버튼. 터치 기기는 키보드에 이모지가 있어 넓은 화면에서만 보인다.
  emoji?: boolean;
  // 이모지 창의 "이모티콘" 탭에 그릴 내용. 넘기지 않으면 탭에 준비 중이라는 안내만 보인다.
  // insert는 고른 이모티콘을 이미지로 본문에 넣고 창을 닫는다. 넘기면 좁은 화면에서도 이모지 버튼이 보인다.
  stickers?: (insert: (sticker: { src: string; alt?: string }) => void) => React.ReactNode;
  // false이면 서식 없는 글만 쓴다: 서식 버블, 마크다운 입력, 링크·굵게 같은 표시가 모두 꺼진다. text를 저장하는 곳에서 쓴다.
  formatting?: boolean;
  // true이면 Enter가 전송, Shift+Enter가 줄바꿈이다. false이면 Enter는 줄바꿈이다. Cmd/Ctrl+Enter는 언제나 전송한다.
  submitOnEnter?: boolean;
  // 오른쪽 아이콘 줄의 맨 앞에 끼우는 버튼.
  actions?: React.ReactNode;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

const EMOJIS = [
  "😀", "😂", "🥹", "😊", "😍", "🤔", "😅", "😭",
  "😎", "🥳", "😴", "😡", "👍", "👎", "👏", "🙏",
  "💪", "👀", "🙌", "🤝", "❤️", "🔥", "✨", "🎉",
  "✅", "❌", "⚠️", "💡", "🚀", "🐛", "📌", "💯",
];

const parseContent = (content?: string): JSONContent | string => {
  if (!content) return "";
  try {
    const json = JSON.parse(content);
    return json?.type === "doc" ? json : content;
  } catch {
    return content;
  }
};

const readValue = (editor: Editor): CommentInputValue => ({
  json: editor.getJSON(),
  html: editor.getHTML(),
  text: editor.getText({ blockSeparator: "\n" }),
});

// 공백만 있는 글은 빈 것으로 본다. 글자 없이 이미지만 있는 글은 내용이 있는 것이다.
const hasContent = (editor: Editor) => {
  if (editor.isEmpty) return false;
  if (editor.getText().trim()) return true;
  let found = false;
  editor.state.doc.descendants((node) => {
    if (node.type.name === "image") found = true;
    return !found;
  });
  return found;
};

// 서식 없는 입력창에서 끄는 StarterKit 기능. 문단, 줄바꿈, 실행 취소만 남는다.
const PLAIN_TEXT = {
  blockquote: false, bold: false, bulletList: false, code: false, codeBlock: false, heading: false, horizontalRule: false,
  italic: false, link: false, listItem: false, listKeymap: false, orderedList: false, strike: false, underline: false,
} as const;

const ICON_BUTTON =
  "inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-800 disabled:cursor-not-allowed disabled:opacity-40 dark:text-dark-300 dark:hover:bg-dark-700 dark:hover:text-dark-100";

const CommentInput = forwardRef<CommentInputHandle, CommentInputProps>((props, ref) => {
  const {
    onSubmit, onChange, placeholder = "댓글을 남겨보세요", initialContent,
    attach = "image", library = true, emoji = true, stickers, formatting = true, submitOnEnter = false,
    actions, disabled = false, autoFocus = false, className = "",
  } = props;

  const [filled, setFilled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiTab, setEmojiTab] = useState<"emoji" | "sticker">("emoji");
  // 첨부 창에서 열려 있는 탭. null이면 창이 닫혀 있다.
  const [attachTab, setAttachTab] = useState<"upload" | "library" | null>(null);
  const [dragging, setDragging] = useState(false);
  const attachRef = useRef<HTMLDivElement | null>(null);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [touch, setTouch] = useState(false);
  // 서식 버블의 꼬리. below는 버블이 선택 영역 아래에 떴다는 뜻이고, x는 버블 왼쪽 끝에서 꼬리까지의 거리(px)다.
  const [tail, setTail] = useState({ below: false, x: 0 });
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const emojiRef = useRef<HTMLDivElement | null>(null);
  // 에디터의 키·붙여넣기 처리기는 처음 한 번만 등록되므로 최신 함수를 ref로 건넨다.
  const submitRef = useRef<() => void>(() => {});
  const uploadRef = useRef<(files: File[]) => void>(() => {});
  const submitOnEnterRef = useRef(submitOnEnter);
  submitOnEnterRef.current = submitOnEnter;

  const editor = useEditor({
    editable: !disabled,
    immediatelyRender: false,
    extensions: [
      StarterKit.configure(formatting ? {
        // 코드 블록은 입력하는 동안 강조하는 shikiCodeBlock이 맡는다.
        codeBlock: false,
        blockquote: { HTMLAttributes: { class: "border-l-4 border-gray-300 pl-4 italic text-gray-600 dark:border-dark-600 dark:text-dark-300" } },
        code: { HTMLAttributes: { class: "bg-teal-100 text-teal-600 px-1.5 py-0.5 rounded-md font-mono text-[0.9em] font-medium dark:bg-teal-400/15 dark:text-teal-300" } },
        link: { openOnClick: false, HTMLAttributes: { class: "text-blue-600 underline cursor-pointer dark:text-blue-400" } },
      } : PLAIN_TEXT),
      ...(formatting ? [shikiCodeBlock] : []),
      Image,
      Placeholder.configure({ placeholder }),
    ],
    content: parseContent(initialContent),
    onUpdate: ({ editor: current }) => {
      setFilled(hasContent(current));
      onChange?.(readValue(current));
    },
    onCreate: ({ editor: current }) => setFilled(hasContent(current)),
    editorProps: {
      attributes: {
        // 글자는 14px이고 터치 기기에서만 16px이다. iOS는 16px보다 작은 입력란에 포커스가 가면 화면을 확대한다.
        class:
          "prose prose-sm prose-zinc max-w-none break-words !text-[14px] !leading-6 tracking-normal text-gray-900 focus:outline-none " +
          "[@media(pointer:coarse)]:!text-[16px] dark:prose-invert dark:text-dark-100 " +
          "prose-p:my-0 prose-pre:p-0 prose-pre:bg-transparent prose-blockquote:my-2 prose-blockquote:font-normal prose-blockquote:before:content-none prose-blockquote:after:content-none prose-img:my-2 prose-img:max-h-48 prose-img:rounded-xl prose-code:before:content-none prose-code:after:content-none",
      },
      handleKeyDown: (_view, event) => {
        // 한글 조합 중의 Enter는 글자를 확정하는 입력이다.
        if (event.key !== "Enter" || event.isComposing) return false;
        if (event.metaKey || event.ctrlKey || (submitOnEnterRef.current && !event.shiftKey)) {
          event.preventDefault();
          submitRef.current();
          return true;
        }
        return false;
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files || []);
        if (!files.length) return false;
        event.preventDefault();
        uploadRef.current(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files || []);
        if (!files.length) return false;
        event.preventDefault();
        uploadRef.current(files);
        return true;
      },
    },
  });

  useEffect(() => { editor?.setEditable(!disabled); }, [editor, disabled]);
  useEffect(() => { if (autoFocus) editor?.commands.focus("end"); }, [editor, autoFocus]);

  // 터치 기기는 선택 영역 위에 운영체제의 복사·붙여넣기 메뉴가 뜨므로 서식 버블을 아래에 띄운다.
  useEffect(() => { setTouch(window.matchMedia("(pointer: coarse)").matches); }, []);

  useEffect(() => {
    if (!emojiOpen) return;
    const close = (event: MouseEvent) => {
      if (!emojiRef.current?.contains(event.target as Node)) setEmojiOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [emojiOpen]);

  useEffect(() => {
    if (!attachTab) return;
    const close = (event: MouseEvent) => {
      if (!attachRef.current?.contains(event.target as Node)) setAttachTab(null);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [attachTab]);

  const insertAttachment = useCallback<CommentInputHandle["insertAttachment"]>((file) => {
    if (!editor) return;
    if (file.mimeType.startsWith("image/")) {
      editor.chain().focus().insertContent([
        { type: "image", attrs: { src: file.path, alt: file.name } },
        { type: "paragraph" },
      ]).run();
      return;
    }
    editor.chain().focus().insertContent([
      { type: "text", text: file.name, marks: [{ type: "link", attrs: { href: file.path, target: "_blank" } }] },
      { type: "text", text: " " },
    ]).run();
  }, [editor]);

  uploadRef.current = async (files) => {
    if (attach === "off" || disabled) return;
    setError("");
    for (const file of files) {
      if (!isUploadable(file, attach === "image")) {
        setError(`올릴 수 없는 형식입니다: ${file.name}`);
        continue;
      }
      setUploading((count) => count + 1);
      try {
        const uploaded = await uploadAttachment(file);
        insertAttachment({ ...uploaded, name: uploaded.originalName || file.name });
      } catch {
        setError(`파일을 올리지 못했습니다: ${file.name}`);
      } finally {
        setUploading((count) => count - 1);
      }
    }
  };

  submitRef.current = async () => {
    if (!editor || submitting || uploading > 0 || !hasContent(editor)) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await onSubmit(readValue(editor));
      if (result !== false) editor.commands.clearContent(true);
    } catch {
      setError("저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
    } finally {
      setSubmitting(false);
    }
  };

  useImperativeHandle(ref, () => ({
    focus: () => { editor?.commands.focus("end"); },
    clear: () => { editor?.commands.clearContent(true); },
    insertAttachment,
    editor,
  }), [editor, insertAttachment]);

  // 버블은 자리가 모자라면 반대쪽으로 뒤집히고 화면 끝에서는 옆으로 밀리므로, 자리를 잡은 뒤의 실제 위치로 꼬리를 맞춘다.
  const placeTail = () => requestAnimationFrame(() => {
    const box = bubbleRef.current;
    if (!box || !editor) return;
    const { from, to } = editor.state.selection;
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    const rect = box.getBoundingClientRect();
    // 여러 줄을 선택하면 선택 영역의 가운데는 입력창의 가운데로 본다.
    const center = start.top === end.top ? (start.left + end.right) / 2 : (() => {
      const area = editor.view.dom.getBoundingClientRect();
      return area.left + area.width / 2;
    })();
    const next = { below: rect.top > start.top, x: Math.round(Math.min(Math.max(center - rect.left, 18), rect.width - 18)) };
    setTail((current) => (current.below === next.below && current.x === next.x ? current : next));
  });

  const applyLink = () => {
    if (!editor || linkUrl === null) return;
    const url = linkUrl.trim();
    if (!url) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href: /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}` }).run();
    setLinkUrl(null);
  };

  const busy = submitting || uploading > 0;

  return (
    <div className={className}>
      {/* 코드 블록은 본문 에디터와 같은 색으로 강조하되, 댓글에 맞게 여백과 글자를 줄인다. */}
      {formatting && (
        <style dangerouslySetInnerHTML={{ __html: `${CODE_BLOCK_CSS}
  .plextype-comment-input .plextype-shiki-block {
    margin: 0.5rem 0;
    padding: 0.75rem 1rem !important;
    border-radius: 12px;
    font-size: 13px !important;
    line-height: 1.7 !important;
  }
  /* 다크 모드: 강조 색은 글자마다 인라인 스타일로 들어와 CSS로 하나씩 바꿀 수 없다. 블록 전체의 밝기를 뒤집고 색상을 반 바퀴 돌려
     색 계열은 그대로 둔 채 어두운 바탕과 밝은 글자로 만든다. 바탕색은 뒤집힌 결과가 입력란(dark-900)보다 한 단계 어둡고 푸른 기를 띤 #121318이 되는 값이다. 입력란과 같은 밝기이면 블록의 경계가 보이지 않는다.
     읽기 화면의 다크 모드 코드 블록(PostContentStyles)도 같은 색을 쓴다. */
  .dark .plextype-comment-input .plextype-shiki-block {
    background-color: #e7e8ed !important;
    filter: invert(1) hue-rotate(180deg);
  }` }} />
      )}
      <div
        className={
          "plextype-comment-input " +
          // 회색 바탕의 화면에서도 입력란이 드러나도록 흰 바탕에 테두리를 둔다.
          "relative flex items-end gap-1 rounded-3xl border border-gray-200 bg-white py-0.5 pl-4 pr-1 transition-colors " +
          "hover:border-gray-300 focus-within:border-gray-400 dark:border-dark-700 dark:bg-dark-900 dark:hover:border-dark-600 dark:focus-within:border-dark-500 " +
          // 빈 입력창의 안내 문구. Placeholder 확장이 첫 문단에 넣는 data-placeholder를 그린다.
          "[&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0 " +
          "[&_.is-editor-empty:first-child]:before:text-gray-400 [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)] dark:[&_.is-editor-empty:first-child]:before:text-dark-500"
        }
      >
        <div
          className="max-h-60 min-w-0 flex-1 cursor-text overflow-y-auto py-2"
          onClick={() => { if (editor && !editor.isFocused) editor.commands.focus("end"); }}
        >
          <EditorContent editor={editor} />
        </div>

        <div className="flex shrink-0 items-center">
          {actions}

          {emoji && (
            <div ref={emojiRef} className={stickers ? "relative" : "relative hidden sm:block"}>
              <button
                type="button"
                aria-label="이모지"
                aria-expanded={emojiOpen}
                disabled={disabled}
                className={`${ICON_BUTTON} ${emojiOpen ? "bg-gray-200 text-gray-800 dark:bg-dark-700 dark:text-dark-100" : ""}`}
                onClick={() => setEmojiOpen((open) => !open)}
              >
                <Smile className="size-5" />
              </button>
              {/* 이모지 창: 첨부 창과 같은 말풍선에 탭 두 개. 이모지는 글자로, 이모티콘은 이미지로 들어간다. */}
              {emojiOpen && (
                <div className="absolute -right-1 bottom-full z-30 mb-3 w-[min(20rem,calc(100vw-5rem))] rounded-3xl border border-gray-200 bg-white p-4 dark:border-dark-700 dark:bg-dark-900">
                  <span aria-hidden className="pointer-events-none absolute -bottom-[6px] right-[17px] h-2.5 w-2.5 rotate-45 border-b border-r border-gray-200 bg-white dark:border-dark-700 dark:bg-dark-900" />

                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {([["emoji", "이모지"], ["sticker", "이모티콘"]] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setEmojiTab(key)}
                          className={`h-8 cursor-pointer rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                            emojiTab === key
                              ? "bg-primary-600 text-white dark:bg-primary-500"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-dark-800 dark:text-dark-300 dark:hover:bg-dark-700"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      aria-label="이모지 창 닫기"
                      onClick={() => setEmojiOpen(false)}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:text-dark-400 dark:hover:bg-dark-800 dark:hover:text-dark-100"
                    >
                      <X className="size-4" />
                    </button>
                  </div>

                  {emojiTab === "emoji" ? (
                    <div className="grid grid-cols-8 gap-0.5">
                      {EMOJIS.map((item) => (
                        <button
                          key={item}
                          type="button"
                          className="flex aspect-square cursor-pointer items-center justify-center rounded-lg text-lg hover:bg-gray-100 dark:hover:bg-dark-800"
                          onClick={() => { editor?.chain().focus().insertContent(item).run(); }}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  ) : stickers ? (
                    <div className="max-h-72 overflow-y-auto">
                      {stickers((sticker) => {
                        insertAttachment({ path: sticker.src, mimeType: "image/*", name: sticker.alt || "이모티콘" });
                        setEmojiOpen(false);
                      })}
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-gray-50 px-4 py-8 text-center dark:bg-dark-950">
                      <p className="text-[13px] font-semibold text-gray-700 dark:text-dark-200">이모티콘은 준비 중입니다</p>
                      <p className="mt-1 text-xs text-gray-400 dark:text-dark-400">곧 댓글에 이모티콘을 붙일 수 있습니다.</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {attach !== "off" && (
            <div ref={attachRef} className="relative">
              <button
                type="button"
                aria-label={attach === "image" ? "이미지 첨부" : "파일 첨부"}
                aria-expanded={attachTab !== null}
                disabled={disabled}
                className={`${ICON_BUTTON} ${attachTab ? "bg-gray-200 text-gray-800 dark:bg-dark-700 dark:text-dark-100" : ""}`}
                onClick={() => setAttachTab((tab) => (tab ? null : "upload"))}
              >
                {uploading > 0
                  ? <Loader2 className="size-5 animate-spin" />
                  : attach === "image" ? <Camera className="size-5" /> : <Paperclip className="size-5" />}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={attach === "image" ? IMAGE_ACCEPT : undefined}
                className="hidden"
                onChange={(event) => {
                  uploadRef.current(Array.from(event.target.files || []));
                  event.target.value = "";
                  setAttachTab(null);
                }}
              />

              {/* 첨부 창: 서식 버블처럼 테두리와 꼬리만 있는 말풍선. 좁은 화면에서 왼쪽으로 넘치지 않게 폭을 화면에 맞춘다. */}
              {attachTab && (
                <div className="absolute -right-1 bottom-full z-30 mb-3 w-[min(22rem,calc(100vw-5rem))] rounded-3xl border border-gray-200 bg-white p-4 dark:border-dark-700 dark:bg-dark-900">
                  <span aria-hidden className="pointer-events-none absolute -bottom-[6px] right-[17px] h-2.5 w-2.5 rotate-45 border-b border-r border-gray-200 bg-white dark:border-dark-700 dark:bg-dark-900" />

                  <div className="mb-3 flex items-center justify-between gap-2">
                    {/* 탭은 글자 폭만큼만 차지하는 작은 알약이다. 선택된 탭만 사이트 강조색으로 채운다. */}
                    <div className="flex items-center gap-1.5">
                      {(library ? [["upload", "올리기"], ["library", "나의 보관함"]] as const : [["upload", attach === "image" ? "사진 올리기" : "파일 올리기"]] as const).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setAttachTab(key)}
                          className={`h-8 cursor-pointer rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                            attachTab === key
                              ? "bg-primary-600 text-white dark:bg-primary-500"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-dark-800 dark:text-dark-300 dark:hover:bg-dark-700"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      aria-label="첨부 창 닫기"
                      onClick={() => setAttachTab(null)}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:text-dark-400 dark:hover:bg-dark-800 dark:hover:text-dark-100"
                    >
                      <X className="size-4" />
                    </button>
                  </div>

                  {attachTab === "upload" ? (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                      onDragLeave={() => setDragging(false)}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDragging(false);
                        uploadRef.current(Array.from(event.dataTransfer.files || []));
                        setAttachTab(null);
                      }}
                      className={`group/drop flex w-full cursor-pointer items-center gap-3 rounded-2xl p-3 text-left transition-colors ${
                        dragging
                          ? "bg-primary-50 ring-2 ring-primary-400 dark:bg-primary-500/10"
                          : "bg-gray-50 hover:bg-gray-100 dark:bg-dark-950 dark:hover:bg-dark-800"
                      }`}
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-primary-600 ring-1 ring-gray-200 dark:bg-dark-900 dark:text-primary-400 dark:ring-dark-700">
                        <ImageUp className="size-5" strokeWidth={1.75} />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-gray-900 dark:text-dark-100">
                          {attach === "image" ? "사진 선택" : "파일 선택"}
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-gray-500 dark:text-dark-400">
                          여기나 입력창에 끌어다 놓거나, 복사해서 붙여 넣어도 올라갑니다.
                        </span>
                      </span>
                    </button>
                  ) : (
                    // 탭을 열 때 그려서 보관함 목록을 그때 불러온다.
                    <div className="max-h-72 overflow-y-auto">
                      <MyFiles
                        compact
                        imagesOnly={attach === "image"}
                        onFileSelect={(file) => {
                          insertAttachment({ path: file.path, mimeType: file.mimeType, name: file.name || (file as { originalName?: string }).originalName || "" });
                          setAttachTab(null);
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {(filled || submitting) && (
            <button
              type="button"
              aria-label="등록"
              disabled={disabled || busy}
              onClick={() => submitRef.current()}
              className="ml-1 inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-gray-900 text-white transition-colors hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-dark-100 dark:text-dark-950 dark:hover:bg-white"
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" strokeWidth={2.5} />}
            </button>
          )}
        </div>
      </div>

      {error && <p className="mt-1.5 px-4 text-xs text-red-500">{error}</p>}

      {editor && formatting && (
        <BubbleMenu
          editor={editor}
          // 모달처럼 넘치는 부분을 자르는 상자 안에서도 잘리지 않게 body에 붙이고 모달(z-121)보다 위에 둔다.
          appendTo={() => document.body}
          className="z-[130]"
          options={{ placement: touch ? "bottom" : "top", offset: 10, onShow: placeTail, onUpdate: placeTail }}
          shouldShow={({ editor: current, state }) => current.isEditable && !state.selection.empty && !current.isActive("image")}
        >
          {/* 버튼을 눌러도 선택이 풀리지 않게 mousedown의 기본 동작을 막는다. 링크 입력란은 포커스를 받아야 하므로 예외다. */}
          <div
            ref={bubbleRef}
            className="relative flex items-center gap-0.5 rounded-xl border border-gray-200 bg-white p-1 dark:border-dark-700 dark:bg-dark-900"
            onMouseDown={(event) => { if ((event.target as HTMLElement).tagName !== "INPUT") event.preventDefault(); }}
          >
            {/* 선택한 글자를 가리키는 꼬리: 45도 돌린 사각형의 두 변만 테두리를 그린다. */}
            <span
              aria-hidden
              style={{ left: tail.x }}
              className={`pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-gray-200 bg-white dark:border-dark-700 dark:bg-dark-900 ${
                tail.below ? "-top-[6px] border-l border-t" : "-bottom-[6px] border-b border-r"
              }`}
            />
            {linkUrl === null ? (
              <>
                <BubbleButton label="굵게" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}><Bold className="size-4" /></BubbleButton>
                <BubbleButton label="기울임" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic className="size-4" /></BubbleButton>
                <BubbleButton label="취소선" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough className="size-4" /></BubbleButton>
                <BubbleButton label="코드" active={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()}><Code className="size-4" /></BubbleButton>
                <BubbleButton label="링크" active={editor.isActive("link")} onClick={() => setLinkUrl(editor.getAttributes("link").href || "")}><LinkIcon className="size-4" /></BubbleButton>
                <BubbleButton label="서식 지우기" onClick={() => editor.chain().focus().unsetAllMarks().run()}><RemoveFormatting className="size-4" /></BubbleButton>
                {/* 글자에 거는 서식과 문단 전체를 바꾸는 서식을 나눈다. */}
                <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-gray-200 dark:bg-dark-700" />
                <BubbleButton label="코드 블록" active={editor.isActive("codeBlock")} onClick={() => editor.chain().focus().toggleCodeBlock().run()}><SquareCode className="size-4" /></BubbleButton>
                <BubbleButton label="인용" active={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()}><Quote className="size-4" /></BubbleButton>
              </>
            ) : (
              <>
                <input
                  autoFocus
                  value={linkUrl}
                  onChange={(event) => setLinkUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); applyLink(); }
                    if (event.key === "Escape") { setLinkUrl(null); editor.commands.focus(); }
                  }}
                  placeholder="https://"
                  className="h-8 w-52 rounded-lg bg-gray-50 px-2 text-sm text-gray-800 outline-none dark:bg-dark-950 dark:text-dark-100"
                />
                <BubbleButton label="링크 적용" onClick={applyLink}><Check className="size-4" /></BubbleButton>
                <BubbleButton label="취소" onClick={() => { setLinkUrl(null); editor.commands.focus(); }}><X className="size-4" /></BubbleButton>
              </>
            )}
          </div>
        </BubbleMenu>
      )}
    </div>
  );
});

function BubbleButton({ label, active = false, onClick, children }: { label: string; active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors ${
        active
          ? "bg-gray-900 text-white dark:bg-dark-100 dark:text-dark-950"
          : "text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-dark-300 dark:hover:bg-dark-800 dark:hover:text-dark-100"
      }`}
    >
      {children}
    </button>
  );
}

// 댓글을 쓸 수 없는 사람에게 입력창 자리에 보이는 잠긴 입력창. 입력창과 같은 틀에 이유를 적고, 오른쪽에 로그인 같은 다음 행동을 둔다.
//   <CommentInputLocked message="로그인 후 댓글을 쓸 수 있습니다." action={<Link href="/auth/signin">로그인</Link>} />
export function CommentInputLocked({ message, action, className = "" }: { message: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={`flex min-h-[46px] items-center gap-2.5 rounded-3xl border border-dashed border-gray-300 bg-gray-50 py-1 pl-4 pr-1.5 dark:border-dark-600 dark:bg-dark-900/60 ${className}`}>
      <Lock className="size-4 shrink-0 text-gray-400 dark:text-dark-400" />
      <span className="min-w-0 flex-1 text-[14px] leading-6 text-gray-400 dark:text-dark-400">{message}</span>
      {action && (
        <span className="shrink-0 [&>a]:inline-flex [&>a]:h-8 [&>a]:items-center [&>a]:rounded-full [&>a]:bg-gray-900 [&>a]:px-4 [&>a]:text-[13px] [&>a]:font-semibold [&>a]:text-white [&>a]:transition-colors hover:[&>a]:bg-gray-700 dark:[&>a]:bg-dark-100 dark:[&>a]:text-dark-950 dark:hover:[&>a]:bg-white">
          {action}
        </span>
      )}
    </div>
  );
}

CommentInput.displayName = "CommentInput";
export default CommentInput;
