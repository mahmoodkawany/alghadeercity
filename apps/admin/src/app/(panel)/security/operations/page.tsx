'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { dateTimeAr, incidentKind, securityAction, type Gate } from '@alghadeer/shared';
import { useAction, useApp } from '@/components/app';
import { ServerTable } from '@/components/table';
import { Button, Card, Dialog, Empty, Form, PageHead, Skeleton } from '@/components/ui';
import { rpc, supabase } from '@/lib/supabase';
interface Incident { id: string; kind: string; note: string; status: string; resolution: string | null; created_at: string }
interface Op { id: number; created_at: string; actor_label: string; action: string; target_label: string | null; reason: string | null; result: string }
interface Note { id: string; title: string; body: string; recipients: number; created_at: string }
export default function Operations() {
  const { project, can } = useApp(), run = useAction(), manage = can('security.manage'), [res, setRes] = useState<Incident | null>(null), [k, setK] = useState(0);
  const gates = useQuery({ queryKey: ['gates', project.id], queryFn: async () => ((await supabase.from('v_gates').select('*').eq('project_id', project.id).order('number')).data ?? []) as Gate[] });
  const ops = useQuery({ queryKey: ['sec-ops', project.id], queryFn: () => rpc<Op[]>('security_operations', { p_project: project.id, p_limit: 100 }) });
  return <><PageHead title="التعليمات والعمليات" />{manage && <Card title="تعليمات للحراس" className="mb-5"><Form key={k} fields={[{ name: 'gate', label: 'إلى', type: 'select', optional: true, options: (gates.data ?? []).map((g) => [g.id, g.name]), hint: 'اترك الخيار فارغاً لكل الحراس.' }, { name: 'title', label: 'العنوان' }, { name: 'body', label: 'النص', type: 'textarea' }]} submit="إرسال التعليمات" onSubmit={async (v) => { if (await run(() => rpc('send_guard_instruction', { p_project: project.id, p_gate: v.gate || null, p_title: v.title, p_body: v.body }), 'أُرسلت التعليمات')) setK(k + 1); }} /></Card>}
    <Card title="التعليمات المرسلة" className="mb-5"><ServerTable<Note> view="security_notifications" order="-created_at" size={5} empty="لم تُرسل تعليمات بعد." columns={[{ key: 'title', label: 'العنوان' }, { key: 'body', label: 'النص' }, { key: 'recipients', label: 'المستلمون' }, { key: 'created_at', label: 'الوقت', cell: (n) => dateTimeAr(n.created_at) }]} /></Card>
    <Card title="بلاغات الحراس" className="mb-5"><ServerTable<Incident> view="security_incidents" order="-created_at" size={8} empty="لا بلاغات." columns={[{ key: 'kind', label: 'النوع', cell: (i) => incidentKind[i.kind] }, { key: 'note', label: 'التفاصيل' }, { key: 'created_at', label: 'الوقت', sort: true, cell: (i) => dateTimeAr(i.created_at) }, { key: 'status', label: 'الحالة', cell: (i) => (i.status === 'open' ? <b className="text-bad">مفتوح</b> : `عولج: ${i.resolution}`) }, { key: 'id', label: 'الإجراء', cell: (i) => manage && i.status === 'open' && <Button small onClick={() => setRes(i)}>معالجة</Button> }]} /></Card>
    <Card title="سجل عمليات الحراس والأمن">{!ops.data ? <Skeleton h={200} /> : !ops.data.length ? <Empty>لا عمليات بعد.</Empty> : <ul className="max-h-[480px] divide-y divide-line overflow-auto">{ops.data.map((o) => <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5"><span><b>{securityAction[o.action] ?? o.action}</b>{o.target_label && ` — ${o.target_label}`}{o.result !== 'success' && <span className="text-bad"> (مرفوض)</span>}<span className="block text-sm text-muted">{o.actor_label}{o.reason && `، ${o.reason}`}</span></span><span className="n text-sm text-muted">{dateTimeAr(o.created_at)}</span></li>)}</ul>}</Card>
    <Dialog open={!!res} onClose={() => setRes(null)} title="معالجة البلاغ"><Form fields={[{ name: 'r', label: 'ما الذي تم؟', type: 'textarea' }]} submit="إغلاق البلاغ" onSubmit={async (v) => { if (await run(() => rpc('resolve_incident', { p_incident: res!.id, p_resolution: v.r }), 'أُغلق البلاغ')) setRes(null); }} /></Dialog></>;
}
