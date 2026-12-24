'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useApp } from '@/components/app';
import { ErrorBox } from '@/components/ui';
const tabs: [string, string, string][] = [['/security', 'لوحة الأمن', 'security.read'], ['/security/guards', 'إدارة الحراس', 'security.read'], ['/security/gates', 'إدارة البوابات', 'security.read'], ['/security/shifts', 'المناوبات', 'security.read'], ['/security/passes', 'التصاريح والموافقات', 'security.read'], ['/security/log', 'سجل الدخول والخروج', 'security.read'], ['/security/visitors', 'الزوار والمركبات', 'security.read'], ['/security/houses', 'المنازل', 'security.read'], ['/security/operations', 'التعليمات والعمليات', 'security.read'], ['/security/reports', 'التقارير', 'security.reports|security.manage'], ['/security/policy', 'سياسة الزيارات', 'security.manage']];
export default function L({ children }: { children: ReactNode }) {
  const path = usePathname(), { can } = useApp(), mine = tabs.filter((t) => can(t[2])), cur = [...tabs].reverse().find(([h]) => (h === '/security' ? path === h : path.startsWith(h))) ?? tabs[0]!;
  return <><nav aria-label="أقسام الأمن" className="no-print mb-6 flex flex-wrap gap-x-1 border-b border-line">{mine.map(([h, t]) => <Link key={h} href={h} aria-current={cur[0] === h ? 'page' : undefined} className={`whitespace-nowrap border-b-2 px-3 py-2.5 font-medium ${cur[0] === h ? 'border-gold text-navy' : 'border-transparent text-muted hover:text-navy'}`}>{t}</Link>)}</nav>{can(cur[2]) ? children : <ErrorBox message="لا تملك صلاحية لهذا القسم." />}</>;
}
