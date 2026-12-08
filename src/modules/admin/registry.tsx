import { FileText, LayoutGrid, Map, Settings } from "lucide-react";

import { defineAdminLayout, defineModule } from "@/core/registry/define";
import AdminDashboard from "@/layouts/admin/default/Dashboard";
import AdminLayout from "@/layouts/admin/default/AdminLayout";

export const adminModule = defineModule({
  key: "admin",
  label: "관리자",
  description:
    "관리자 대시보드, 콘텐츠 관리, 사이트 관리, 설정 메뉴를 제공합니다.",
  admin: {
    menu: [
      {
        id: "dashboard",
        href: "/admin",
        icon: <LayoutGrid size={18} />,
        label: "Dashboard",
        order: 10,
      },
      {
        id: "content",
        icon: <FileText size={18} />,
        label: "콘텐츠 관리",
        order: 40,
        items: [
          { label: "신고 관리", href: "/admin/content/reports", order: 40 },
        ],
      },
      {
        id: "site",
        icon: <Map size={18} />,
        label: "사이트 관리",
        order: 50,
        items: [
          { label: "사이트맵", href: "/admin/site/sitemap" },
          { label: "대시보드 구성", href: "/admin/site/dashboard" },
          { label: "감사 로그", href: "/admin/site/audit" },
          { label: "작업 큐", href: "/admin/site/jobs" },
        ],
      },
      {
        id: "settings",
        icon: <Settings size={18} />,
        label: "Settings",
        order: 9999,
        items: [
          { label: "사이트 기본정보", href: "/admin/settings", order: 10 },
          { label: "SEO 기본설정", href: "/admin/settings/seo", order: 20 },
          { label: "통합검색 설정", href: "/admin/settings/search", order: 30 },
          { label: "메일 설정", href: "/admin/settings/mail", order: 70 },
          { label: "확장 설정", href: "/admin/settings/extensions", order: 90 },
        ],
      },
    ],
    breadcrumbs: {
      content: {
        reports: "REPORTS",
      },
      site: {
        sitemap: "SITEMAP",
        dashboard: "DASHBOARD",
        audit: "AUDIT",
        jobs: "JOBS",
      },
      settings: {
        index: "GENERAL",
        seo: "SEO",
        search: "SEARCH",
        mail: "MAIL",
        extensions: "EXTENSIONS",
        advanced: "ADVANCED",
      },
    },
  },
  adminLayouts: [
    defineAdminLayout({
      key: "default",
      label: "기본 관리자",
      description:
        "Plextype 배포판에 포함되는 안정적인 기본 관리자 화면입니다.",
      component: AdminLayout,
      dashboard: AdminDashboard,
    }),
  ],
});
