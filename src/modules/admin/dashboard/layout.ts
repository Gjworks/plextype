// 관리자 대시보드의 위젯 배치 데이터와 격자 계산.
// 위젯은 칸(column)과 줄(row)로 나눈 2차원 격자 위에 놓인다. 화면 폭에 따라 세 가지 격자를 쓰고 배치도 격자마다 따로 둔다.
// 화면(Dashboard.tsx)과 편집기(DashboardEditor.tsx), 저장 액션(actions/dashboard.action.ts)이 이 파일의 규칙을 함께 쓴다.

export type DashboardBreakpoint = 'desktop' | 'tablet' | 'mobile';

export const DASHBOARD_BREAKPOINTS: DashboardBreakpoint[] = ['desktop', 'tablet', 'mobile'];

// 격자의 칸 수. 태블릿은 데스크톱의 절반이라 폭을 반으로 줄이면 비율이 유지되고, 모바일은 작은 위젯 둘을 나란히 둘 수 있게 2칸이다.
export const DASHBOARD_COLUMNS: Record<DashboardBreakpoint, number> = { desktop: 12, tablet: 6, mobile: 2 };

// 한 줄의 높이와 칸 사이 간격(px). Dashboard.module.css의 값과 같아야 편집기의 끌기 계산이 화면과 맞는다.
export const DASHBOARD_ROW_HEIGHT = 56;
export const DASHBOARD_GAP = 16;

// 한 위젯이 차지할 수 있는 최대 줄 수와 한 격자에 둘 수 있는 위젯 수. 저장 데이터가 비정상적으로 커지는 것을 막는 상한이다.
export const DASHBOARD_MAX_ROWS = 24;
export const DASHBOARD_MAX_WIDGETS = 60;

// x, y는 0부터 세는 칸·줄 위치, w, h는 차지하는 칸·줄 수.
export type WidgetPlacement = { id: string; x: number; y: number; w: number; h: number };

// 위젯이 선언하는 크기. 데스크톱 격자(12칸) 기준이며, 다른 격자의 크기는 scaleWidth로 환산한다.
export type WidgetSize = { w: number; h: number; minW?: number; minH?: number };
export type WidgetSizes = Record<string, WidgetSize>;

// tablet·mobile이 null이면 데스크톱 배치에서 자동으로 만든 배치를 쓴다(deriveLayout).
export type DashboardLayout = {
  version: 2;
  desktop: WidgetPlacement[];
  tablet: WidgetPlacement[] | null;
  mobile: WidgetPlacement[] | null;
};

export const EMPTY_DASHBOARD_LAYOUT: DashboardLayout = { version: 2, desktop: [], tablet: null, mobile: null };

// 서버 저장 이전에 브라우저에 두던 배치(위젯 id와 폭만 있는 목록)의 키. 서버에 저장된 배치가 없을 때 한 번 읽어 옮긴다.
export const LEGACY_DASHBOARD_STORAGE_KEY = 'gjworks.admin.dashboard.widgets';

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

// 데스크톱 기준 폭을 다른 격자의 폭으로 바꾼다. 모바일은 3칸 이하의 작은 위젯만 반 폭(1칸)으로 둔다.
export const scaleWidth = (desktopWidth: number, breakpoint: DashboardBreakpoint) => {
  if (breakpoint === 'desktop') return clamp(desktopWidth, 1, 12);
  if (breakpoint === 'tablet') return clamp(Math.ceil(desktopWidth / 2), 2, 6);
  return desktopWidth <= 3 ? 1 : 2;
};

export const minSizeFor = (size: WidgetSize | undefined, breakpoint: DashboardBreakpoint) => ({
  minW: scaleWidth(size?.minW ?? 2, breakpoint),
  minH: clamp(size?.minH ?? 2, 1, DASHBOARD_MAX_ROWS),
});

const collides = (a: WidgetPlacement, b: WidgetPlacement) =>
  a.id !== b.id && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const byReadingOrder = (a: WidgetPlacement, b: WidgetPlacement) => a.y - b.y || a.x - b.x;

// 빈 줄이 남지 않게 각 위젯을 위로 끌어올린다. 위에 있는 위젯부터 자리를 잡으므로 서로의 위아래 순서는 바뀌지 않는다.
export const compactLayout = (items: WidgetPlacement[]): WidgetPlacement[] => {
  const placed: WidgetPlacement[] = [];
  for (const item of [...items].sort(byReadingOrder)) {
    const next = { ...item };
    while (next.y > 0 && !placed.some((other) => collides({ ...next, y: next.y - 1 }, other))) next.y -= 1;
    placed.push(next);
  }
  return placed;
};

