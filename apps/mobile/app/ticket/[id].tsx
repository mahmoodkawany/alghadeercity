import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { colors as c, dateTimeAr, ticketStatus, type Ticket, type TicketMessage } from '@alghadeer/shared';
import { useAct } from '@/session';
import { rpc, supabase } from '@/supabase';
import { Badge, Button, ErrorView, Input, Notice, Screen, Skeleton, T } from '@/ui';
export default function TicketScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), { act, busy } = useAct(), [b, setB] = useState(''), q = useQuery({ queryKey: ['my', 'ticket', id], refetchInterval: 15_000, queryFn: async () => { const [t, m] = await Promise.all([supabase.from('v_tickets').select('*').eq('id', id).single(), supabase.from('ticket_messages').select('*').eq('ticket_id', id).order('created_at')]); if (t.error) throw t.error; return { t: t.data as Ticket, m: (m.data ?? []) as TicketMessage[] }; } });
  if (q.error) return <Screen title="التذكرة"><ErrorView error={q.error} retry={() => q.refetch()} /></Screen>; if (!q.data) return <Screen title="التذكرة"><Skeleton h={240} /></Screen>; const { t, m } = q.data;
  return <Screen title={t.code} right={<Badge map={ticketStatus} value={t.status} />} footer={t.status !== 'closed' ? <><Input label="ردك" value={b} onChangeText={setB} multiline maxLength={4000} style={{ minHeight: 56 }} /><Button title="إرسال" busy={busy} disabled={!b.trim()} onPress={async () => { if (await act(() => rpc('reply_ticket', { p_ticket: id, p_body: b }))) setB(''); }} /></> : undefined}><T w="b" size={18}>{t.subject}</T>{m.map((x) => <View key={x.id} style={{ alignSelf: x.is_staff ? 'flex-end' : 'flex-start', maxWidth: '85%', backgroundColor: x.is_staff ? '#E3ECF5' : '#fff', borderWidth: 1, borderColor: c.line, borderRadius: 16, padding: 13 }}><T size={12} color={c.muted}>{x.is_staff ? 'الإدارة' : 'أنت'}، {dateTimeAr(x.created_at)}</T><T>{x.body}</T></View>)}{t.status === 'closed' && <Notice tone="neutral">أُغلقت هذه التذكرة. أنشئ تذكرة جديدة عند الحاجة.</Notice>}</Screen>;
}
