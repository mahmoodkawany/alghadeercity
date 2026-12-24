'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { dateTimeAr, denyReason, direction, type AccessLog, type Gate } from '@alghadeer/shared';
import { useApp } from '@/components/app';
import { ServerTable } from '@/components/table';
import { Badge, Button, Card, PageHead } from '@/components/ui';
import { supabase } from '@/lib/supabase';
const views = { all: ['كل العمليات', {}], inside: ['داخل المجمع الآن', { inside: 'true' }], denied: ['المحاولات المرفوضة', { direction: 'denied' }] } as const;
export default function Log() {
  const { project } = useApp(), [v, setV] = useState<keyof typeof views>('all');
  const gates = useQuery({ queryKey: ['gates', project.id], queryFn: async () => ((await supabase.from('v_gates').select('*').eq('project_id', project.id).order('number')).data ?? []) as Gate[] });
  return <><PageHead title="سجل الدخول والخروج" sub="سجل إضافة فقط: لا يُعدّل ولا يُحذف">{(Object.keys(views) as (keyof typeof views)[]).map((k) => <Button key={k} variant={v === k ? 'primary' : 'ghost'} onClick={() => setV(k)}>{views[k][0]}</Button>)}</PageHead>
    <Card><ServerTable<AccessLog> key={v} view="v_access_logs" order="-at" size={25} dateKey="at" where={views[v][1] as Record<string, string>} search={['visitor_name', 'property_number', 'code', 'plate']} searchLabel="الزائر أو القطعة أو التصريح أو اللوحة" filters={[...(v === 'all' ? [{ key: 'direction', label: 'العملية', options: Object.entries(direction).map(([k, [t]]) => [k, t]) as [string, string][] }] : []), { key: 'gate_id', label: 'البوابة', options: (gates.data ?? []).map((g): [string, string] => [g.id, g.name]) }]} empty="لا سجلات." columns={[{ key: 'at', label: 'الوقت', sort: true, cell: (l) => dateTimeAr(l.at) }, { key: 'direction', label: 'العملية', cell: (l) => <Badge map={direction} value={l.direction} /> }, { key: 'visitor_name', label: 'الزائر', cell: (l) => (l.visitor_name ? `${l.visitor_name}${l.visitors > 1 ? ` (${l.visitors})` : ''}` : '—') }, { key: 'property_number', label: 'القطعة' }, { key: 'plate', label: 'المركبة' }, { key: 'code', label: 'التصريح' }, { key: 'gate_name', label: 'البوابة' }, { key: 'guard_name', label: 'الحارس' }, { key: 'deny_reason', label: 'ملاحظة', cell: (l) => (l.deny_reason ? denyReason[l.deny_reason] ?? l.deny_reason : l.inside ? 'داخل المجمع' : '') }]} /></Card></>;
}
