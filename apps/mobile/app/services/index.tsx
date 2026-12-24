import { Redirect, useRouter } from 'expo-router';
import { FileClock, ShieldCheck, Siren, Zap, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { colors as c, dateTimeAr, serviceStage, type ServiceRequest } from '@alghadeer/shared';
import { icons, NoProperty, PropertyPicker, useCatalog, useMyProperties, useMyRequests, useNotices } from '@/services';
import { useSession } from '@/session';
import { Badge, Button, Card, ErrorView, Notice, Screen, Skeleton, T, s } from '@/ui';
export const RequestCard = ({ x }: { x: ServiceRequest }) => { const r = useRouter(), need = x.quote_status === 'pending' ? 'تكلفة الإصلاح تنتظر موافقتك' : x.stage === 'awaiting_confirmation' ? 'أكّد إنجاز الخدمة' : ''; return <Card onPress={() => r.push(`/service/${x.id}`)} style={{ gap: 4 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><T w="b" style={{ flex: 1 }}>{x.category_name}</T><Badge map={serviceStage} value={x.stage} /></View><T lines={1}>{x.issue_name ?? x.description}</T><T size={13} color={c.muted}>{x.code}، القطعة {x.property_number}، {dateTimeAr(x.created_at)}</T>{need !== '' && x.is_open && <T w="s" color={c.warningInk}>{need}</T>}</Card>; };
export default function Services() {
  const { ready, session } = useSession(), r = useRouter(), p = useMyProperties(), k = useCatalog(), q = useMyRequests(), n = useNotices(), [sel, setSel] = useState('');
  if (!ready) return <Screen title="خدمات المجمع"><Skeleton h={400} /></Screen>; if (!session) return <Redirect href="/login" />;
  const pid = p.data?.some((x) => x.id === sel) ? sel : p.data?.[0]?.id ?? '', open = q.data?.filter((x) => x.is_open) ?? [], em = k.data?.cats.find((x) => x.kind === 'emergency'), err = p.error ?? k.error;
  const go = (key: { id: string; kind: string }) => r.push((key.kind === 'permit' ? '/visitors' : key.kind === 'vehicle' ? '/vehicles' : `/services/new?category=${key.id}&property=${pid}`) as never);
  const Quick = ({ t, I, tab }: { t: string; I: LucideIcon; tab: string }) => <Card onPress={() => r.push(`/property-services/${pid}?tab=${tab}` as never)} label={t} style={{ flex: 1, alignItems: 'center', gap: 6, paddingHorizontal: 6 }}><I size={22} color={c.goldInk} /><T center w="s" size={13}>{t}</T></Card>;
  return <Screen title="خدمات المجمع" refresh={() => { void p.refetch(); void k.refetch(); void q.refetch(); void n.refetch(); }}>
    {err ? <ErrorView error={err} retry={() => { void p.refetch(); void k.refetch(); }} /> : !p.data || !k.data ? <Skeleton h={400} /> : !p.data.length ? <NoProperty go={() => r.push('/support')} /> : <><PropertyPicker list={p.data} value={pid} onChange={setSel} />
      {em && <Pressable accessibilityRole="button" onPress={() => go(em)} style={{ backgroundColor: c.danger, borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}><Siren size={26} color="#fff" /><View style={{ flex: 1 }}><T w="b" size={17} color="#fff">بلاغ طارئ</T><T size={13} color="#fff">حريق أو تماس خطر أو غرق أو خطر على حياة</T></View></Pressable>}
      {n.data?.map((x) => <Notice key={x.id}>{x.title}: من {dateTimeAr(x.starts_at)} إلى {dateTimeAr(x.ends_at)}. {x.body}</Notice>)}
      <View style={{ flexDirection: 'row', gap: 10 }}><Quick t="الكهرباء والماء" I={Zap} tab="utilities" /><Quick t="ضمان العقار" I={ShieldCheck} tab="warranty" /><Quick t="سجل الصيانة" I={FileClock} tab="log" /></View>
      {open.length > 0 && <T w="b" size={17}>طلباتي الجارية</T>}{open.slice(0, 3).map((x) => <RequestCard key={x.id} x={x} />)}{!!q.data?.length && <Button title={`كل طلباتي (${q.data.length})`} variant="ghost" onPress={() => r.push('/services/requests' as never)} />}
      <T w="b" size={17}>اطلب خدمة</T><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{k.data.cats.filter((x) => x.kind !== 'emergency').map((x) => { const I = icons[x.icon] ?? icons.wrench!; return <Card key={x.id} onPress={() => go(x)} label={x.name_ar} style={{ flexBasis: '47%', flexGrow: 1, gap: 8, alignItems: 'flex-start', padding: 14 }}><View style={s.icon}><I size={21} color={c.navy} /></View><T w="s">{x.name_ar}</T></Card>; })}</View></>}</Screen>;
}
