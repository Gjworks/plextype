import prisma, { PermissionSubject } from "@/core/utils/db/prisma";

// 기능 권한은 Permission 테이블을 게시판 권한과 함께 쓴다. moduleType으로 구분하고, 대상이 없는 권한이라 moduleId는 0이다.
// action에 권한 key를 넣는다.
const MODULE_TYPE = "capability";
const MODULE_ID = 0;

export const findGrantsByKeyQuery = (key: string) => prisma.permission.findMany({
  where: { moduleType: MODULE_TYPE, moduleId: MODULE_ID, action: key },
  select: { subjectType: true, subjectId: true },
});

export const findGrantsByKeysQuery = (keys: string[]) => prisma.permission.findMany({
  where: { moduleType: MODULE_TYPE, moduleId: MODULE_ID, action: { in: keys } },
  select: { action: true, subjectType: true, subjectId: true },
});

// 한 권한의 부여 내용을 통째로 바꾼다. 중간 상태가 보이지 않게 한 트랜잭션으로 처리한다.
export const replaceGrantsQuery = (key: string, allMembers: boolean, groupIds: number[]) => prisma.$transaction([
  prisma.permission.deleteMany({ where: { moduleType: MODULE_TYPE, moduleId: MODULE_ID, action: key } }),
  prisma.permission.createMany({
    data: [
      ...(allMembers ? [{ subjectType: PermissionSubject.member, subjectId: null }] : []),
      ...groupIds.map((groupId) => ({ subjectType: PermissionSubject.group, subjectId: groupId })),
    ].map((subject) => ({ ...subject, moduleType: MODULE_TYPE, moduleId: MODULE_ID, action: key })),
  }),
]);
