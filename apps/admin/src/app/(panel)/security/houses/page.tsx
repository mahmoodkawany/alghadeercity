'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { dateTimeAr, direction, errorMessage, relationLabel } from '@alghadeer/shared';
import { useAction, useApp } from '@/components/app';
import { useSold } from '@/components/services';
import { Badge, Button, Card, Dialog, Empty, ErrorBox, Input, PageHead, Rows, Skeleton } from '@/components/ui';
import { rpc } from '@/lib/supabase';
interface House { property: string; block: string; street: string | null; owner: { name: string; phone: string | null } | null; members: { id: string; name: string; phone: string | null; relation: string; can_invite: boolean }[]; log: { id: string; direction: string; visitor_name: string; visitors: number; at: string; gate_name: string }[]; inside: { id: string; visitor_name: string; visitors: number; at: string }[] }
export default function Houses() {
  const { can } = useApp(), run = useAction(), sold = useSold(), [term, setTerm] = useState(''), [id, setId] = useState('');
  const q = useQuery({ queryKey: ['sec-house', id], enabled: !!id, queryFn: () => rpc<House>('security_house', { p_property: id }) }), h = q.data;
  const list = (sold.data ?? []).filter(([, t]) => !term || t.includes(term.trim()));
  return <><PageHead title="المنازل" sub="المنازل المباعة، والمخولون بإصدار التصاريح، وسجل زوارها" /><Card><Input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="رقم المنزل" aria-label="رقم المنزل" className="mb-4 max-w-72" />{!sold.data ? <Skeleton h={200} /> : !list.length ? <Empty>لا منازل بهذا الرقم.</Empty> : <div className="flex flex-wrap gap-2">{list.slice(0, 120).map(([pid, t]) => <Button key={pid} variant="ghost" onClick={() => setId(pid)}>{t}</Button>)}</div>}</Card>
    <Dialog open={!!id} onClose={() => setId('')} title={h ? `المنزل ${h.property}` : 'المنزل'} wide>{q.error ? <ErrorBox message={errorMessage(q.error)} /> : !h ? <Skeleton h={300} /> : <div className="grid gap-5"><Rows items={[['القطاع', h.block], ['الزقاق', h.street ?? '—'], ['صاحب العقار', h.owner?.name ?? '—'], ['موجودون الآن', h.inside.length ? h.inside.map((x) => x.visitor_name).join('، ') : 'لا أحد']]} />
      <div><h3 className="mb-2 font-bold">أفراد الأسرة والحسابات المصرح لها</h3>{!h.members.length ? <p className="text-muted">لا حسابات غير المالك.</p> : <ul className="divide-y divide-line">{h.members.map((m) => <li key={m.id} className="flex items-center justify-between gap-3 py-2"><span>{m.name}<span className="block text-sm text-muted">{relationLabel[m.relation]}، {m.can_invite ? 'يصدر تصاريح' : 'لا يصدر تصاريح'}</span></span>{can('security.manage') && <Button small variant="ghost" onClick={() => void run(() => rpc('set_resident_invite', { p_property: id, p_user: m.id, p_allow: !m.can_invite }), 'حُفظ')}>{m.can_invite ? 'سحب التخويل' : 'تخويل'}</Button>}</li>)}</ul>}</div>
      <div><h3 className="mb-2 font-bold">سجل الزوار</h3>{!h.log.length ? <p className="text-muted">لا زيارات بعد.</p> : <ul className="max-h-72 divide-y divide-line overflow-auto">{h.log.map((l) => <li key={l.id} className="flex items-center justify-between gap-3 py-2"><span>{l.visitor_name}<span className="block text-sm text-muted">{l.gate_name}، {dateTimeAr(l.at)}</span></span><Badge map={direction} value={l.direction} /></li>)}</ul>}</div></div>}</Dialog></>;
}
