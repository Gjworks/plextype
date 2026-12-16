import React from "react";
import { cookies, headers } from "next/headers";
import { verify } from "@utils/auth/jwtAuth";

// Actions & Utils
import { getPostsInfoAction } from "@/modules/posts/actions/posts.action";
import {
  getDocumentList,
  getDocument,
  saveDocument,
  increaseViewCount,
  getDocumentBySlugAction,
} from "@/modules/document/actions/document.action";
import { checkPermissionsAction } from "@/modules/posts/actions/permission.action";
import {
  getCommentsAction,
  getParticipantsAction,
  saveCommentAction,
  removeCommentAction,
} from "@/modules/comment/actions/comment.action";

// UI Helpers
import PostNotFound from "@/modules/posts/tpl/default/notFound";
import PostProvider from "@/modules/posts/tpl/default/PostProvider";

// 🌟 [Default Skins] 아무것도 안 넘겼을 때 입을 기본 옷들
import DefaultListSkin from "@/modules/posts/tpl/default/list";
import DefaultReadSkin from "@/modules/posts/tpl/default/read";
import ArticleWithToc from "@/modules/posts/tpl/default/articleWithToc";
import DefaultCommentsSkin from "@/modules/comment/tpl/commentBoard";
import DefaultWriteSkin from "@/modules/posts/tpl/default/write";
import SecretUnlock from "@/modules/posts/tpl/default/secretUnlock";
import { normalizeSkinName, postSkinRegistry } from "@/modules/posts/tpl/skinRegistry";
import { getPostSkinCapability } from "@/modules/posts/actions/skinCapability";

/** 💡 공통 서버 유저 헬퍼 */
async function getServerUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get("accessToken")?.value;
  if (!token)
    return {
      id: 0,
      accountId: "",
      isAdmin: false,
      groups: [],
      loggedIn: false,
    };
  try {
    const verified = await verify(token);
    if (!verified?.id) throw new Error("Invalid token");
    return {
      ...verified,
      isAdmin: Boolean(verified.isAdmin),
      groups: verified.groups || [],
      loggedIn: true,
    };
  } catch {
    return {
      id: 0,
      accountId: "",
      isAdmin: false,
      groups: [],
      loggedIn: false,
    };
  }
}

/**
 * 🧩 1. 목록 블록 (Post.List)
 */
async function PostList({
  mid,
  page = 1,
  limit = 10,
  category,
  status,
  Skin, // 👈 스킨 주입
}: {
  mid: string;
  page?: number;
  limit?: number;
  category?: string;
  status?: string;
  Skin?: React.ComponentType<any>;
}) {
  const [infoRes, listRes, user] = await Promise.all([
    getPostsInfoAction(mid),
    getDocumentList(mid, page, limit, category, status),
    getServerUser(),
  ]);

  if (!infoRes.success || !infoRes.data) return <PostNotFound />;

  const permissions = await checkPermissionsAction(
    infoRes.data.permissions,
    user,
  );

  const configuredListSkin = normalizeSkinName(infoRes.data.config?.skin);
  const postSkinCapability = getPostSkinCapability(infoRes.data.config);
  const defaultDocumentStatus = postSkinCapability.documentStatus?.defaultStatus;
  const ResolvedSkin = Skin || postSkinRegistry.list[configuredListSkin] || DefaultListSkin;

  return (
    <PostProvider
      value={{ postInfo: infoRes.data, currentUser: user, permissions }}
    >
      <ResolvedSkin
        key={`${mid}-${page}-${category}`}
        posts={listRes.data?.documentList || []}
        status={status || defaultDocumentStatus}
        statusCounts={listRes.data?.statusCounts}
        pagination={
          listRes.data?.navigation || {
            page: 1,
            totalPages: 1,
            listCount: 0,
            totalCount: 0,
          }
        }
      />
    </PostProvider>
  );
}

/**
 * 🧩 2. 상세 본문 블록 (Post.Read)
 */
async function PostRead({
  mid,
  slug,
  comments,
  Skin = DefaultReadSkin, // 👈 스킨 주입
}: {
  mid: string;
  slug: string;
  // 본문과 같은 열에 놓을 댓글 화면. 목차가 있는 스킨에서는 목차가 댓글 끝까지 따라온다.
  comments?: React.ReactNode;
  Skin?: React.ComponentType<any>;
}) {
  const [infoRes, docRes, user] = await Promise.all([
    getPostsInfoAction(mid),
    getDocumentBySlugAction(slug),
    getServerUser(),
  ]);

  if (!infoRes.success || !docRes.success || !docRes.data) return null;
  if ((docRes.data as any)._secretLocked) {
    return <SecretUnlock slug={slug} title={docRes.data.title} />;
  }

  const numericId = docRes.data.id;
  const participantsRes = await getParticipantsAction(numericId);
  const permissions = await checkPermissionsAction(
    infoRes.data.permissions,
    user,
  );
  const requestIp = (await headers()).get("x-forwarded-for") || "";
  await increaseViewCount(numericId, user?.id, requestIp);

  const skinKey = normalizeSkinName(infoRes.data.config?.skin);
  // 댓글 자리를 직접 정하는 스킨에는 댓글을 넘겨주고, 나머지는 본문 바로 아래에 놓는다.
  const skinPlacesComments = postSkinRegistry.placesComments.includes(skinKey);

  return (
    <ArticleWithToc enabled={postSkinRegistry.toc.includes(skinKey)}>
    <Skin
      Presentation={postSkinRegistry.read[skinKey]}
      comments={skinPlacesComments ? comments : undefined}
      document={docRes.data}
      participants={participantsRes.data || []}
      postInfo={infoRes.data}
      permissions={permissions}
      currentUser={user}
    />
    {!skinPlacesComments && comments}
    </ArticleWithToc>
  );
}

