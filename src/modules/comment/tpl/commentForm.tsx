"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import CommentInput, { type CommentInputValue } from "@components/editor/CommentInput";
import { boardButton } from "@/modules/posts/tpl/default/boardStyles";

export type UpsertComment = (args: {
  documentId: number;
  content: string;
  parentId?: number;
  commentId?: number;
  notificationEnabled?: boolean;
  options?: { deleted?: boolean; remove?: boolean };
}) => Promise<{ success: boolean; message?: string }>;

interface CommentFormProps {
  documentId: number;
  // new: 새 댓글, reply: parentId에 다는 답글, edit: commentId의 내용 수정
  mode: "new" | "reply" | "edit";
  parentId?: number;
  commentId?: number;
  initialContent?: string;
  upsertComment: UpsertComment;
  onDone?: () => void;
  onCancel?: () => void;
}

const failureMessage = { new: "댓글 등록에 실패했습니다.", reply: "답글 등록에 실패했습니다.", edit: "댓글 수정에 실패했습니다." };
const placeholder = { new: "댓글을 남겨보세요", reply: "답글을 남겨보세요", edit: "내용을 수정하세요" };

const CommentForm = ({ documentId, mode, parentId, commentId, initialContent = "", upsertComment, onDone, onCancel }: CommentFormProps) => {
  const router = useRouter();
  const [notificationEnabled, setNotificationEnabled] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  // 저장하지 못하면 false를 돌려주어 입력창이 내용을 지우지 않게 한다.
  const handleSubmit = async (value: CommentInputValue) => {
    setMessage(null);
    try {
      const result = await upsertComment({
        documentId,
        content: JSON.stringify(value.json),
        parentId: mode === "reply" ? parentId : undefined,
        commentId: mode === "edit" ? commentId : undefined,
        notificationEnabled: mode === "edit" ? undefined : notificationEnabled,
      });
      if (!result.success) {
        setMessage(result.message || failureMessage[mode]);
        return false;
      }
    } catch {
      setMessage(failureMessage[mode]);
      return false;
    }
    onDone?.();
    router.refresh();
    return true;
  };

  return (
    <div>
      <CommentInput
        onSubmit={handleSubmit}
        placeholder={placeholder[mode]}
        initialContent={mode === "edit" ? initialContent : undefined}
        autoFocus={mode !== "new"}
        attach="image"
      />
      {message && <p role="alert" className="px-4 pt-1.5 text-xs leading-5 text-red-500">{message}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-2">
        {mode === "edit" ? <span /> : (
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-gray-700 dark:text-dark-200">
            <input
              type="checkbox"
              checked={notificationEnabled}
              onChange={(event) => setNotificationEnabled(event.target.checked)}
              className="h-4 w-4 cursor-pointer rounded-sm border-gray-300 accent-gray-900 dark:border-dark-600 dark:accent-dark-200"
            />
            {mode === "reply" ? "답글 알림 받기" : "댓글 알림 받기"}
          </label>
        )}
        {onCancel && <button type="button" onClick={onCancel} className={boardButton}>취소</button>}
      </div>
    </div>
  );
};

export default CommentForm;
