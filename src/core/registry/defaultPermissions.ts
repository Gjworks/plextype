// src/extensions/permissions.ts가 없는 프로젝트(배포판 포함)에서 @extensions/permissions가 가리키는 기본값. 선언한 권한이 없다.
import { definePermissions } from "@/core/utils/permission/define";

export default definePermissions([]);
