import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { colors as c, dateAr, dateTimeAr, methodLabel, money, num, paymentStatus } from '@alghadeer/shared';
import { useContracts, usePayments } from '@/data';
import { useSession } from '@/session';
import { Badge, Button, Card, Chip, Empty, ErrorView, Notice, Screen, Skeleton, T } from '@/ui';
import { BellButton } from './index';
export default function Payments() {
  const { session } = useSession(), r = useRouter(), k = useContracts(), p = usePayments(), [sel, setSel] = useState<string | null>(null);
  if (!session) return <Screen title="المركز المالي" back={false}><Empty title="سجّل الدخول لعرض أقساطك" action="تسجيل الدخول" onPress={() => r.push('/login')} /></Screen>;
  const list = k.data?.filter((x) => x.status !== 'cancelled') ?? [], x = list.find((y) => y.id === sel) ?? list[0], pct = x ? Math.round((100 * x.paid) / Math.max(1, x.total_amount - x.waived)) : 0, pays = p.data?.filter((y) => !x || y.contract_id === x.id) ?? [];
  return <Screen title="المركز المالي" back={false} right={<BellButton />} refresh={() => { void k.refetch(); void p.refetch(); }}>{k.error ? <ErrorView error={k.error} retry={() => k.refetch()} /> : k.isLoading ? <Skeleton h={240} /> : !x ? <Empty title="لا عقود بعد" body="تظهر أقساطك هنا بعد إتمام التعاقد." action="استكشف الخريطة" onPress={() => r.push('/map')} /> : <>
    {list.length > 1 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{list.map((y) => <Chip key={y.id} title={`القطعة ${y.property_number}`} on={y.id === x.id} onPress={() => setSel(y.id)} />)}</View>}
    <View style={{ backgroundColor: c.navy, borderRadius: 20, padding: 20 }}><T color="#C9D4DD">المبلغ المتبقي</T><T w="b" size={34} color="#fff" style={{ lineHeight: 50 }}>{num(x.balance)} <T color="#fff" size={16}>د.ع</T></T><View accessibilityLabel={`سُدد ${pct} بالمئة`} style={{ height: 9, borderRadius: 5, backgroundColor: '#ffffff33', marginVertical: 8, overflow: 'hidden' }}><View style={{ width: `${pct}%`, height: 9, backgroundColor: c.gold }} /></View><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T color="#fff" size={14}>سُدد {pct}%</T><T color="#fff" size={14}>المتبقي {100 - pct}%</T></View></View>
    <View style={{ flexDirection: 'row', gap: 12 }}><Card style={{ flex: 1 }}><T color={c.muted}>قيمة العقد</T><T w="b" size={17}>{num(x.total_amount)}</T></Card><Card style={{ flex: 1 }}><T color={c.muted}>المدفوع المؤكد</T><T w="b" size={17} color={c.success}>{num(x.paid)}</T></Card></View>
    {x.overdue > 0 && <Notice tone="danger">متأخر حتى اليوم {money(x.overdue, x.currency)} عن {x.overdue_count} أقساط.</Notice>}
    {x.next_due && <Card style={{ gap: 8 }}><T color={c.muted}>{x.overdue > 0 ? 'أقدم قسط مستحق' : 'القسط القادم'}</T><T w="b" size={24}>{money(x.next_amount, x.currency)}</T><T>{dateAr(x.next_due)}</T>{['issued', 'accepted', 'active'].includes(x.status) && <Button title="ادفع الآن" variant="gold" onPress={() => r.push(`/pay/${x.id}`)} />}</Card>}
    <Button title="جدول الأقساط ونص العقد" variant="ghost" onPress={() => r.push(`/contract/${x.id}`)} />
    <T w="b" size={17}>الدفعات والوصولات</T>{p.isLoading ? <Skeleton /> : pays.length ? pays.map((y) => <Card key={y.id} onPress={() => r.push(`/receipt/${y.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><View style={{ flex: 1 }}><T w="b">{money(y.amount, y.currency)}</T><T size={13} color={c.muted}>{methodLabel[y.method]}، {dateTimeAr(y.confirmed_at ?? y.created_at)}</T></View><Badge map={paymentStatus} value={y.status} /></Card>) : <T color={c.muted}>لا توجد دفعات بعد.</T>}</>}</Screen>;
}
