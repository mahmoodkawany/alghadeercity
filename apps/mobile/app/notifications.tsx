import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { colors as c, dateTimeAr } from '@alghadeer/shared';
import { useNotifications } from '@/data';
import { safeLink } from '@/links';
import { useAct } from '@/session';
import { rpc } from '@/supabase';
import { Button, Card, Chip, Empty, ErrorView, Screen, Skeleton, T } from '@/ui';
const kinds: [string, string][] = [['', 'الكل'], ['finance', 'المالية'], ['reservation', 'الحجوزات'], ['service', 'الخدمات'], ['project', 'المشروع'], ['support', 'الدعم'], ['announcement', 'الإدارة']];
export default function Notifications() {
  const q = useNotifications(), r = useRouter(), { act, busy } = useAct(), [k, setK] = useState(''), l = q.data?.filter((x) => !k || x.kind === k) ?? [], unread = q.data?.some((x) => !x.read_at);
  return <Screen title="الإشعارات" refresh={() => q.refetch()} refreshing={q.isRefetching}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{kinds.map(([v, t]) => <Chip key={v} title={t} on={k === v} onPress={() => setK(v)} />)}</ScrollView>{unread && <Button title="تحديد الكل كمقروء" variant="ghost" busy={busy} onPress={() => act(() => rpc('mark_notifications_read', { p_ids: null }))} />}{q.error ? <ErrorView error={q.error} retry={() => q.refetch()} /> : q.isLoading ? <Skeleton h={200} /> : !l.length ? <Empty title="لا إشعارات" /> : l.map((n) => <Card key={n.id} onPress={() => { if (!n.read_at) void act(() => rpc('mark_notifications_read', { p_ids: [n.id] })); const u = safeLink(n.deep_link); if (u && u !== '/notifications') r.push(u as never); }} style={{ flexDirection: 'row', gap: 12 }}><View accessibilityLabel={n.read_at ? 'مقروء' : 'جديد'} style={{ width: 10, height: 10, borderRadius: 5, marginTop: 8, backgroundColor: n.read_at ? c.line : c.gold }} /><View style={{ flex: 1 }}><T w={n.read_at ? 'm' : 'b'}>{n.title}</T><T>{n.body}</T><T size={12} color={c.muted}>{dateTimeAr(n.created_at)}</T></View></Card>)}</Screen>;
}
