'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { errorMessage, num, type SecurityDashboard } from '@alghadeer/shared';
import { useApp } from '@/components/app';
import { Bars, Stat } from '@/components/services';
import { Card, ErrorBox, PageHead, Skeleton } from '@/components/ui';
import { rpc } from '@/lib/supabase';
export default function Dashboard() {
  const { project } = useApp(), q = useQuery({ queryKey: ['sec-dash', project.id], refetchInterval: 30_000, queryFn: () => rpc<SecurityDashboard>('security_dashboard', { p_project: project.id }) }), d = q.data;
  return <><PageHead title="لوحة الأمن" sub="الأرقام من سجل البوابات" />{q.error ? <ErrorBox message={errorMessage(q.error)} retry={() => q.refetch()} /> : !d ? <Skeleton h={460} /> : <div className="grid gap-5">
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Stat label="زوار اليوم" value={num(d.visitors_today)} sub={`${d.entries_today} دخول، ${d.exits_today} خروج`} /><Stat label="داخل المجمع الآن" value={num(d.inside_now)} sub={<Link className="underline" href="/security/log">حسب السجلات</Link>} /><Stat label="زوار هذا الشهر" value={num(d.visitors_month)} /><Stat label="متوسط مدة الزيارة" value={d.avg_minutes ? `${num(d.avg_minutes)} دقيقة` : '—'} sub="خلال الشهر" />
      <Stat label="تصاريح مرفوضة" value={num(d.denied_month)} sub="محاولات مرفوضة هذا الشهر" bad={d.denied_month > 0} /><Stat label="الحراس النشطون" value={num(d.active_guards)} sub={`${d.on_shift} في المناوبة الآن`} /><Stat label="البوابات العاملة" value={num(d.open_gates)} /><Stat label="بلاغات أمنية مفتوحة" value={num(d.open_incidents)} sub={<Link className="underline" href="/security/operations">عرض البلاغات</Link>} bad={d.open_incidents > 0} /></div>
    <div className="grid gap-5 xl:grid-cols-2"><Card title="أكثر البوابات استخداماً هذا الشهر"><Bars items={d.by_gate.map((g) => ({ name: g.name, value: g.total }))} unit="عملية" /></Card><Card title="بانتظار إجراء"><ul className="divide-y divide-line"><li className="flex justify-between py-3"><Link className="underline" href="/security/passes">طلبات دخول بانتظار موافقة الساكن</Link><b className="n">{d.pending_approvals}</b></li><li className="flex justify-between py-3"><Link className="underline" href="/security/passes">تصاريح تنتظر مراجعة الإدارة</Link><b className="n">{d.pending_passes}</b></li></ul></Card></div></div>}</>;
}
