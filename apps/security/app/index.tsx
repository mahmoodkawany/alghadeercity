import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Bell, ClipboardList, Clock, LogOut as ExitIcon, QrCode, UserPlus, UserRound } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { dateTimeAr, direction, errorMessage, hm, shiftType } from '@alghadeer/shared';
import { useAct, useSession } from '@/session';
import { rpc } from '@/supabase';
import { status, useTheme } from '@/theme';
import { Button, Card, Loading, Note, Screen, T } from '@/ui';
interface Dash { visitors: number; entries: number; exits: number; upcoming: number; recent: { id: string; direction: string; visitor_name: string; visitors: number; at: string; property: string | null }[] }
export default function Home() {
  const { t } = useTheme(), r = useRouter(), { me, alerts } = useSession(), { act, busy } = useAct(), unread = alerts.filter((a) => !a.read_at);
  const d = useQuery({ queryKey: ['dash'], refetchInterval: 20_000, enabled: !!me, queryFn: () => rpc<Dash>('guard_dashboard') });
  if (!me) return <Screen title="أمن مدينة الغدير" back={false}><Loading /></Screen>;
  const onShift = !!me.shift && me.shift.gate_id === me.gate?.id, ready = !me.blocked && onShift;
  return <Screen title="أمن مدينة الغدير" back={false} refresh={() => void d.refetch()} right={<Pressable accessibilityRole="button" accessibilityLabel={`التنبيهات، ${unread.length} غير مقروءة`} onPress={() => r.push('/notices')} style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: unread.length ? t.gold : '#ffffff1c', alignItems: 'center', justifyContent: 'center' }}><Bell size={21} color={unread.length ? t.onGold : '#fff'} /></Pressable>}>
    <Card><T w="b" size={20}>{me.full_name}</T><T color={t.muted}>{me.gate ? me.gate.name : 'لم تُخصص لك بوابة'}</T><T color={t.muted}>المناوبة {shiftType[me.shift_type]} {hm(me.shift_start)}–{hm(me.shift_end)}</T><T w="m" color={me.shift ? status.green : t.gold}>{me.shift ? `في المناوبة منذ ${dateTimeAr(me.shift.started_at)}` : 'لم تبدأ مناوبتك'}</T></Card>
    {me.blocked && <Note tone="red">{errorMessage({ message: me.blocked })}</Note>}
    {!me.blocked && !onShift && <Button title="ابدأ المناوبة" busy={busy} icon={Clock} onPress={() => void act(() => rpc('guard_start_shift'))} />}
    <Button big title="مسح QR" icon={QrCode} disabled={!ready} onPress={() => r.push('/scan')} />
    <Button title="تسجيل زائر دون تصريح" variant="ghost" icon={UserPlus} disabled={!ready} onPress={() => r.push('/walkin')} />
    <Button title="تسجيل خروج زائر" variant="ghost" icon={ExitIcon} disabled={!me.shift} onPress={() => r.push('/exit')} />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{([['زوار اليوم', d.data?.visitors], ['الدخول', d.data?.entries], ['الخروج', d.data?.exits], ['تصاريح قادمة', d.data?.upcoming]] as const).map(([k, v]) => <Card key={k} style={{ flexBasis: '47%', flexGrow: 1, alignItems: 'center', gap: 0 }}><T center w="b" size={30}>{v ?? '—'}</T><T center color={t.muted}>{k}</T></Card>)}</View>
    <Card><T w="b">آخر العمليات</T>{!d.data?.recent.length ? <T color={t.muted}>لا عمليات اليوم.</T> : d.data.recent.map((x) => <View key={x.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, borderTopWidth: 1, borderColor: t.line, paddingTop: 8 }}><View style={{ flex: 1 }}><T w="m">{x.visitor_name}</T><T size={13} color={t.muted}>{x.property ? `المنزل ${x.property}، ` : ''}{dateTimeAr(x.at)}</T></View><T w="b" color={x.direction === 'denied' ? status.red : x.direction === 'in' ? status.green : t.muted}>{direction[x.direction]![0]}</T></View>)}</Card>
    <View style={{ flexDirection: 'row', gap: 10 }}>{([['سجل الزيارات', '/log', ClipboardList], ['المناوبة', '/shift', Clock], ['حسابي', '/account', UserRound]] as const).map(([title, to, I]) => <View key={to} style={{ flex: 1 }}><Button title={title} variant="ghost" icon={I} onPress={() => r.push(to)} /></View>)}</View>
  </Screen>;
}