/**
 * 🧩 3. 댓글 블록 (Post.Comments)
 */
async function PostComments({
  mid,
  slug,
  page = 1,
  Skin, // 👈 스킨 주입
}: {
  mid: string;
  slug: string;
  page?: number;
  Skin?: React.ComponentType<any>;
}) {
  const docRes = await getDocumentBySlugAction(slug);
  if (!docRes.data) return null;
  if ((docRes.data as any)._secretLocked) return null;
  const id = docRes.data.id;

  const [infoRes, user, commentsRes] = await Promise.all([
    getPostsInfoAction(mid),
    getServerUser(),
    getCommentsAction(id, page, 10),
  ]);

  if (!infoRes.success || !infoRes.data) return null;

  const permissions = await checkPermissionsAction(
    infoRes.data.permissions,
    user,
  );

  async function upsertCommentAction(data: any) {
    "use server";
    const path = `/posts/${mid}/${slug}`;
    if (data.commentId && (data.options?.remove || data.options?.deleted)) {
      return await removeCommentAction(id, data.commentId, path);
    }
    const formData = new FormData();
    if (data.commentId) formData.append("id", data.commentId.toString());
    formData.append("documentId", id.toString());
    formData.append("content", data.content);
    if (typeof data.notificationEnabled === "boolean") {
      formData.append("notificationEnabled", data.notificationEnabled ? "true" : "false");
    }
    if (data.parentId) formData.append("parentId", data.parentId.toString());
    return await saveCommentAction(formData, path);
  }

  if (!permissions.doRead) return null;

  // 댓글 저장(saveCommentAction)은 로그인한 회원만 받는다. 게시판의 댓글 권한이 비회원까지 열려 있어도
  // 비회원에게는 댓글 쓰기 칸을 보이지 않아야, 써 놓고 등록할 때 거절당하는 일이 없다.
  const commentPermissions = { ...permissions, doComment: permissions.doComment && user.loggedIn };

  const pagination = commentsRes.data?.pagination || { totalCount: 0, totalPages: 0, currentPage: 1, pageSize: 10 };
  // 댓글 스킨을 따로 정하지 않았으면 게시판 스킨의 댓글 화면을, 그것도 없으면 기본 댓글 화면을 쓴다.
  const commentSkinKey = normalizeSkinName(infoRes.data.config?.commentSkin) || normalizeSkinName(infoRes.data.config?.skin);
  const CommentsSkin = Skin || postSkinRegistry.comments[commentSkinKey] || DefaultCommentsSkin;

  return (
    <PostProvider
      value={{ postInfo: infoRes.data, currentUser: user, permissions: commentPermissions }}
    >
      <CommentsSkin
        documentId={id}
        basePath={`/posts/${mid}/${slug}`}
        comments={commentsRes.data?.items || []}
        pagination={pagination}
        currentUser={user}
        canReply={commentPermissions.doComment}
        upsertComment={upsertCommentAction as any}
        getCommentsPage={async (p: number) => {
          "use server";
          return await getCommentsAction(id, p, 10);
        }}
      />
    </PostProvider>
  );
}

/**
 * 🧩 4. 쓰기/수정 블록 (Post.Write)
 */
async function PostWrite({
  mid,
  slug,
  Skin, // 👈 스킨 주입
}: {
  mid: string;
  slug?: string;
  Skin?: React.ComponentType<any>;
}) {
  const [infoRes, user] = await Promise.all([
    getPostsInfoAction(mid),
    getServerUser(),
  ]);

  if (!infoRes.success || !infoRes.data) return null;

  const permissions = await checkPermissionsAction(
    infoRes.data.permissions,
    user,
  );

  const WriteSkin = Skin || postSkinRegistry.write[normalizeSkinName(infoRes.data.config?.skin)] || DefaultWriteSkin;

  let existingPost: any = null;
  if (slug) {
    const docRes = await getDocumentBySlugAction(slug);
    existingPost = docRes.data;
  }

  const savePostAction = async (formData: FormData) => {
    "use server";
    return await saveDocument(mid, formData, `/posts/${mid}`);
  };

  return (
    <PostProvider
      value={{ postInfo: infoRes.data, currentUser: user, permissions }}
    >
      <WriteSkin existingPost={existingPost} savePost={savePostAction} />
    </PostProvider>
  );
}

// 🌟 최종 조립 객체
export const Post = {
  List: PostList,
  Read: PostRead,
  Comments: PostComments,
  Write: PostWrite,
};
