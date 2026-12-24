import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { dateTimeAr, denyReason, direction, errorMessage, isoDate } from '@alghadeer/shared';
import { useSession } from '@/session';
import { rpc } from '@/supabase';
import { status, useTheme } from '@/theme';
import { Card, Chip, Input, Loading, Note, Screen, T } from '@/ui';
interface L { id: string; direction: string; visitor_name: string; visitors: number; plate: string | null; at: string; deny_reason: string | null; code: string | null; property: string | null; gate_name: string; inside: boolean }
const states = [['all', 'الكل'], ['inside', 'داخل المجمع'], ['in', 'دخول'], ['out', 'خروج'], ['denied', 'مرفوض']] as const;
export default function Log() {
  const { t } = useTheme(), { me } = useSession(), [s, setS] = useState(''), [st, setSt] = useState('all'), [day, setDay] = useState(''), [mine, setMine] = useState(false);
  const days = [['', 'آخر 30 يوماً'], [isoDate(), 'اليوم'], [isoDate(new Date(Date.now() - 864e5)), 'أمس']] as const;
  const q = useQuery({ queryKey: ['log', s, st, day, mine], refetchInterval: 30_000, queryFn: () => rpc<L[]>('guard_history', { p_q: s.trim() || null, p_status: st, p_date: day || null, p_gate: mine ? me?.gate?.id ?? null : null }) });
  const Wrap = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
  return <Screen title="سجل الزيارات" refresh={() => void q.refetch()}>
    <Input label="رقم المنزل أو التصريح أو اسم الزائر" value={s} onChangeText={setS} autoCorrect={false} />
    <Wrap>{states.map(([k, x]) => <Chip key={k} title={x} on={st === k} onPress={() => setSt(k)} />)}</Wrap>
    <Wrap>{days.map(([k, x]) => <Chip key={x} title={x} on={day === k} onPress={() => setDay(k)} />)}{me?.gate && <Chip title={`${me.gate.name} فقط`} on={mine} onPress={() => setMine(!mine)} />}</Wrap>
    {q.error ? <Note tone="red">{errorMessage(q.error)}</Note> : !q.data ? <Loading /> : !q.data.length ? <T center color={t.muted}>لا سجلات.</T> : q.data.map((x) => <Card key={x.id} style={{ gap: 2 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}><T w="b" style={{ flex: 1 }}>{x.visitor_name || x.code || '—'}</T><T w="b" color={x.direction === 'denied' ? status.red : x.direction === 'in' ? status.green : t.muted}>{direction[x.direction]![0]}{x.inside ? '، بالداخل' : ''}</T></View><T size={13} color={t.muted}>{x.property ? `المنزل ${x.property}، ` : ''}{x.code ?? ''}{x.plate ? `، ${x.plate}` : ''}</T><T size={13} color={t.muted}>{x.gate_name}، {dateTimeAr(x.at)}</T>{x.deny_reason && <T size={13} color={status.red}>{denyReason[x.deny_reason] ?? x.deny_reason}</T>}</Card>)}
  </Screen>;
}
