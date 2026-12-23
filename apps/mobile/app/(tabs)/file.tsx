import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { colors as c, contractStatus, money, num, reservationStatus } from '@alghadeer/shared';
import { useContracts, useDocuments, useReservations } from '@/data';
import { useSession } from '@/session';
import { Badge, Card, Empty, ErrorView, Screen, Skeleton, T } from '@/ui';
import { BellButton } from './index';
export default function File() {
  const { session } = useSession(), r = useRouter(), k = useContracts(), d = useDocuments(), res = useReservations(); if (!session) return <Screen title="ملفي العقاري" back={false}><Empty title="سجّل الدخول لعرض عقاراتك" action="تسجيل الدخول" onPress={() => r.push('/login')} /></Screen>;
  return <Screen title="ملفي العقاري" back={false} right={<BellButton />} refresh={() => { void k.refetch(); void res.refetch(); void d.refetch(); }}>{k.error ? <ErrorView error={k.error} retry={() => k.refetch()} /> : k.isLoading || res.isLoading ? <Skeleton h={220} /> : !k.data?.length && !res.data?.length ? <Empty title="ملفك فارغ" body="يظهر هنا كل عقار تحجزه مع عقده ووصولاته." action="استكشف الخريطة" onPress={() => r.push('/map')} /> : <>{!!k.data?.length && <T w="b" size={17}>العقود</T>}{k.data?.map((x) => <Card key={x.id} onPress={() => r.push(`/contract/${x.id}`)} style={{ gap: 4 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T w="b" size={17}>القطعة {x.property_number}، {x.street_name}</T><Badge map={contractStatus} value={x.status} /></View><T color={c.muted}>{num(x.area_sqm)} م²، العقد {x.code}</T><T>{d.data?.filter((y) => y.contract_id === x.id).length ?? 0} وثيقة معتمدة</T></Card>)}{!!res.data?.length && <T w="b" size={17}>الحجوزات</T>}{res.data?.map((x) => <Card key={x.id} onPress={() => r.push(`/reservation/${x.id}`)} style={{ gap: 4 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T w="s">القطعة {x.property_number}، {x.code}</T><Badge map={reservationStatus} value={x.status} /></View><T color={c.muted}>{money(x.price_snapshot, x.currency)}</T></Card>)}</>}</Screen>;
}
