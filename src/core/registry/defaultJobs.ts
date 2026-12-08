// src/extensions/jobs.ts가 없는 프로젝트(배포판 포함)에서 @extensions/jobs가 가리키는 기본값. 등록한 작업이 없다.
import { defineJobs } from "@/core/utils/job/define";

export default defineJobs({});
