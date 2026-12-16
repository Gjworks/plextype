import React from "react";
import DOMPurify from "isomorphic-dompurify";
import PostNotPermission from "@/modules/posts/tpl/default/notPermission";
import CodeBlockShiki from 'tiptap-extension-code-block-shiki'
import BoardReadActions from "./boardReadActions";
import BoardAdjacentPosts from "./boardAdjacentPosts";
import PostContentStyles from "./contentStyles";
import BoardRead from "./boardRead";
import { CODE_THEME } from "@components/editor/codeTheme";
import { highlightCodeBlocks } from "@components/editor/codeHighlight";

// ✅ TipTap 변환 관련 임포트 추가
import { generateHTML } from "@tiptap/html";
import StarterKit from "@tiptap/starter-kit";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { Image } from "@tiptap/extension-image";
import { Link as TiptapLink } from "@tiptap/extension-link";
import { Underline } from "@tiptap/extension-underline";
import { TextAlign } from "@tiptap/extension-text-align";
import { Highlight } from "@tiptap/extension-highlight";
import BulletList from "@tiptap/extension-bullet-list";
import OrderedList from "@tiptap/extension-ordered-list";
import ListItem from "@tiptap/extension-list-item";

// ✅ 에디터와 동일한 익스텐션 구성 및 스타일 클래스 주입
const tiptapExtensions = [
  StarterKit.configure({
    codeBlock: false,
    code: {
      HTMLAttributes: {
        class: 'bg-teal-100 text-teal-600 px-1.5 py-0.5 rounded-md font-mono text-[0.9em] font-medium',
      },
    },
    blockquote: {
      HTMLAttributes: {
        class: 'border-l-4 border-gray-300 pl-4 italic text-gray-600 dark:border-dark-700 dark:text-dark-300',
      },
    },
    bulletList: false,
    orderedList: false,
  }),
  CodeBlockShiki.configure({
    defaultTheme: CODE_THEME,
    defaultLanguage: 'typescript',
    HTMLAttributes: {
      class: 'plextype-shiki-block',
    },
  }),
  BulletList.configure({
    HTMLAttributes: { class: 'list-disc ml-6' },
  }),
  OrderedList.configure({
    HTMLAttributes: { class: 'list-decimal ml-6' },
  }),
  ListItem,

  Underline,
  Highlight.configure({ multicolor: true }),
  TiptapLink.configure({
    openOnClick: true,
    HTMLAttributes: { class: 'text-blue-600 underline cursor-pointer' }
  }),
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Table.configure({ resizable: true }),
  TableRow,
  TableHeader,
  TableCell,
  Image,
];

interface Participant {
  id: number;
  nickName: string;
  profile?: {
    profileImage?: string | null;
  } | null;
}

interface PostsReadProps {
  Presentation?: React.ComponentType<any>;
  comments?: React.ReactNode;
  document: any;
  participants?: Participant[];
  postInfo: any;
  permissions: {
    doList: boolean;
    doRead: boolean;
    doWrite: boolean;
    doComment: boolean;
  };
  currentUser: any;
}

const PostsRead = async ({ document, participants = [], postInfo, permissions, currentUser, Presentation, comments }: PostsReadProps) => {

  const renderContent = async () => {
    let rawContent = document.content || "";

    if (rawContent.startsWith('"') && rawContent.endsWith('"')) {
      rawContent = rawContent.slice(1, -1);
    }

    if (!rawContent) return null;

    try {
      const jsonContent = JSON.parse(rawContent);

      // A: TipTap 데이터인 경우
      if (jsonContent.type === "doc") {
        const html = generateHTML(jsonContent, tiptapExtensions);
        const highlightedHtml = await highlightCodeBlocks(html);

        // 정렬 기능(style 속성)을 허용하도록 sanitize 설정
        const cleanHtml = DOMPurify.sanitize(highlightedHtml, {
          ADD_ATTR: ['style', 'target', 'class', 'rel'],
          ADD_TAGS: ['mark']
        });

        return (
          <div
            className="prose prose-zinc max-w-none dark:prose-invert
               prose-p:leading-8 prose-p:text-gray-700 dark:prose-p:text-dark-200
               prose-headings:text-gray-950 dark:prose-headings:text-dark-100
               prose-strong:text-gray-950 dark:prose-strong:text-dark-100
               prose-li:text-gray-700 dark:prose-li:text-dark-200
               prose-a:text-blue-600 dark:prose-a:text-sky-400
               prose-pre:bg-transparent prose-pre:p-0 prose-pre:m-0"
            dangerouslySetInnerHTML={{ __html: cleanHtml }}
          />
        );
      }

      if (jsonContent.blocks) return null;
    } catch (e) {
      const cleanHtml = DOMPurify.sanitize(rawContent, {
        ADD_ATTR: ['style', 'target', 'class', 'rel'],
        ADD_TAGS: ['mark']
      });

      return (
        <div
          className="prose prose-zinc max-w-none dark:prose-invert prose-p:leading-8 prose-p:text-gray-700 dark:prose-p:text-dark-200 prose-headings:text-gray-950 dark:prose-headings:text-dark-100 prose-strong:text-gray-950 dark:prose-strong:text-dark-100 prose-li:text-gray-700 dark:prose-li:text-dark-200 prose-a:text-blue-600 dark:prose-a:text-sky-400"
          dangerouslySetInnerHTML={{ __html: cleanHtml }}
        />
      );
    }

    const cleanHtml = DOMPurify.sanitize(rawContent, {
      ADD_ATTR: ['style', 'target', 'class', 'rel'],
      ADD_TAGS: ['mark']
    });

    return <div className="text-gray-700 dark:text-dark-200" dangerouslySetInnerHTML={{ __html: cleanHtml }} />;
  };

  if (!permissions.doRead) return <PostNotPermission />;
  const content = await renderContent();

  if (Presentation) return <>
    <PostContentStyles />
    <Presentation document={document} postInfo={postInfo} participants={participants} currentUser={currentUser} comments={comments} content={<div key="content">{content}</div>}
      navigation={<BoardAdjacentPosts key="navigation" mid={postInfo.mid} slug={document.slug} />}
      actions={<BoardReadActions key="actions" mid={postInfo.mid} slug={document.slug} canEdit={currentUser?.id === document.userId} />} />
  </>;

  return (
    <>
      <PostContentStyles />
      <BoardRead document={document} postInfo={postInfo} content={content} currentUser={currentUser} />
    </>
  );
};

export default PostsRead;
