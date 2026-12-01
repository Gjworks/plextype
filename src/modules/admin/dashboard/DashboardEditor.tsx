'use client'

import { useMemo, useRef, useState, useTransition, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { motion } from 'framer-motion'
import { GripVertical, Monitor, MoveDiagonal2, Plus, RotateCcw, Save, Smartphone, Tablet, Wand2, X } from 'lucide-react'

import Bottom from '@/core/components/panel/Bottom'
import { saveDashboardLayoutAdminAction } from '@/modules/admin/actions/dashboard.action'

import type { DashboardWidgetRenderers } from './Dashboard'
import styles from './Dashboard.module.css'
import {
  DASHBOARD_COLUMNS,
  DASHBOARD_GAP,
  DASHBOARD_ROW_HEIGHT,
  LEGACY_DASHBOARD_STORAGE_KEY,
  addWidget,
  minSizeFor,
  placeWidget,
  resolveLayout,
  withDesktopLayout,
  type DashboardBreakpoint,
  type DashboardLayout,
  type WidgetPlacement,
} from './layout'

// 대시보드 배치 편집기. 아래에서 올라오는 패널 안에서 위젯을 더하고 빼고, 끌어서 옮기고, 모서리를 끌어 크기를 바꾼다.
// 고치는 동안의 배치(draft)는 대시보드가 들고 있어, 저장하지 않고 닫아도 다시 열면 이어진다. 저장해야 서버에 반영된다.
// 편집 화면에서도 실제 위젯을 놓인 크기 그대로 그려, 크기를 바꾸면 내용이 어떻게 보일지 바로 알 수 있게 한다.
// 위젯 안의 요소는 눌리지 않게 막고 그 위에 끌기 영역을 덮는다.

const breakpointTabs: { key: DashboardBreakpoint; label: string; icon: typeof Monitor; frame: string }[] = [
  { key: 'desktop', label: '데스크톱', icon: Monitor, frame: 'max-w-none' },
  { key: 'tablet', label: '태블릿', icon: Tablet, frame: 'max-w-[760px]' },
  { key: 'mobile', label: '모바일', icon: Smartphone, frame: 'max-w-[400px]' },
]

type DragState = {
  mode: 'move' | 'resize'
  startX: number
  startY: number
  origin: WidgetPlacement
  // 끌기 시작할 때의 배치. 끄는 동안은 항상 이 배치에서 다시 계산해, 지나간 자리의 위젯이 제자리로 돌아오게 한다.
  base: WidgetPlacement[]
}

const toolbarButtonClass =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-950 disabled:cursor-not-allowed disabled:opacity-40 dark:border-dark-800 dark:bg-dark-900 dark:text-dark-300 dark:hover:border-dark-700 dark:hover:text-white'

const DashboardEditor = ({
  widgets,
  saved,
  draft,
  onDraftChange,
  onSaved,
  onClose,
}: {
  widgets: DashboardWidgetRenderers
  saved: DashboardLayout
  draft: DashboardLayout
  onDraftChange: (layout: DashboardLayout) => void
  onSaved: (layout: DashboardLayout) => void
  onClose: () => void
}) => {
  const [breakpoint, setBreakpoint] = useState<DashboardBreakpoint>('desktop')
  const [activeId, setActiveId] = useState<string | null>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [isSaving, startSaving] = useTransition()
  const gridRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)

  const columns = DASHBOARD_COLUMNS[breakpoint]
  const items = useMemo(() => resolveLayout(draft, breakpoint), [draft, breakpoint])
  const available = useMemo(
    () => Object.entries(widgets).filter(([id]) => !draft.desktop.some((item) => item.id === id)),
    [widgets, draft.desktop],
  )
  const isDirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const isCustomNarrow = breakpoint !== 'desktop' && draft[breakpoint] !== null
  const rows = Math.max(6, ...items.map((item) => item.y + item.h)) + 2

  const change = (next: DashboardLayout) => {
    setMessage(null)
    onDraftChange(next)
  }

  // 지금 보고 있는 격자의 배치를 바꾼다. 데스크톱을 바꾸면 따로 잡아 둔 좁은 격자의 위젯 구성도 함께 맞춘다.
  const applyItems = (next: WidgetPlacement[]) => {
    change(breakpoint === 'desktop' ? withDesktopLayout(draft, next) : { ...draft, [breakpoint]: next })
  }

  const add = (id: string) => {
    const desktop = addWidget(draft.desktop, id, widgets[id].size, 'desktop')
    change(withDesktopLayout(draft, desktop))
  }

  const remove = (id: string) => {
    change(withDesktopLayout(draft, draft.desktop.filter((item) => item.id !== id)))
  }

  const startDrag = (event: ReactPointerEvent<HTMLElement>, item: WidgetPlacement, mode: DragState['mode']) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { mode, startX: event.clientX, startY: event.clientY, origin: item, base: items }
    setActiveId(item.id)
  }

  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current
    const grid = gridRef.current
    if (!drag || !grid) return
    // 끈 거리를 칸·줄 수로 바꾼다. 한 칸의 폭은 격자 폭에서 간격을 뺀 나머지를 칸 수로 나눈 값이다.
    const columnWidth = (grid.getBoundingClientRect().width - DASHBOARD_GAP * (columns - 1)) / columns
    const dx = Math.round((event.clientX - drag.startX) / (columnWidth + DASHBOARD_GAP))
    const dy = Math.round((event.clientY - drag.startY) / (DASHBOARD_ROW_HEIGHT + DASHBOARD_GAP))
    const { origin } = drag
    const { minW, minH } = minSizeFor(widgets[origin.id]?.size, breakpoint)
    const next = drag.mode === 'move'
      ? { ...origin, x: Math.min(Math.max(origin.x + dx, 0), columns - origin.w), y: Math.max(origin.y + dy, 0) }
      : { ...origin, w: Math.min(Math.max(origin.w + dx, Math.min(minW, columns)), columns - origin.x), h: Math.max(origin.h + dy, minH) }
    const current = items.find((item) => item.id === origin.id)
    if (current && current.x === next.x && current.y === next.y && current.w === next.w && current.h === next.h) return
    applyItems(placeWidget(drag.base, next, columns))
  }

  const endDrag = () => {
    dragRef.current = null
    setActiveId(null)
  }

  const save = () => {
    startSaving(async () => {
      const result = await saveDashboardLayoutAdminAction(JSON.stringify(draft))
      if (!result.success) {
        setMessage({ type: 'error', text: result.message })
        return
      }
      // 서버에 저장했으니 이 브라우저에 남아 있던 이전 형식의 배치는 지운다.
      try {
        window.localStorage.removeItem(LEGACY_DASHBOARD_STORAGE_KEY)
      } catch {
        // 저장소를 쓸 수 없는 브라우저에서는 지울 것이 없다.
      }
      onSaved(draft)
      setMessage({ type: 'success', text: result.message })
    })
  }

  return (
    <Bottom onClose={onClose} dragToClose={false}>
      <div className="mx-auto max-w-screen-2xl px-4 pb-24">
        <div className="mb-5 flex flex-col gap-4 border-b border-gray-100 pb-5 dark:border-dark-800 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="text-[10px] font-medium uppercase tracking-widest text-gray-400">Dashboard</div>
            <h2 className="mt-2 text-2xl font-semibold tracking-normal text-gray-950 dark:text-dark-100">대시보드 배치</h2>
            <p className="mt-2 text-sm text-gray-400">
              위젯을 끌어 옮기고, 오른쪽 아래 모서리를 끌어 크기를 바꿉니다. 저장해야 대시보드에 반영됩니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {message && (
              <span role={message.type === 'error' ? 'alert' : 'status'} className={`text-xs font-medium ${message.type === 'success' ? 'text-emerald-600 dark:text-emerald-300' : 'text-red-600 dark:text-red-300'}`}>
                {message.text}
              </span>
            )}
            {!message && isDirty && <span className="text-xs text-amber-600 dark:text-amber-200">저장하지 않은 변경이 있습니다.</span>}
            <button type="button" className={toolbarButtonClass} onClick={() => change(saved)} disabled={!isDirty || isSaving}>
              <RotateCcw size={14} />
              되돌리기
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!isDirty || isSaving}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-gray-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-primary-600 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-white dark:text-dark-950 dark:hover:bg-primary-300"
            >
              <Save size={14} />
              {isSaving ? '저장 중' : '저장'}
            </button>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="lg:sticky lg:top-0 lg:self-start">
            <div className="rounded-xl border border-gray-200 bg-white dark:border-dark-800 dark:bg-dark-900">
              <div className="border-b border-gray-100 px-4 py-3 dark:border-dark-800">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-dark-100">위젯</h3>
                <p className="mt-1 text-xs leading-5 text-gray-400 dark:text-dark-500">누르면 빈자리에 놓입니다.</p>
              </div>
              {available.length === 0 ? (
                <p className="p-4 text-xs leading-5 text-gray-400 dark:text-dark-500">모든 위젯을 배치했습니다.</p>
              ) : (
                <ul className="max-h-[420px] divide-y divide-gray-100 overflow-y-auto dark:divide-dark-800">
                  {available.map(([id, widget]) => (
                    <li key={id}>
                      <button
                        type="button"
                        onClick={() => add(id)}
                        className="group flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-dark-800/60"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400 dark:text-dark-500">{widget.eyebrow}</span>
                          <span className="mt-1 block text-sm font-medium text-gray-900 dark:text-dark-100">{widget.title}</span>
                          {widget.description && <span className="mt-1 block text-xs leading-5 text-gray-400 dark:text-dark-400">{widget.description}</span>}
                        </span>
                        <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-200 text-gray-400 transition-colors group-hover:border-primary-500 group-hover:bg-primary-500 group-hover:text-white dark:border-dark-700 dark:text-dark-400">
                          <Plus size={14} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>

          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-gray-200 bg-white p-1 dark:border-dark-800 dark:bg-dark-900" role="tablist" aria-label="화면 크기">
                {breakpointTabs.map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={breakpoint === key}
                    onClick={() => setBreakpoint(key)}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                      breakpoint === key
                        ? 'bg-gray-950 text-white dark:bg-white dark:text-dark-950'
                        : 'text-gray-500 hover:text-gray-950 dark:text-dark-400 dark:hover:text-white'
                    }`}
                  >
                    <Icon size={14} />
                    {label}
                  </button>
                ))}
              </div>
              {breakpoint !== 'desktop' && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-gray-400 dark:text-dark-500">
                    {isCustomNarrow ? '이 화면 크기의 배치를 따로 잡았습니다.' : '데스크톱 배치에서 자동으로 만든 배치입니다. 옮기면 따로 저장됩니다.'}
                  </span>
                  <button type="button" className={toolbarButtonClass} onClick={() => change({ ...draft, [breakpoint]: null })} disabled={!isCustomNarrow}>
                    <Wand2 size={14} />
                    자동 배치로
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-4 dark:border-dark-700 dark:bg-dark-900/60">
              <div className={`mx-auto ${breakpointTabs.find((tab) => tab.key === breakpoint)?.frame}`}>
                {items.length === 0 ? (
                  <div className="flex min-h-[320px] items-center justify-center text-center text-sm leading-6 text-gray-400 dark:text-dark-500">
                    놓인 위젯이 없습니다. 위젯 목록에서 골라 추가하세요.
                  </div>
                ) : (
                  <div
                    ref={gridRef}
                    className={`${styles.grid} ${breakpoint === 'desktop' ? styles.desktop : breakpoint === 'tablet' ? styles.tablet : ''} select-none`}
                    style={{ gridTemplateRows: `repeat(${rows}, ${DASHBOARD_ROW_HEIGHT}px)` }}
                  >
                    {items.map((item) => {
                      const widget = widgets[item.id]
                      const active = activeId === item.id
                      const WidgetComponent = widget?.Component ?? (() => null)
                      // 편집기는 고른 격자 하나만 그리므로 세 격자의 변수에 같은 값을 넣는다.
                      const style = Object.fromEntries(
                        ['d', 't', 'm'].flatMap((prefix) => [
                          [`--${prefix}-x`, item.x + 1],
                          [`--${prefix}-y`, item.y + 1],
                          [`--${prefix}-w`, item.w],
                          [`--${prefix}-h`, item.h],
                        ]),
                      ) as CSSProperties

                      return (
                        <motion.div
                          key={item.id}
                          layout
                          transition={{ duration: 0.16, ease: 'easeOut' }}
                          style={style}
                          className={`${styles.item} group relative touch-none rounded-xl ${active ? 'z-10' : ''}`}
                        >
                          {/* 실제 위젯을 그 크기 그대로 보여 준다. 위젯 안의 링크와 버튼이 끌기와 부딪히지 않게 눌리지 않도록 막는다. */}
                          <div aria-hidden="true" className="pointer-events-none h-full">
                            {widget?.bare ? (
                              <div className="h-full overflow-hidden rounded-xl [&>*]:min-h-full">
                                <WidgetComponent />
                              </div>
                            ) : (
                              <section className="flex h-full flex-col gap-6 overflow-hidden rounded-xl border border-gray-200 bg-white p-6 dark:border-dark-800 dark:bg-dark-950">
                                <div className="shrink-0">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gray-400 dark:text-dark-500">{widget?.eyebrow}</p>
                                  <h2 className="mt-2 text-sm font-semibold text-gray-900 dark:text-dark-100">{widget?.title}</h2>
                                </div>
                                <div className="min-h-0 flex-1 overflow-hidden">
                                  <WidgetComponent />
                                </div>
                              </section>
                            )}
                          </div>

                          {/* 위젯 전체를 덮는 끌기 영역. 마우스를 올리거나 끄는 동안 테두리로 잡힌 범위를 보여 준다. */}
                          <div
                            role="button"
                            tabIndex={-1}
                            aria-label={`${widget?.title} 옮기기`}
                            onPointerDown={(event) => startDrag(event, item, 'move')}
                            onPointerMove={moveDrag}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                            className={`absolute inset-0 rounded-xl border-2 transition-colors ${
                              active
                                ? 'cursor-grabbing border-primary-500 bg-primary-500/[0.04] ring-4 ring-primary-500/10'
                                : 'cursor-grab border-transparent hover:border-primary-500/50 hover:bg-primary-500/[0.03]'
                            }`}
                          />

                          <div className={`pointer-events-none absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-gray-950/85 py-1 pl-2 pr-3 text-[11px] font-medium text-white transition-opacity dark:bg-white/90 dark:text-dark-950 ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                            <GripVertical size={12} />
                            <span className="max-w-[160px] truncate">{widget?.title}</span>
                          </div>
                          <button
                            type="button"
                            aria-label={`${widget?.title} 빼기`}
                            onClick={() => remove(item.id)}
                            className={`absolute right-2 top-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-gray-950/85 text-white transition-all hover:bg-red-600 dark:bg-white/90 dark:text-dark-950 dark:hover:bg-red-500 dark:hover:text-white ${active ? 'opacity-0' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
                          >
                            <X size={14} />
                          </button>
                          <div
                            role="separator"
                            aria-label={`${widget?.title} 크기 바꾸기`}
                            onPointerDown={(event) => startDrag(event, item, 'resize')}
                            onPointerMove={moveDrag}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                            className={`absolute bottom-1 right-1 flex h-7 w-7 cursor-nwse-resize touch-none items-center justify-center rounded-full bg-gray-950/85 text-white transition-opacity hover:bg-primary-500 dark:bg-white/90 dark:text-dark-950 ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                          >
                            <MoveDiagonal2 size={13} />
                          </div>
                        </motion.div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Bottom>
  )
}

export default DashboardEditor
