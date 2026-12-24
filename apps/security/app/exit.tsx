import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { QrCode } from 'lucide-react-native';
import { useState } from 'react';
import { dateTimeAr, errorMessage } from '@alghadeer/shared';
import { useAct } from '@/session';
import { rpc } from '@/supabase';
import { useTheme } from '@/theme';
import { Button, Card, Input, Loading, Note, Screen, T } from '@/ui';
interface Inside { id: string; visitor_name: string; visitors: number; plate: string | null; at: string; code: string | null; property: string | null; gate_name: string }
export default function Exit() {
  const { t } = useTheme(), r = useRouter(), { act, busy } = useAct(), [s, setS] = useState('');
  const q = useQuery({ queryKey: ['inside', s], refetchInterval: 20_000, queryFn: () => rpc<Inside[]>('guard_inside', { p_q: s.trim() || null }) });
  return <Screen title="تسجيل الخروج" refresh={() => void q.refetch()}>
    <Button title="مسح QR للخروج" icon={QrCode} onPress={() => r.push('/scan')} />
    <Input label="أو ابحث برقم التصريح أو المنزل أو اللوحة أو الاسم" value={s} onChangeText={setS} autoCorrect={false} />
    {q.error ? <Note tone="red">{errorMessage(q.error)}</Note> : !q.data ? <Loading /> : !q.data.length ? <T center color={t.muted}>لا زوار داخل المجمع بهذا البحث.</T> : q.data.map((x) => <Card key={x.id}><T w="b" size={18}>{x.visitor_name}{x.visitors > 1 ? ` (${x.visitors})` : ''}</T><T color={t.muted}>{x.property ? `المنزل ${x.property}، ` : ''}{x.plate ? `${x.plate}، ` : ''}{x.code ?? ''}</T><T size={13} color={t.muted}>دخل {dateTimeAr(x.at)} من {x.gate_name}</T><Button title="تسجيل خروج" variant="green" busy={busy} onPress={() => void act(() => rpc('guard_confirm_exit', { p_entry: x.id }))} /></Card>)}
  </Screen>;
}
