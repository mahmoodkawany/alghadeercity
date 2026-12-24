'use client';
import { dateTimeAr } from '@alghadeer/shared';
import { useApp } from '@/components/app';
import { ActButton } from '@/components/services';
import { ServerTable } from '@/components/table';
import { Card, PageHead } from '@/components/ui';
import { rpc } from '@/lib/supabase';
interface Shift { id: string; guard_name: string; employee_no: string; gate_name: string; started_at: string; ended_at: string | null; end_reason: string | null; handover_note: string | null; operations: number }
const reason: Record<string, string> = { guard: 'أنهاها الحارس', auto: 'إغلاق تلقائي', admin: 'أنهتها الإدارة' };
export default function Shifts() {
  const { can } = useApp();
  return <><PageHead title="المناوبات" sub="أوقات كل حارس المقررة تُعدّل من «إدارة الحراس»" /><Card><ServerTable<Shift> view="v_guard_shifts" order="-started_at" dateKey="started_at" search={['guard_name', 'employee_no', 'gate_name']} searchLabel="الحارس أو البوابة" empty="لا مناوبات بعد." columns={[{ key: 'guard_name', label: 'الحارس' }, { key: 'gate_name', label: 'البوابة' }, { key: 'started_at', label: 'البداية', sort: true, cell: (s) => dateTimeAr(s.started_at) }, { key: 'ended_at', label: 'النهاية', cell: (s) => (s.ended_at ? <>{dateTimeAr(s.ended_at)}<span className="block text-sm text-muted">{reason[s.end_reason ?? ''] ?? ''}</span></> : <b className="text-ok">مفتوحة</b>) }, { key: 'operations', label: 'العمليات' }, { key: 'handover_note', label: 'ملاحظة التسليم' }, { key: 'id', label: 'الإجراء', cell: (s) => can('security.manage') && !s.ended_at && <ActButton small variant="ghost" fn={() => rpc('end_guard_shift', { p_shift: s.id })} done="أُنهيت المناوبة">إنهاء</ActButton> }]} /></Card></>;
}
