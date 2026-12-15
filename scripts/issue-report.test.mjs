import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const issues = await import("../src/modules/installer/lib/issueReport.ts");

const connection = { schemaVersion: 1, storeUrl: "https://store.example", token: "pxt_x", accountName: "tester", tokenName: "local", keys: [] };

test("본문 끝에 코어 버전을 붙이고 길이 한도를 지킨다", () => {
  const content = issues.buildContent("확장 지점이 필요합니다.", "1.2.3");
  assert.match(content, /^확장 지점이 필요합니다\./);
  assert.match(content, /Plextype 1\.2\.3/);
  assert.throws(() => issues.buildContent("", "1.2.3"), /비어/);
  assert.throws(() => issues.buildContent("가".repeat(issues.MAX_CONTENT_LENGTH), "1.2.3"), /20,000자/);
});

test("제목은 비어 있거나 200자를 넘으면 받지 않는다", () => {
  assert.equal(issues.assertTitle("  제목  "), "제목");
  assert.throws(() => issues.assertTitle(undefined), /제목/);
  assert.throws(() => issues.assertTitle("가".repeat(issues.MAX_TITLE_LENGTH + 1)), /200자/);
});

test("미리보기는 보낼 곳과 공개 범위, 내용 전체를 보여 준다", () => {
  const preview = issues.renderPreview(connection, "새 이슈", "제목", "본문 전체");
  for (const part of ["https://store.example", "tester", "누구나 볼 수 있습니다", "제목: 제목", "본문 전체"]) assert.ok(preview.includes(part), part);
  assert.ok(!preview.includes("pxt_x"));
});

test("초안은 프로젝트 폴더 안의 파일만 읽는다", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "issue-report-"));
  await fs.writeFile(path.join(root, "draft.md"), "  초안  \n");
  assert.equal(await issues.readDraft(root, "draft.md"), "초안");
  await assert.rejects(issues.readDraft(root, "../outside.md"), /프로젝트 폴더 안/);
  await assert.rejects(issues.readDraft(root, "missing.md"), /읽지 못했습니다/);
});
