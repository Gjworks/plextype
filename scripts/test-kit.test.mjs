// 확장 테스트 도구가 코어의 실제 규칙(guard 순서, filter 연결)으로 실행하는지 확인한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { applyFilters, fireTrigger, loadTs, logs, runGuards, runJob } from './test-kit.mjs';

const fixture = 'scripts/.test-kit-fixture.ts';
test.before(() => fs.writeFileSync(new URL(`../${fixture}`, import.meta.url), `
import "server-only";
import { defineHooks, reject } from "@/core/utils/trigger/hooks";
import { defineTriggers } from "@/core/utils/trigger/define";
import { defineJob } from "@/core/utils/job/define";
import { log } from "@/core/utils/log/logger";
import { countRecent } from "./shop.query";
import type { Viewer } from "@/core/action/pipeline";

export const hooks = defineHooks({
  guards: { "comment.saving": [async ({ input, viewer }: { input: { content: string }; viewer: Viewer }) => {
    if (await countRecent(viewer.id) > 2) return reject("잠시 후 다시 써주세요.");
  }] },
  filters: { "comment.content": [(value: string) => value.trim(), (value: string) => value + "!"] },
});
export const triggers = defineTriggers({ "comment.saved": [{ handler: async (_data, context) => { log.info("shop.comment_seen", { id: context.result.data?.id }); } }] });
export const job = defineJob<{ id: number }>({ name: "shop.sync", handler: async ({ id }, { attempt }) => { if (id < 0) throw new Error("bad id " + attempt); } });
`));
test.after(() => fs.rmSync(new URL(`../${fixture}`, import.meta.url), { force: true }));

test('hooks, triggers and jobs from a TypeScript file run against provided mocks', async () => {
  const counts = { 1: 0, 2: 5 };
  const { hooks, triggers, job } = loadTs(fixture, { './shop.query': { countRecent: async (id) => counts[id] } });

  assert.equal(await runGuards(hooks, 'comment.saving', { input: { content: 'a' }, viewer: { id: 1 } }), null);
  assert.equal((await runGuards(hooks, 'comment.saving', { input: { content: 'a' }, viewer: { id: 2 } })).message, '잠시 후 다시 써주세요.');
  assert.equal(await applyFilters(hooks, 'comment.content', '  안녕  ', {}), '안녕!');

  await fireTrigger(triggers, 'comment.saved', { result: { success: true, data: { id: 9 } } });
  assert.deepEqual(logs.at(-1), ['info', 'shop.comment_seen', { id: 9 }]);

  await runJob(job, { id: 1 });
  await assert.rejects(runJob(job, { id: -1 }, { attempt: 3 }), /bad id 3/);
});

test('an import the test did not provide fails instead of reaching the real module', () => {
  assert.throws(() => loadTs(fixture), /imports "\.\/shop\.query", which the test did not provide/);
});
