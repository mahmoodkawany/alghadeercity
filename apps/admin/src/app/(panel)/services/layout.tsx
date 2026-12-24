'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useApp } from '@/components/app';
import { ErrorBox } from '@/components/ui';
const tabs: [string, string, string][] = [['/services', 'المؤشرات', 'services.reports|services.manage'], ['/services/requests', 'الطلبات والبلاغات', 'services.read|services.execute'], ['/services/visits', 'المواعيد والزيارات', 'services.read|services.execute'], ['/services/costs', 'التكاليف والدفعات', 'services.quote|payments.read'], ['/services/warranties', 'الضمان والسكان', 'services.read'], ['/services/utilities', 'الكهرباء والماء', 'utilities.read'], ['/services/community', 'الزوار والمركبات', 'services.read'], ['/services/feedback', 'الشكاوى والتقييمات', 'services.read'], ['/services/teams', 'الفرق والفنيون', 'services.read'], ['/services/catalog', 'الخدمات والتنبيهات', 'services.read'], ['/services/reports', 'التقارير', 'services.reports']];
export default function L({ children }: { children: ReactNode }) {
  const path = usePathname(), router = useRouter(), { can } = useApp(), mine = tabs.filter((t) => can(t[2])), cur = [...tabs].reverse().find(([h]) => (h === '/services' ? path === h : path.startsWith(h))) ?? (path.startsWith('/services/property/') ? tabs[4]! : tabs[0]!), ok = can(cur[2]), first = mine[0]?.[0];
  useEffect(() => { if (!ok && path === '/services' && first) router.replace(first); }, [ok, path, first, router]);
  return <><nav aria-label="أقسام خدمات ما بعد البيع" className="no-print mb-6 flex flex-wrap gap-x-1 border-b border-line">{mine.map(([h, t]) => <Link key={h} href={h} aria-current={cur[0] === h ? 'page' : undefined} className={`whitespace-nowrap border-b-2 px-3 py-2.5 font-medium ${cur[0] === h ? 'border-gold text-navy' : 'border-transparent text-muted hover:text-navy'}`}>{t}</Link>)}</nav>{ok ? children : path === '/services' && first ? null : <ErrorBox message="لا تملك صلاحية لهذا القسم." />}</>;
}
