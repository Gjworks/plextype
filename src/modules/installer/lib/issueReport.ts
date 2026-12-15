// 명령 줄에서 Plextype 원본 사이트의 이슈 트래커에 제보한다(`npm run plextype -- issue`).
// 코어를 고쳐야만 되는 일이나 문의를 코딩 에이전트가 초안으로 쓰고, 사람이 내용을 확인한 뒤에 보낸다.
// 인증은 Store에 연결할 때 받은 토큰을 그대로 쓴다. 트래커는 누구나 보는 곳이므로 보내기 전 확인을 건너뛰는 길을 두지 않는다.
//
// storeInstall.ts와 같은 이유로 Node 내장 모듈만 import하고 지워지는 타입 문법만 쓴다.

import fs from "node:fs/promises";
import path from "node:path";

import { InstallerError, type StoreConnection } from "./storeInstall.ts";

const REQUEST_TIMEOUT = 30_000;
// 서버가 받는 길이와 같다(src/extensions/issues/api).
export const MAX_TITLE_LENGTH = 200;
export const MAX_CONTENT_LENGTH = 20_000;

export type IssueSearchResult = { id: number; title: string; status: string; createdAt: string };

export const issueUrl = (connection: StoreConnection, id: number) => `${connection.storeUrl}/issues/${id}`;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

async function issueRequest(connection: StoreConnection, method: "GET" | "POST", pathname: string, body?: unknown) {
  let response: Response;
  try {
    response = await fetch(connection.storeUrl + pathname, {
      method,
      headers: {
        Authorization: `Bearer ${connection.token}`,
        Accept: "application/json",
        // 사이트는 상태를 바꾸는 요청의 출처를 검사한다(src/core/proxy/defaultProxy.ts). 그 검사는 로그인 쿠키를 가진 브라우저를
        // 다른 사이트가 움직이는 것을 막기 위한 것이고, 이 요청은 쿠키가 아닌 토큰으로 확인되므로 사이트 자신의 출처를 밝힌다.
        ...(body === undefined ? {} : { "Content-Type": "application/json", Origin: connection.storeUrl }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      // 다른 주소로 넘겨지면 토큰이 그쪽으로 따라가므로 따라가지 않는다.
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    });
  } catch {
    throw new InstallerError("이슈 트래커에 연결하지 못했습니다. 주소와 네트워크를 확인해주세요.");
  }
  const payload = await response.json().catch(() => null) as unknown;
  if (response.ok && isRecord(payload) && isRecord(payload.data)) return payload.data;
  if (response.status === 401) throw new InstallerError("토큰이 유효하지 않습니다. npm run plextype -- connect 로 다시 연결해주세요.");
  // 서버가 사유를 적어 보낸 응답(없는 이슈, 요청 제한, 입력 오류)은 그 문구를 그대로 보여 준다.
  if (isRecord(payload) && typeof payload.message === "string" && payload.message) throw new InstallerError(payload.message);
  if (response.status === 404) throw new InstallerError("연결한 Store 사이트가 명령 줄 이슈 제보를 받지 않습니다.");
  throw new InstallerError(`이슈 트래커가 요청을 처리하지 못했습니다. (${response.status})`);
}

export async function searchIssues(connection: StoreConnection, keyword: string): Promise<IssueSearchResult[]> {
  const data = await issueRequest(connection, "GET", `/api/issues?q=${encodeURIComponent(keyword)}`);
  return Array.isArray(data.issues) ? data.issues as IssueSearchResult[] : [];
}

export async function createIssue(connection: StoreConnection, title: string, content: string) {
  const data = await issueRequest(connection, "POST", "/api/issues", { title, content });
  return Number(data.id);
}

export async function commentIssue(connection: StoreConnection, id: number, content: string) {
  await issueRequest(connection, "POST", `/api/issues/${id}/comments`, { content });
}

// 초안 파일을 읽는다. 프로젝트 밖의 파일은 실수로 보내지 않도록 받지 않는다.
export async function readDraft(root: string, file: string) {
  const resolved = path.resolve(root, file);
  if (path.relative(root, resolved).startsWith("..")) throw new InstallerError("초안 파일은 프로젝트 폴더 안에 있어야 합니다.");
  let text: string;
  try { text = await fs.readFile(resolved, "utf8"); }
  catch { throw new InstallerError(`초안 파일을 읽지 못했습니다: ${file}`); }
  return text.trim();
}

export function assertTitle(title: string | undefined) {
  const value = (title ?? "").trim();
  if (!value) throw new InstallerError("제목을 적어주세요: --title \"<제목>\"");
  if (value.length > MAX_TITLE_LENGTH) throw new InstallerError(`제목은 ${MAX_TITLE_LENGTH}자까지 쓸 수 있습니다.`);
  return value;
}

// 본문 끝에 어느 코어 버전에서 온 제보인지 붙인다. 붙인 뒤의 길이로 한도를 검사한다.
export function buildContent(draft: string, coreVersion: string) {
  if (!draft) throw new InstallerError("초안 파일이 비어 있습니다.");
  const content = `${draft}\n\n---\nPlextype ${coreVersion} · 명령 줄 제보(작성자가 내용을 확인하고 보냄)`;
  if (content.length > MAX_CONTENT_LENGTH) throw new InstallerError(`내용은 ${MAX_CONTENT_LENGTH.toLocaleString("en-US")}자까지 쓸 수 있습니다.`);
  return content;
}

// 보내기 전에 사람에게 보여 주는 화면. 보낼 곳과 보낼 내용 전체를 담는다.
export function renderPreview(connection: StoreConnection, target: string, title: string | null, content: string) {
  const line = "-".repeat(60);
  return [
    line,
    `보낼 곳: ${connection.storeUrl} (${target})`,
    `보내는 계정: ${connection.accountName || "연결한 계정"}`,
    "공개 범위: 누구나 볼 수 있습니다. 비밀값, 고객 정보, 이 프로젝트의 비공개 코드가 없는지 확인해주세요.",
    ...(title === null ? [] : [`제목: ${title}`]),
    line,
    content,
    line,
  ].join("\n");
}