// 위젯 하나를 옮기거나 크기를 바꾼 결과. 겹치는 위젯은 아래로 밀고, 밀린 위젯이 또 겹치면 이어서 민다. 마지막에 빈 줄을 정리한다.
export const placeWidget = (items: WidgetPlacement[], moved: WidgetPlacement, columns: number): WidgetPlacement[] => {
  const w = clamp(moved.w, 1, columns);
  const target: WidgetPlacement = {
    id: moved.id,
    w,
    h: clamp(moved.h, 1, DASHBOARD_MAX_ROWS),
    x: clamp(moved.x, 0, columns - w),
    y: Math.max(0, moved.y),
  };
  const others = items.filter((item) => item.id !== target.id).map((item) => ({ ...item }));

  // 옮긴 위젯에서 시작해, 겹치는 위젯을 겹친 상대 바로 아래로 내린다.
  const queue: WidgetPlacement[] = [target];
  let guard = others.length * others.length + others.length + 1;
  while (queue.length && guard > 0) {
    guard -= 1;
    const pusher = queue.shift()!;
    for (const other of others) {
      if (!collides(pusher, other)) continue;
      other.y = pusher.y + pusher.h;
      queue.push(other);
    }
  }

  // 옮긴 위젯은 놓은 자리를 지키도록 먼저 고정하고, 나머지만 그 주위로 끌어올린다.
  const settled: WidgetPlacement[] = [target];
  for (const item of others.sort(byReadingOrder)) {
    const next = { ...item };
    while (next.y > 0 && !settled.some((other) => collides({ ...next, y: next.y - 1 }, other))) next.y -= 1;
    settled.push(next);
  }
  return compactLayout(settled);
};

// 위에서 아래로, 왼쪽에서 오른쪽으로 훑어 w×h가 들어가는 첫 빈자리를 찾는다.
const firstFit = (placed: WidgetPlacement[], id: string, w: number, h: number, columns: number): WidgetPlacement => {
  for (let y = 0; ; y += 1) {
    for (let x = 0; x <= columns - w; x += 1) {
      const candidate = { id, x, y, w, h };
      if (!placed.some((other) => collides(candidate, other))) return candidate;
    }
  }
};

export const addWidget = (items: WidgetPlacement[], id: string, size: WidgetSize, breakpoint: DashboardBreakpoint): WidgetPlacement[] => {
  if (items.some((item) => item.id === id)) return items;
  const columns = DASHBOARD_COLUMNS[breakpoint];
  return [...items, firstFit(items, id, clamp(scaleWidth(size.w, breakpoint), 1, columns), clamp(size.h, 1, DASHBOARD_MAX_ROWS), columns)];
};

// 데스크톱 배치를 좁은 격자로 옮긴다. 읽는 순서(위→아래, 왼쪽→오른쪽)를 지키면서 폭을 환산해 빈자리에 차례로 채운다.
export const deriveLayout = (desktop: WidgetPlacement[], breakpoint: DashboardBreakpoint): WidgetPlacement[] => {
  if (breakpoint === 'desktop') return desktop;
  const columns = DASHBOARD_COLUMNS[breakpoint];
  const placed: WidgetPlacement[] = [];
  for (const item of [...desktop].sort(byReadingOrder)) placed.push(firstFit(placed, item.id, scaleWidth(item.w, breakpoint), item.h, columns));
  return placed;
};

// 격자 하나의 배치를 화면에 쓸 수 있는 형태로 정리한다: 모르는 위젯과 중복을 버리고, 격자 밖으로 나간 값을 안으로 넣고, 겹침을 푼다.
const sanitizePlacements = (value: unknown, sizes: WidgetSizes, breakpoint: DashboardBreakpoint): WidgetPlacement[] => {
  if (!Array.isArray(value)) return [];
  const columns = DASHBOARD_COLUMNS[breakpoint];
  const seen = new Set<string>();
  let result: WidgetPlacement[] = [];
  for (const raw of value.slice(0, DASHBOARD_MAX_WIDGETS)) {
    const id = (raw as WidgetPlacement | null)?.id;
    if (typeof id !== 'string' || !Object.hasOwn(sizes, id) || seen.has(id)) continue;
    seen.add(id);
    const { x, y, w, h } = raw as WidgetPlacement;
    if (![x, y, w, h].every(Number.isInteger)) continue;
    const { minW, minH } = minSizeFor(sizes[id], breakpoint);
    result = placeWidget(result, { id, x, y, w: clamp(w, Math.min(minW, columns), columns), h: clamp(h, minH, DASHBOARD_MAX_ROWS) }, columns);
  }
  return compactLayout(result);
};

