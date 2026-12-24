import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { colors as c, vehicleStatus, type Vehicle } from '@alghadeer/shared';
import { NoProperty, PropertyPicker, useMyProperties } from '@/services';
import { ask, useAct, useSession } from '@/session';
import { rpc, supabase } from '@/supabase';
import { Badge, Button, Card, Empty, ErrorView, Input, Row, Screen, Skeleton, T } from '@/ui';
export default function Vehicles() {
  const { session } = useSession(), uid = session?.user.id, r = useRouter(), { act, busy } = useAct(), p = useMyProperties(), [open, setOpen] = useState(false), [prop, setProp] = useState(''), [plate, setPlate] = useState(''), [d, setD] = useState('');
  const q = useQuery({ queryKey: ['my', 'vehicles', uid], enabled: !!uid, queryFn: async () => { const { data, error } = await supabase.from('v_resident_vehicles').select('*').eq('owner_id', uid!).neq('status', 'removed').order('created_at', { ascending: false }); if (error) throw error; return data as Vehicle[]; } }), pid = prop || (p.data?.[0]?.id ?? '');
  if (p.data && !p.data.length) return <Screen title="المركبات والمواقف"><NoProperty go={() => r.push('/support')} /></Screen>;
  return <Screen title="المركبات والمواقف" refresh={() => q.refetch()}>{open && p.data ? <Card style={{ gap: 14 }}><T w="b" size={17}>تسجيل مركبة</T><PropertyPicker list={p.data} value={pid} onChange={setProp} /><Input label="رقم اللوحة" value={plate} onChangeText={setPlate} maxLength={30} /><Input label="النوع واللون" value={d} onChangeText={setD} maxLength={100} placeholder="مثلاً: سيدان بيضاء" /><Button title="تسجيل المركبة" variant="gold" busy={busy} disabled={plate.trim().length < 2} onPress={async () => { if (await act(() => rpc('save_resident_vehicle', { p_property: pid, p_plate: plate, p_description: d }))) { setOpen(false); setPlate(''); setD(''); } }} /><Button title="إلغاء" variant="ghost" onPress={() => setOpen(false)} /></Card> : <Button title="تسجيل مركبة" variant="gold" onPress={() => setOpen(true)} />}
    {q.error ? <ErrorView error={q.error} retry={() => q.refetch()} /> : !q.data ? <Skeleton h={160} /> : !q.data.length ? !open && <Empty title="لم تسجل مركبة بعد" body="سجّل مركبتك لتعتمدها الإدارة وتخصص لها موقفاً." /> : q.data.map((x) => <Card key={x.id} style={{ gap: 6 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T w="b" size={17}>{x.plate}</T><Badge map={vehicleStatus} value={x.status} /></View><Row k="الوصف" v={x.description || '—'} /><Row k="العقار" v={`القطعة ${x.property_number}`} /><Row k="الموقف" v={x.parking_spot ?? 'لم يُخصص بعد'} last />{x.decision_note && <T color={c.danger}>{x.decision_note}</T>}<Button title="إزالة المركبة" variant="danger" busy={busy} onPress={async () => { if (await ask('إزالة المركبة؟', `تُزال ${x.plate} من سجل المواقف.`, 'إزالة', true)) await act(() => rpc('decide_resident_vehicle', { p_vehicle: x.id, p_status: 'removed', p_spot: null, p_note: null })); }} /></Card>)}</Screen>;
}
