import { useState } from 'react';
import { View } from 'react-native';
import { useMyRequests } from '@/services';
import { Chip, Empty, ErrorView, Screen, Skeleton } from '@/ui';
import { RequestCard } from './index';
export default function Requests() {
  const q = useMyRequests(), [f, setF] = useState<'all' | 'open' | 'done'>('all'), l = q.data?.filter((x) => f === 'all' || (f === 'open') === x.is_open) ?? [];
  return <Screen title="طلباتي" refresh={() => q.refetch()} refreshing={q.isRefetching}><View style={{ flexDirection: 'row', gap: 8 }}><Chip title="الكل" on={f === 'all'} onPress={() => setF('all')} /><Chip title="الجارية" on={f === 'open'} onPress={() => setF('open')} /><Chip title="المنتهية" on={f === 'done'} onPress={() => setF('done')} /></View>{q.error ? <ErrorView error={q.error} retry={() => q.refetch()} /> : !q.data ? <Skeleton h={300} /> : !l.length ? <Empty title="لا طلبات هنا" /> : l.map((x) => <RequestCard key={x.id} x={x} />)}</Screen>;
}