// 좁은 격자를 따로 잡아 둔 경우, 데스크톱에 있는 위젯과 같은 구성이 되도록 맞춘다(빠진 위젯은 빈자리에 넣고 남는 위젯은 뺀다).
const alignToDesktop = (custom: WidgetPlacement[], desktop: WidgetPlacement[], breakpoint: DashboardBreakpoint) => {
  const desktopIds = new Set(desktop.map((item) => item.id));
  const aligned = custom.filter((item) => desktopIds.has(item.id));
  const columns = DASHBOARD_COLUMNS[breakpoint];
  for (const item of [...desktop].sort(byReadingOrder)) {
    if (aligned.some((placed) => placed.id === item.id)) continue;
    aligned.push(firstFit(aligned, item.id, scaleWidth(item.w, breakpoint), item.h, columns));
  }
  return compactLayout(aligned);
};

// 데스크톱 배치를 바꾼 뒤, 따로 잡아 둔 좁은 격자의 위젯 구성을 데스크톱과 맞춘 배치를 돌려준다.
export const withDesktopLayout = (layout: DashboardLayout, desktop: WidgetPlacement[]): DashboardLayout => ({
  version: 2,
  desktop,
  tablet: layout.tablet ? alignToDesktop(layout.tablet, desktop, 'tablet') : null,
  mobile: layout.mobile ? alignToDesktop(layout.mobile, desktop, 'mobile') : null,
});

// 저장된 문자열을 배치로 바꾼다. sizes에 없는 위젯(설치되지 않은 모듈의 위젯)은 버린다. 읽을 수 없으면 빈 배치를 돌려준다.
export function parseDashboardLayout(raw: string | null | undefined, sizes: WidgetSizes): DashboardLayout {
  try {
    const value: unknown = JSON.parse(raw || 'null');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return EMPTY_DASHBOARD_LAYOUT;
    const source = value as Partial<Record<DashboardBreakpoint, unknown>>;
    const desktop = sanitizePlacements(source.desktop, sizes, 'desktop');
    const narrow = (breakpoint: 'tablet' | 'mobile') =>
      Array.isArray(source[breakpoint]) ? alignToDesktop(sanitizePlacements(source[breakpoint], sizes, breakpoint), desktop, breakpoint) : null;
    return { version: 2, desktop, tablet: narrow('tablet'), mobile: narrow('mobile') };
  } catch {
    return EMPTY_DASHBOARD_LAYOUT;
  }
}

// 브라우저에 남아 있는 이전 형식([{ id, colSpan }])을 새 배치로 옮긴다. 순서와 폭은 유지하고 높이는 위젯의 기본값을 쓴다.
export function parseLegacyDashboardLayout(raw: string | null | undefined, sizes: WidgetSizes): DashboardLayout {
  try {
    const value: unknown = JSON.parse(raw || '[]');
    if (!Array.isArray(value)) return EMPTY_DASHBOARD_LAYOUT;
    const desktop: WidgetPlacement[] = [];
    for (const item of value) {
      const id = typeof item === 'string' ? item : item?.id;
      if (typeof id !== 'string' || !Object.hasOwn(sizes, id) || desktop.some((placed) => placed.id === id)) continue;
      const width = Number.isInteger(item?.colSpan) ? clamp(item.colSpan, 1, 12) : sizes[id].w;
      desktop.push(firstFit(desktop, id, width, sizes[id].h, 12));
    }
    return { version: 2, desktop, tablet: null, mobile: null };
  } catch {
    return EMPTY_DASHBOARD_LAYOUT;
  }
}

// 화면에 그릴 격자별 배치. 따로 잡지 않은 격자는 데스크톱에서 만든다.
export const resolveLayout = (layout: DashboardLayout, breakpoint: DashboardBreakpoint): WidgetPlacement[] =>
  breakpoint === 'desktop' ? layout.desktop : layout[breakpoint] ?? deriveLayout(layout.desktop, breakpoint);

// 저장 요청으로 받은 문자열이 배치의 꼴인지 확인한다. 서버는 프로젝트가 추가한 위젯의 id를 모르므로 id의 존재 여부는 보지 않고 형식과 크기만 본다.
export function isDashboardLayoutShape(raw: string): boolean {
  if (raw.length > 40000) return false;
  try {
    const value = JSON.parse(raw) as Partial<DashboardLayout> | null;
    if (!value || typeof value !== 'object' || value.version !== 2) return false;
    const validList = (list: unknown, columns: number) => Array.isArray(list) && list.length <= DASHBOARD_MAX_WIDGETS && list.every((item) => {
      const { id, x, y, w, h } = (item || {}) as WidgetPlacement;
      return typeof id === 'string' && /^[A-Za-z0-9._:-]{1,80}$/.test(id)
        && [x, y, w, h].every(Number.isInteger)
        && x >= 0 && y >= 0 && w >= 1 && h >= 1 && x + w <= columns && h <= DASHBOARD_MAX_ROWS && y <= DASHBOARD_MAX_ROWS * DASHBOARD_MAX_WIDGETS;
    });
    return validList(value.desktop, 12)
      && (value.tablet === null || validList(value.tablet, 6))
      && (value.mobile === null || validList(value.mobile, 2));
  } catch {
    return false;
  }
}
