'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { denyReason, errorMessage, isoDate, securityReports, visitType, type SecurityReport } from '@alghadeer/shared';
import { useApp } from '@/components/app';
import { Bars } from '@/components/services';
import { Card, ErrorBox, Input, PageHead, Select, Skeleton } from '@/components/ui';
import { rpc } from '@/lib/supabase';
export default function Reports() {
  const { project } = useApp(), [from, setFrom] = useState(() => isoDate(new Date(Date.now() - 29 * 864e5))), [to, setTo] = useState(() => isoDate()), [rep, setRep] = useState('sec_daily');
  const q = useQuery({ queryKey: ['sec-report', project.id, from, to], queryFn: () => rpc<SecurityReport>('get_security_report', { p_project: project.id, p_from: from, p_to: to }) }), d = q.data, qs = new URLSearchParams({ project: project.id, report: rep, from, to });
  return <><PageHead title="تقارير الأمن"><Input type="date" aria-label="من" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="!w-auto" /><Input type="date" aria-label="إلى" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} className="!w-auto" /></PageHead>
    <Card className="mb-5"><div className="flex flex-wrap items-center gap-3"><b>تصدير</b><Select aria-label="التقرير" className="!w-auto" value={rep} onChange={(e) => setRep(e.target.value)}>{Object.entries(securityReports).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select><a className="rounded-lg bg-navy px-4 py-2.5 font-semibold text-white" href={`/api/export?${qs}`}>تنزيل Excel</a><a className="rounded-lg border border-line px-4 py-2.5 font-semibold" target="_blank" rel="noopener" href={`/print/report?${qs}`}>طباعة أو PDF</a></div></Card>
    {q.error ? <ErrorBox message={errorMessage(q.error)} retry={() => q.refetch()} /> : !d ? <Skeleton h={420} /> : <div className="grid gap-5 xl:grid-cols-2"><Card title="الزوار حسب اليوم"><Bars items={d.daily.slice(-14).map((r) => ({ name: r.day, value: r.visitors, sub: `دخول ${r.entries}، خروج ${r.exits}، رفض ${r.denied}` }))} unit="زائر" /></Card><Card title="استعمال البوابات"><Bars items={d.gates.map((g) => ({ name: g.name, value: g.entries + g.exits }))} unit="عملية" /></Card><Card title="أنواع الزيارة"><Bars items={d.types.map((t) => ({ name: visitType[t.type] ?? t.type, value: t.total }))} unit="دخول" /></Card><Card title="أسباب الرفض"><Bars items={d.denials.map((x) => ({ name: denyReason[x.reason] ?? x.reason, value: x.total }))} unit="محاولة" empty="لا رفض في هذه الفترة." /></Card></div>}</>;
}
