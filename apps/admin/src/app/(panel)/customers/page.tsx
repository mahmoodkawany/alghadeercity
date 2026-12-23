'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { contractStatus, dateAr, money, reservationStatus, type Contract, type Payment, type Reservation } from '@alghadeer/shared';
import { useAction, useApp } from '@/components/app';
import { ServerTable } from '@/components/table';
import { Badge, Card, Dialog, PageHead, Rows, Select, Skeleton } from '@/components/ui';
import { rpc, supabase } from '@/lib/supabase';
interface C { user_id: string; full_name: string; phone: string; email: string | null; assigned_to: string | null; assigned_name: string | null; reservations: number; contracts: number; created_at: string; is_active: boolean }
export default function Customers() {
  const [sel, setSel] = useState<C | null>(null);
  return <><PageHead title="العملاء" sub="الحسابات المسجلة في التطبيق" /><Card><ServerTable<C> view="v_customers" rowKey="user_id" order="-created_at" search={['full_name', 'phone']} searchLabel="الاسم أو الهاتف" onRow={setSel} columns={[{ key: 'full_name', label: 'الاسم', sort: true }, { key: 'phone', label: 'الهاتف', cell: (c) => <span dir="ltr">{c.phone}</span> }, { key: 'assigned_name', label: 'الموظف المكلّف' }, { key: 'reservations', label: 'الحجوزات' }, { key: 'contracts', label: 'العقود' }, { key: 'created_at', label: 'التسجيل', sort: true, cell: (c) => dateAr(c.created_at) }]} /></Card><Dialog open={!!sel} onClose={() => setSel(null)} title={sel?.full_name ?? ''} wide>{sel && <Detail c={sel} />}</Dialog></>;
}
function Detail({ c }: { c: C }) {
  const { project, can } = useApp(), run = useAction(), [as, setAs] = useState(c.assigned_to ?? '');
  const q = useQuery({ queryKey: ['cust360', c.user_id], queryFn: async () => { const by = (v: string) => supabase.from(v).select('*').eq('project_id', project.id).eq('customer_id', c.user_id).order('created_at', { ascending: false }); const [r, k, p] = await Promise.all([by('v_reservations'), by('v_contracts'), by('v_payments')]); return { r: (r.data ?? []) as Reservation[], k: (k.data ?? []) as Contract[], p: (p.data ?? []) as Payment[] }; } });
  const staff = useQuery({ queryKey: ['salesNames', project.id], enabled: can('customers.assign'), queryFn: async () => (await supabase.from('v_staff').select('*').eq('project_id', project.id).eq('role_key', 'sales')).data ?? [] });
  if (!q.data) return <Skeleton />;
  return <div className="grid gap-5"><Rows items={[['الهاتف', <span key="1" dir="ltr">{c.phone}</span>], ['البريد', c.email ?? '—'], ['الحساب', c.is_active ? 'فعّال' : 'معطّل'], ...(can('payments.read') ? [['صافي المدفوع', money(q.data.p.reduce((s, x) => s + x.net_amount, 0), project.currency)] as [string, string]] : [])]} />
    {can('customers.assign') && <label className="flex items-center gap-3">موظف المبيعات المكلّف<Select className="!w-auto" value={as} onChange={(e) => { const v = e.target.value; setAs(v); void run(() => rpc('assign_customer', { p_project: project.id, p_customer: c.user_id, p_staff: v || null }), 'حُفظ التكليف'); }}><option value="">بلا تكليف</option>{staff.data?.map((s, i) => <option key={s.user_id} value={s.user_id}>{s.full_name ?? `موظف مبيعات ${i + 1}`}</option>)}</Select></label>}
    <div><h3 className="mb-2 font-bold">الحجوزات</h3>{q.data.r.map((r) => <div key={r.id} className="flex justify-between border-b border-line py-2"><span className="n">{r.code}، القطعة {r.property_number}</span><Badge map={reservationStatus} value={r.status} /></div>)}{!q.data.r.length && <p className="text-muted">لا توجد حجوزات.</p>}</div>
    {can('contracts.read') && <div><h3 className="mb-2 font-bold">العقود</h3>{q.data.k.map((k) => <div key={k.id} className="n flex justify-between border-b border-line py-2"><Link className="underline underline-offset-4" href={`/contracts?id=${k.id}`}>{k.code}، القطعة {k.property_number}</Link><span>{money(k.total_amount, k.currency)} <Badge map={contractStatus} value={k.status} /></span></div>)}{!q.data.k.length && <p className="text-muted">لا توجد عقود.</p>}</div>}</div>;
}
