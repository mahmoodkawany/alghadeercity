import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { colors as c, money, num, propertyStatus, uuid } from '@alghadeer/shared';
import { useProperties, visitorId } from '@/data';
import { useAct, useSession } from '@/session';
import { rpc } from '@/supabase';
import { Badge, Button, Card, Empty, Notice, Row, Screen, Skeleton, T } from '@/ui';
export default function Property() {
  const { id } = useLocalSearchParams<{ id: string }>(), r = useRouter(), q = useProperties(), qc = useQueryClient(), { session, settings, online } = useSession(), { act, busy } = useAct(), [confirm, setConfirm] = useState(false), key = useRef(uuid()), p = q.data?.find((x) => x.id === id);
  useEffect(() => { void visitorId().then((v) => rpc('track_property_view', { p_property: id, p_visitor: v })).catch(() => {}); }, [id]);
  if (q.isLoading) return <Screen title="تفاصيل العقار"><Skeleton h={300} /></Screen>; if (!p) return <Screen title="تفاصيل العقار"><Empty title="هذه القطعة غير معروضة حالياً" action="العودة إلى الخريطة" onPress={() => r.replace('/map')} /></Screen>;
  const start = async () => { if (!session) return r.push({ pathname: '/login', params: { next: `/property/${id}` } }); await qc.refetchQueries({ queryKey: ['catalog', 'props'] }); setConfirm(true); };
  const reserve = async () => { const x = await act(() => rpc<{ id: string }>('create_reservation', { p_property: id, p_idempotency_key: key.current })); if (x) r.replace(`/reservation/${x.id}`); else { key.current = uuid(); setConfirm(false); } };
  return <Screen title={confirm ? 'تأكيد الحجز' : 'تفاصيل العقار'} footer={p.status === 'available' ? confirm ? <><Button title="تأكيد الحجز المؤقت" variant="gold" busy={busy} onPress={reserve} /><Button title="تراجع" variant="ghost" onPress={() => setConfirm(false)} /></> : <Button title={session ? 'احجز الآن' : 'سجّل الدخول للحجز'} variant="gold" disabled={!online} onPress={start} /> : <T center color={c.muted}>{p.status === 'reserved' ? 'القطعة محجوزة مؤقتاً. قد تعود متاحة إذا انتهت المهلة.' : 'بيعت هذه القطعة.'}</T>}>
    <Card><View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}><T w="b" size={19}>القطعة {p.number}، {p.street_name}</T><Badge map={propertyStatus} value={p.status} /></View><T w="b" size={28} style={{ lineHeight: 42 }}>{money(p.total_price, p.currency)}</T><T color={c.muted}>{num(p.area_sqm)} م² × {num(p.price_per_sqm)} د.ع</T></Card>
    {confirm ? <Notice>يُحجز العقار باسمك {String(settings['reservation.hold_minutes'] ?? 30)} دقيقة بهذا السعر. ارفع المستمسكات خلالها، وإلا عادت القطعة متاحة. الحجز ليس بيعاً.</Notice> : <Card><Row k="النوع" v={p.type_name} /><Row k="القطاع" v={`${p.block_name}، ${p.district_name}`} /><Row k="المساحة" v={`${num(p.area_sqm)} م²`} /><Row k="سعر المتر" v={money(p.price_per_sqm, p.currency)} /><Row k="عرض الشارع" v={p.street_width_m ? `${p.street_width_m} م` : '—'} /><Row k="الاتجاه" v={p.direction ?? '—'} /><Row k="ركن" v={p.is_corner ? 'نعم' : 'لا'} />{p.view_note && <Row k="الإطلالة" v={p.view_note} />}<Row k="المرافق القريبة" v={p.nearby.join('، ') || '—'} last /></Card>}
    {p.is_demo && <Notice>بيانات تجريبية: الموقع والسعر للعرض فقط.</Notice>}</Screen>;
}
