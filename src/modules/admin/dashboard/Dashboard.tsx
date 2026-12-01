'use client'

import { useEffect, useMemo, useState, type ComponentType, type CSSProperties } from 'react'
import dynamic from 'next/dynamic'
import { motion } from 'framer-motion'
import { LayoutPanelTop, SlidersHorizontal } from 'lucide-react'

import Button from '@/core/components/button/Button'
import { getDashboardLayoutAdminAction } from '@/modules/admin/actions/dashboard.action'

import styles from './Dashboard.module.css'
import {
  DASHBOARD_BREAKPOINTS,
  EMPTY_DASHBOARD_LAYOUT,
  LEGACY_DASHBOARD_STORAGE_KEY,
  parseDashboardLayout,
  parseLegacyDashboardLayout,
  resolveLayout,
  type DashboardLayout,
  type WidgetSize,
} from './layout'

// 대시보드에 놓을 수 있는 위젯 하나의 정의.
// - bare: 위젯이 자기 카드(테두리·배경·제목)를 직접 그리면 true. false면 대시보드가 eyebrow·title이 있는 카드로 감싼다.
// - size: 처음 놓일 때의 크기와 줄일 수 있는 최소 크기(데스크톱 12칸 격자 기준, layout.ts의 WidgetSize).
// 위젯은 놓인 칸의 크기에 맞춰 그려지고, 내용이 칸보다 길면 칸 안에서 스크롤된다.
export type DashboardWidgetRenderer = {
  eyebrow: string
  title: string
  description?: string
  Component: ComponentType
  bare: boolean
  size: WidgetSize
}
export type DashboardWidgetRenderers = Record<string, DashboardWidgetRenderer>
const noAdditionalWidgets: DashboardWidgetRenderers = {}

export const WidgetLoader = () => (
  <div className="space-y-4">
    {Array.from({ length: 4 }).map((_, index) => (
      <div key={index} className="h-4 animate-pulse rounded bg-gray-100 dark:bg-dark-800" />
    ))}
  </div>
)

const CardLoader = () => (
  <section className="h-full rounded-xl border border-gray-200 bg-white p-8 dark:border-dark-800 dark:bg-dark-900">
    <WidgetLoader />
  </section>
)

const DashboardEditor = dynamic(() => import('./DashboardEditor'), { ssr: false })

const coreWidgets: DashboardWidgetRenderers = {
  'admin.flow': {
    eyebrow: 'System',
    title: 'System Flow',
    description: '요청이 서버와 DB를 거치는 흐름을 보여줍니다.',
    Component: dynamic(() => import('@/modules/admin/widgets/systemFlow'), { ssr: false, loading: CardLoader }),
    bare: true,
    size: { w: 8, h: 6, minW: 4, minH: 4 },
  },
  'posts.documents': {
    eyebrow: 'Posts',
    title: 'Recent Documents',
    description: '최근에 올라온 게시글 목록입니다.',
    Component: dynamic(() => import('@/modules/posts/admin/widgets/documentList'), { ssr: false, loading: WidgetLoader }),
    bare: false,
    size: { w: 6, h: 7, minW: 3, minH: 4 },
  },
  'posts.comments': {
    eyebrow: 'Posts',
    title: 'Recent Comments',
    description: '최근에 달린 댓글 목록입니다.',
    Component: dynamic(() => import('@/modules/posts/admin/widgets/commentList'), { ssr: false, loading: WidgetLoader }),
    bare: false,
    size: { w: 6, h: 7, minW: 3, minH: 4 },
  },
  'user.sessions': {
    eyebrow: 'User',
    title: 'Live sessions',
    description: '지금 접속해 있는 회원 수를 보여줍니다.',
    Component: dynamic(() => import('@/modules/user/admin/widgets/activeUser'), { ssr: false, loading: CardLoader }),
    bare: true,
    size: { w: 4, h: 6, minW: 3, minH: 3 },
  },
  'admin.system': {
    eyebrow: 'System',
    title: 'System Stack',
    description: '서버 런타임과 주요 패키지 상태를 보여줍니다.',
    Component: dynamic(() => import('@/modules/admin/widgets/system'), { ssr: false, loading: CardLoader }),
    bare: true,
    size: { w: 4, h: 6, minW: 3, minH: 3 },
  },
}

// 주소에 ?dashboard=edit가 있으면 편집기를 연 채로 시작한다(사이트 관리 메뉴의 "대시보드 구성"이 이 주소로 온다).
const EDIT_QUERY = 'dashboard=edit'

