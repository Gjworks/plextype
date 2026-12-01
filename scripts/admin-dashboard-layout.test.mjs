import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const compiled = ts.transpileModule(read('../src/modules/admin/dashboard/layout.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const api = {};
new Function('exports', compiled)(api);

const sizes = { a: { w: 6, h: 4 }, b: { w: 6, h: 4 }, c: { w: 4, h: 3, minW: 3 }, d: { w: 12, h: 2 } };
const overlaps = items => items.some((p, i) => items.some((q, j) => i < j && p.x < q.x + q.w && p.x + p.w > q.x && p.y < q.y + q.h && p.y + p.h > q.y));
const placeAll = () => ['a', 'b', 'c', 'd'].reduce((items, id) => api.addWidget(items, id, sizes[id], 'desktop'), []);

test('added widgets fill the first free spot in reading order', () => {
  assert.deepEqual(placeAll().map(item => [item.id, item.x, item.y]), [['a', 0, 0], ['b', 6, 0], ['c', 0, 4], ['d', 0, 7]]);
  assert.equal(api.addWidget(placeAll(), 'a', sizes.a, 'desktop').length, 4);
});

test('a moved widget keeps its spot and pushes the widgets it overlaps down', () => {
  const items = placeAll();
  const moved = api.placeWidget(items, { ...items[2], x: 0, y: 0 }, 12);
  assert.equal(overlaps(moved), false);
  assert.deepEqual(moved.find(item => item.id === 'c'), { id: 'c', x: 0, y: 0, w: 4, h: 3 });
  assert.equal(moved.find(item => item.id === 'a').y, 3);
});

test('any sequence of moves and resizes stays inside the grid without overlaps or empty rows', () => {
  let state = placeAll();
  let seed = 7;
  const random = limit => (seed = (seed * 1103515245 + 12345) % 2147483648) % limit;
  for (let step = 0; step < 1000; step += 1) {
    const item = state[random(state.length)];
    state = api.placeWidget(state, { ...item, x: random(14), y: random(12), w: 1 + random(14), h: 1 + random(8) }, 12);
    assert.equal(overlaps(state), false);
    assert.ok(state.every(placed => placed.x >= 0 && placed.y >= 0 && placed.x + placed.w <= 12));
    assert.deepEqual(api.compactLayout(state).map(placed => placed.y).sort(), state.map(placed => placed.y).sort());
  }
});

test('narrow grids are derived from the desktop layout and fit their column count', () => {
  for (const breakpoint of ['tablet', 'mobile']) {
    const derived = api.deriveLayout(placeAll(), breakpoint);
    assert.equal(derived.length, 4);
    assert.equal(overlaps(derived), false);
    assert.ok(derived.every(item => item.x + item.w <= api.DASHBOARD_COLUMNS[breakpoint]));
  }
  assert.deepEqual(api.resolveLayout({ version: 2, desktop: placeAll(), tablet: null, mobile: null }, 'tablet'), api.deriveLayout(placeAll(), 'tablet'));
});

test('a saved layout round-trips, drops widgets that are not installed and keeps custom narrow layouts in sync', () => {
  const desktop = placeAll();
  const raw = JSON.stringify({ version: 2, desktop, tablet: null, mobile: api.deriveLayout(desktop, 'mobile').filter(item => item.id !== 'd') });
  assert.ok(api.isDashboardLayoutShape(raw));
  const parsed = api.parseDashboardLayout(raw, sizes);
  assert.deepEqual(parsed.desktop, desktop);
  assert.equal(parsed.tablet, null);
  assert.deepEqual(parsed.mobile.map(item => item.id).sort(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(api.parseDashboardLayout(raw, { a: sizes.a }).desktop.map(item => item.id), ['a']);

  const withoutA = api.withDesktopLayout(parsed, desktop.filter(item => item.id !== 'a'));
  assert.ok(!withoutA.mobile.some(item => item.id === 'a'));
  assert.equal(withoutA.tablet, null);
});

test('unreadable storage becomes an empty layout and malformed save requests are refused', () => {
  for (const raw of [null, '', '{broken', 'null', '[]']) assert.deepEqual(api.parseDashboardLayout(raw, sizes), api.EMPTY_DASHBOARD_LAYOUT);
  const item = fields => JSON.stringify({ version: 2, desktop: [{ id: 'a', x: 0, y: 0, w: 1, h: 1, ...fields }], tablet: null, mobile: null });
  for (const raw of ['', '[]', '{"version":1}', item({ x: 11, w: 6 }), item({ id: '<x>' }), item({ w: 0 }), item({ y: 1.5 }), item({ h: 999 })]) {
    assert.equal(api.isDashboardLayoutShape(raw), false, raw);
  }
});

test('the browser-only layout from before server storage keeps its order and widths', () => {
  const legacy = api.parseLegacyDashboardLayout('[{"id":"a","colSpan":8},{"id":"removed","colSpan":4},"c",{"id":"a","colSpan":3}]', sizes);
  assert.deepEqual(legacy.desktop.map(item => [item.id, item.x, item.y, item.w, item.h]), [['a', 0, 0, 8, 4], ['c', 8, 0, 4, 3]]);
  assert.equal(api.LEGACY_DASHBOARD_STORAGE_KEY, 'gjworks.admin.dashboard.widgets');
});

test('the core dashboard and its editor share one layout contract without importing extension widgets', () => {
  const renderer = read('../src/modules/admin/dashboard/Dashboard.tsx');
  const editor = read('../src/modules/admin/dashboard/DashboardEditor.tsx');
  for (const source of [renderer, editor]) assert.doesNotMatch(source, /from ['"]@\/?extensions|import\(['"]@\/?extensions/);
  assert.match(renderer, /parseDashboardLayout/);
  assert.match(editor, /placeWidget/);
  // 격자의 칸 수·줄 높이·간격은 계산(layout.ts)과 스타일(Dashboard.module.css)에 같은 값으로 적혀 있어야 한다.
  const css = read('../src/modules/admin/dashboard/Dashboard.module.css');
  assert.match(css, new RegExp(`grid-auto-rows: ${api.DASHBOARD_ROW_HEIGHT}px`));
  assert.match(css, new RegExp(`gap: ${api.DASHBOARD_GAP}px`));
  for (const columns of Object.values(api.DASHBOARD_COLUMNS)) assert.match(css, new RegExp(`repeat\\(${columns}, minmax\\(0, 1fr\\)\\)`));
  assert.match(read('../src/layouts/admin/default/Dashboard.tsx'), /modules\/admin\/dashboard\/Dashboard/);
});
