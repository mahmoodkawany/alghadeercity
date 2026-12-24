import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { dateTimeAr, incidentKind } from '@alghadeer/shared';
import { say, useAct, useSession } from '@/session';
import { rpc } from '@/supabase';
import { useTheme } from '@/theme';
import { Button, Card, Chip, Input, Note, Row, Screen, T } from '@/ui';
interface H { shifts: { id: string; started_at: string; ended_at: string | null; handover_note: string | null; gate_name: string; operations: number }[]; handover: { note: string; at: string; by: string } | null }
export default function Shift() {
  const { t } = useTheme(), { me } = useSession(), { act, busy } = useAct(), [note, setNote] = useState(''), [kind, setKind] = useState('suspicious'), [text, setText] = useState('');
  const q = useQuery({ queryKey: ['shifts'], queryFn: () => rpc<H>('guard_shift_history') }), cur = q.data?.shifts.find((x) => !x.ended_at);
  return <Screen title="المناوبة" refresh={() => void q.refetch()}>
    <Card><Row k="البوابة" v={me?.gate?.name ?? '—'} />{cur ? <><Row k="بدأت" v={dateTimeAr(cur.started_at)} /><Row k="عدد العمليات" v={cur.operations} /><Input label="ملاحظات التسليم" value={note} onChangeText={setNote} multiline maxLength={1000} /><Button title="إنهاء المناوبة" variant="red" busy={busy} onPress={() => void act(async () => { await rpc('guard_end_shift', { p_note: note.trim() || null }); setNote(''); return true; })} /></> : <Button title="بدء المناوبة" busy={busy} onPress={() => void act(() => rpc('guard_start_shift'))} />}</Card>
    {q.data?.handover && <Note>تسليم من {q.data.handover.by}: {q.data.handover.note}</Note>}
    <Card style={{ gap: 12 }}><T w="b">بلاغ أمني للإدارة</T><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{Object.entries(incidentKind).map(([k, x]) => <Chip key={k} title={x} on={kind === k} onPress={() => setKind(k)} />)}</View><Input label="التفاصيل" value={text} onChangeText={setText} multiline maxLength={1000} /><Button title="إرسال البلاغ" variant="ghost" busy={busy} disabled={text.trim().length < 3} onPress={async () => { const ok = await act(async () => { await rpc('guard_report_incident', { p_kind: kind, p_note: text }); return true; }); if (ok) { setText(''); say('أُرسل البلاغ'); } }} /></Card>
    <T w="b">المناوبات السابقة</T>
    {q.data?.shifts.filter((x) => x.ended_at).map((x) => <Card key={x.id} style={{ gap: 2 }}><T w="m">{x.gate_name}</T><T size={13} color={t.muted}>{dateTimeAr(x.started_at)} إلى {dateTimeAr(x.ended_at!)}</T><T size={13} color={t.muted}>العمليات: {x.operations}</T>{x.handover_note && <T size={14}>{x.handover_note}</T>}</Card>)}
  </Screen>;
}