const Dashboard = ({ additionalWidgets = noAdditionalWidgets }: { additionalWidgets?: DashboardWidgetRenderers }) => {
  const widgets = useMemo(() => ({ ...coreWidgets, ...additionalWidgets }), [additionalWidgets])
  const sizes = useMemo(() => Object.fromEntries(Object.entries(widgets).map(([id, widget]) => [id, widget.size])), [widgets])
  const [layout, setLayout] = useState<DashboardLayout | null>(null)
  // 편집기에서 고치던 배치. 편집기를 닫아도 남겨 두어, 저장하지 않고 닫았다가 다시 열면 이어서 고칠 수 있다.
  const [draft, setDraft] = useState<DashboardLayout | null>(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let cancelled = false
    void getDashboardLayoutAdminAction().then((result) => {
      if (cancelled) return
      if (result.data) {
        setLayout(parseDashboardLayout(result.data, sizes))
        return
      }
      // 서버에 저장된 배치가 없으면 이 브라우저에 남아 있는 이전 형식의 배치를 보여 준다. 편집기에서 저장하면 서버로 옮겨진다.
      let legacy: string | null = null
      try {
        legacy = window.localStorage.getItem(LEGACY_DASHBOARD_STORAGE_KEY)
      } catch {
        legacy = null
      }
      setLayout(legacy ? parseLegacyDashboardLayout(legacy, sizes) : EMPTY_DASHBOARD_LAYOUT)
    })
    if (window.location.search.includes(EDIT_QUERY)) setEditing(true)
    return () => {
      cancelled = true
    }
  }, [sizes])

  const placements = useMemo(() => {
    if (!layout) return []
    const byBreakpoint = DASHBOARD_BREAKPOINTS.map((breakpoint) => new Map(resolveLayout(layout, breakpoint).map((item) => [item.id, item])))
    return layout.desktop.flatMap((item) => {
      const [desktop, tablet, mobile] = byBreakpoint.map((items) => items.get(item.id))
      if (!desktop || !tablet || !mobile || !widgets[item.id]) return []
      const style = {
        '--d-x': desktop.x + 1, '--d-y': desktop.y + 1, '--d-w': desktop.w, '--d-h': desktop.h,
        '--t-x': tablet.x + 1, '--t-y': tablet.y + 1, '--t-w': tablet.w, '--t-h': tablet.h,
        '--m-x': mobile.x + 1, '--m-y': mobile.y + 1, '--m-w': mobile.w, '--m-h': mobile.h,
      } as CSSProperties
      return [{ id: item.id, widget: widgets[item.id], style }]
    })
  }, [layout, widgets])

  const closeEditor = () => {
    setEditing(false)
    if (window.location.search.includes(EDIT_QUERY)) window.history.replaceState(null, '', window.location.pathname)
  }

  return (
    <div className="mx-auto max-w-screen-2xl">
      {layout && placements.length > 0 && (
        <div className="mb-4 flex justify-end">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium text-gray-600 transition-colors hover:border-gray-300 hover:text-gray-950 dark:border-dark-800 dark:bg-dark-900 dark:text-dark-300 dark:hover:border-dark-700 dark:hover:text-white"
          >
            <SlidersHorizontal size={14} />
            배치 편집
          </button>
        </div>
      )}

      {!layout ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-64 animate-pulse rounded-xl border border-gray-200 bg-white dark:border-dark-800 dark:bg-dark-900" />
          ))}
        </div>
      ) : placements.length === 0 ? (
        <EmptyDashboard onConfigure={() => setEditing(true)} />
      ) : (
        <div className={styles.frame}>
          <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} className={`${styles.grid} ${styles.auto}`}>
            {placements.map(({ id, widget, style }) => {
              const WidgetComponent = widget.Component

              return widget.bare ? (
                <div key={id} style={style} className={`${styles.item} overflow-auto rounded-xl [&>*]:min-h-full`}>
                  <WidgetComponent />
                </div>
              ) : (
                <section
                  key={id}
                  style={style}
                  className={`${styles.item} flex flex-col gap-6 overflow-hidden rounded-xl border border-gray-200 bg-white p-6 dark:border-dark-800 dark:bg-dark-950`}
                >
                  <div className="shrink-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-gray-400 dark:text-dark-500">{widget.eyebrow}</p>
                    <h2 className="mt-2 text-sm font-semibold text-gray-900 dark:text-dark-100">{widget.title}</h2>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto">
                    <WidgetComponent />
                  </div>
                </section>
              )
            })}
          </motion.div>
        </div>
      )}

      {editing && layout && (
        <DashboardEditor
          widgets={widgets}
          saved={layout}
          draft={draft ?? layout}
          onDraftChange={setDraft}
          onSaved={(next) => {
            setLayout(next)
            setDraft(null)
          }}
          onClose={closeEditor}
        />
      )}
    </div>
  )
}

const EmptyDashboard = ({ onConfigure }: { onConfigure: () => void }) => (
  <motion.section
    initial={{ opacity: 0, y: 18 }}
    animate={{ opacity: 1, y: 0 }}
    className="flex min-h-[520px] items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-gray-50 px-6 py-16 dark:border-dark-700 dark:bg-dark-900"
  >
    <div className="flex max-w-md flex-col items-center text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-gray-500 dark:bg-dark-800 dark:text-dark-300">
        <LayoutPanelTop size={26} />
      </div>
      <p className="mt-7 text-[11px] font-bold uppercase tracking-[0.24em] text-gray-400 dark:text-dark-500">
        Dashboard
      </p>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight text-gray-900 dark:text-dark-50">
        위젯을 배치하세요.
      </h1>
      <p className="mt-3 text-sm leading-6 text-gray-500 dark:text-dark-400">
        필요한 위젯을 골라 원하는 자리와 크기로 놓을 수 있습니다. 화면 크기별 배치도 따로 잡을 수 있습니다.
      </p>
      <Button
        type="button"
        fullWidth={false}
        icon={<SlidersHorizontal size={16} />}
        onClick={onConfigure}
        className="mt-8 h-12 !border-primary-600 !bg-primary-600 px-5 text-sm font-semibold !text-white hover:!border-primary-500 hover:!bg-primary-500 hover:!text-white dark:!border-primary-400 dark:!bg-primary-400 dark:!text-gray-950 dark:hover:!border-primary-300 dark:hover:!bg-primary-300 dark:hover:!text-gray-950"
      >
        위젯 배치하기
      </Button>
    </div>
  </motion.section>
)

export default Dashboard
