'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { dateTimeAr, ticketCategory, ticketStatus, type Ticket, type TicketMessage } from '@alghadeer/shared';
import { useAction, useApp } from '@/components/app';
import { ServerTable } from '@/components/table';
import { Badge, Button, Card, Dialog, Form, PageHead, Select, Skeleton } from '@/components/ui';
import { rpc, supabase } from '@/lib/supabase';
const pri: Record<string, string> = { low: 'منخفضة', normal: 'عادية', high: 'مرتفعة', urgent: 'عاجلة' };
export default function Tickets() {
  const [sel, setSel] = useState<Ticket | null>(null);
  return <><PageHead title="تذاكر الدعم" /><Card><ServerTable<Ticket> view="v_tickets" order="-updated_at" search={['code', 'subject', 'customer_name']} searchLabel="رقم التذكرة أو العميل" filters={[{ key: 'status', label: 'الحالة', options: Object.entries(ticketStatus).map(([k, [t]]) => [k, t]) }, { key: 'category', label: 'الفئة', options: Object.entries(ticketCategory) }]} onRow={setSel} empty="لا توجد تذاكر." columns={[{ key: 'code', label: 'التذكرة' }, { key: 'subject', label: 'الموضوع' }, { key: 'customer_name', label: 'العميل' }, { key: 'category', label: 'الفئة', cell: (t) => ticketCategory[t.category] }, { key: 'priority', label: 'الأولوية', cell: (t) => pri[t.priority] }, { key: 'updated_at', label: 'آخر تحديث', sort: true, cell: (t) => dateTimeAr(t.updated_at) }, { key: 'status', label: 'الحالة', cell: (t) => <Badge map={ticketStatus} value={t.status} /> }]} /></Card><Dialog open={!!sel} onClose={() => setSel(null)} title={sel?.subject ?? ''} wide>{sel && <Thread t={sel} />}</Dialog></>;
}
function Thread({ t }: { t: Ticket }) {
  const { can, access } = useApp(), run = useAction(), [k, setK] = useState(0), q = useQuery({ queryKey: ['thread', t.id], queryFn: async () => { const [m, x] = await Promise.all([supabase.from('ticket_messages').select('*').eq('ticket_id', t.id).order('created_at'), supabase.from('v_tickets').select('*').eq('id', t.id).single()]); return { m: (m.data ?? []) as TicketMessage[], t: x.data as Ticket }; } });
  if (!q.data) return <Skeleton />; const x = q.data.t, set = (o: Partial<Ticket>) => run(() => rpc('update_ticket', { p_ticket: t.id, p_status: o.status ?? x.status, p_priority: o.priority ?? x.priority, p_assigned: o.assigned_to === undefined ? x.assigned_to : o.assigned_to }), 'حُدثت التذكرة');
  return <div className="grid gap-4">{can('tickets.manage') && <div className="flex flex-wrap gap-2"><Select aria-label="الحالة" className="!w-auto" value={x.status} onChange={(e) => set({ status: e.target.value })}>{Object.entries(ticketStatus).map(([v, [l]]) => <option key={v} value={v}>{l}</option>)}</Select><Select aria-label="الأولوية" className="!w-auto" value={x.priority} onChange={(e) => set({ priority: e.target.value })}>{Object.entries(pri).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>{x.assigned_to !== access.user_id && <Button variant="ghost" onClick={() => set({ assigned_to: access.user_id })}>تكليفي بها</Button>}</div>}
    <ol className="grid gap-3">{q.data.m.map((m) => <li key={m.id} className={`max-w-[85%] rounded-xl p-3 ${m.is_internal ? 'bg-warn-bg' : m.is_staff ? 'justify-self-end bg-info-bg' : 'bg-soft'}`}><div className="text-sm text-muted">{m.is_internal ? 'ملاحظة داخلية' : m.is_staff ? 'الإدارة' : 'العميل'}، {dateTimeAr(m.created_at)}</div><p className="whitespace-pre-wrap">{m.body}</p></li>)}</ol>
    {can('tickets.manage') && x.status !== 'closed' && <Form key={k} fields={[{ name: 'body', label: 'الرد', type: 'textarea' }, { name: 'internal', label: 'ملاحظة داخلية لا يراها العميل', type: 'checkbox' }]} submit="إرسال الرد" onSubmit={async (v) => { if (await run(() => rpc('reply_ticket', { p_ticket: t.id, p_body: v.body, p_internal: v.internal }), 'أُرسل الرد')) setK(k + 1); }} />}</div>;
}
