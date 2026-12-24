'use client';
import { useState } from 'react';
import { dateTimeAr } from '@alghadeer/shared';
import { useAction, useApp } from '@/components/app';
import { ServerTable } from '@/components/table';
import { Button, Card, Dialog, Form, PageHead } from '@/components/ui';
import { rpc } from '@/lib/supabase';
interface Vehicle { plate: string; last_visitor: string; visits: number; first_seen: string; last_seen: string }
interface Profile { id: string; full_name: string; phone: string; visits: number; last_visit_at: string | null; is_blocked: boolean; block_reason: string | null }
export default function Visitors() {
  const { can } = useApp(), run = useAction(), [sel, setSel] = useState<Profile | null>(null);
  return <><PageHead title="الزوار والمركبات" sub="تُبنى من التصاريح ومن سجل البوابات" /><Card title="مركبات الزوار" className="mb-5"><ServerTable<Vehicle> view="visitor_vehicles" rowKey="plate" order="-last_seen" size={10} search={['plate', 'last_visitor']} searchLabel="اللوحة أو الزائر" empty="لا مركبات مسجلة بعد." columns={[{ key: 'plate', label: 'اللوحة' }, { key: 'last_visitor', label: 'آخر زائر' }, { key: 'visits', label: 'مرات الدخول', sort: true }, { key: 'last_seen', label: 'آخر مرة', sort: true, cell: (v) => dateTimeAr(v.last_seen) }]} /></Card>
    <Card title="الزوار المسجلون برقم هاتف"><ServerTable<Profile> view="visitor_profiles" order="-created_at" size={10} search={['full_name', 'phone']} searchLabel="الاسم أو الهاتف" empty="لا زوار بأرقام هواتف بعد." columns={[{ key: 'full_name', label: 'الاسم' }, { key: 'phone', label: 'الهاتف', cell: (p) => <span dir="ltr">{p.phone}</span> }, { key: 'visits', label: 'الزيارات', sort: true }, { key: 'last_visit_at', label: 'آخر زيارة', cell: (p) => (p.last_visit_at ? dateTimeAr(p.last_visit_at) : '—') }, { key: 'is_blocked', label: 'الحالة', cell: (p) => (p.is_blocked ? <b className="text-bad">محجوب: {p.block_reason}</b> : 'مسموح') }, { key: 'id', label: 'الإجراء', cell: (p) => can('security.manage') && <Button small variant={p.is_blocked ? 'ghost' : 'danger'} onClick={() => setSel(p)}>{p.is_blocked ? 'رفع الحجب' : 'حجب'}</Button> }]} /></Card>
    <Dialog open={!!sel} onClose={() => setSel(null)} title={sel?.is_blocked ? `رفع الحجب عن ${sel.full_name}` : `حجب ${sel?.full_name}`}>{sel && <Form danger={!sel.is_blocked} fields={[{ name: 'r', label: 'السبب' }]} submit={sel.is_blocked ? 'رفع الحجب' : 'حجب الزائر'} onSubmit={async (v) => { if (await run(() => rpc('set_visitor_blocked', { p_visitor: sel.id, p_blocked: !sel.is_blocked, p_reason: v.r }), 'حُفظ')) setSel(null); }} />}</Dialog></>;
}
