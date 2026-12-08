// src/utils/trigger/triggerHandler.ts

import { dispatchNotificationAction } from "@/modules/notification/actions/notification.action";
import { log } from "@/core/utils/log/logger";

export const sendNotification = async (data: any, context: any) => {
  // 1. 행위자(Actor): 현재 로그인해서 댓글 쓴 사람 (크롬 유저 1 혹은 사파리 유저 2)
  const actorId = context?.user?.id ?? data?.actorId;

  // 2. 수신자(Target): trigger.json에서 "userId"로 매핑된 값 (게시글 주인)
  const targetId = data?.userId;

  // 방어 코드
  if (!targetId) {
    log.warn("notification.target_missing", { hint: "trigger.json의 map에 userId가 없다" });
    return;
  }

  try {
    const notification = await dispatchNotificationAction({ ...data, actorId }, context);
    if (!notification) return;

    log.info("notification.saved", { targetId, actorId, appId: data.metadata?.appId });
  } catch (error) {
    log.error("notification.save_failed", { targetId, error });
  }
};
