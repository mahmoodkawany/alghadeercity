import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { approvalState, colors as c, dateTimeAr, passState, visitType } from '@alghadeer/shared';
import { useAct } from '@/session';
import { rpc } from '@/supabase';
import { Badge, Button, Card, Chip, Empty, ErrorView, Input, Screen, Skeleton, T } from '@/ui';
import { passBucket, useApprovals, useInsideWalkins, usePasses, usePlaces } from '@/visitors';
const tabs = [['next', 'القادمة'], ['inside', 'داخل المجمع'], ['ask', 'طلبات الموافقة'], ['past', 'السابقة'], ['dead', 'الملغاة والمنتهية']] as const;
export default function Visitors() {
  const r = useRouter(), { act, busy } = useAct(), places = usePlaces(), q = usePasses(), a = useApprovals(), w = useInsideWalkins(), [tab, setTab] = useState<(typeof tabs)[number][0]>('next'), [note, setNote] = useState('');
  const waiting = a.data?.filter((x) => x.state === 'pending') ?? [], list = q.data?.filter((p) => passBucket(p) === tab) ?? [], walk = tab === 'inside' ? w.data ?? [] : [];
  const decide = async (id: string, ok: boolean) => { await act(async () => { await rpc('decide_walkin', { p_request: id, p_approve: ok, p_note: note || null }); setNote(''); return true; }); };
  if (places.data && !places.data.length && !q.data?.length) return <Screen title="زواري"><Empty title="لا يمكنك إصدار تصاريح بعد" body="يلزم أن يكون حسابك مرتبطاً بمنزل ومخولاً بإصدار التصاريح." action="التواصل مع الإدارة" onPress={() => r.push('/support')} /></Screen>;
  return <Screen title="زواري" refresh={() => { void q.refetch(); void a.refetch(); void w.refetch(); }}>
    <Button title="تصريح زيارة جديد" variant="gold" onPress={() => r.push('/visitors/new')} />
    {waiting.length > 0 && tab !== 'ask' && <Card onPress={() => setTab('ask')} label="طلب دخول بانتظارك" style={{ borderColor: c.gold, borderWidth: 2 }}><T w="b">زائر عند البوابة ينتظر ردك ({waiting.length})</T></Card>}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{tabs.map(([k, t]) => <Chip key={k} title={k === 'ask' && waiting.length ? `${t} (${waiting.length})` : t} on={tab === k} onPress={() => setTab(k)} />)}</View>
    {q.error ? <ErrorView error={q.error} retry={() => q.refetch()} /> : !q.data ? <Skeleton h={200} /> : tab === 'ask' ? (!a.data?.length ? <Empty title="لا طلبات" body="إذا وصل زائر دون تصريح، يظهر طلبه هنا للموافقة أو الرفض." /> : a.data.map((x) => <Card key={x.id} style={{ gap: 10 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><T w="b" style={{ flex: 1 }}>{x.visitor_name}{x.visitors > 1 ? ` (${x.visitors})` : ''}</T><Badge map={approvalState} value={x.state} /></View><T>{x.reason}</T><T size={13} color={c.muted}>المنزل {x.property_number}، {x.gate_name}، {dateTimeAr(x.created_at)}{x.plate ? `، المركبة ${x.plate}` : ''}</T>{x.state === 'pending' && <><Input label="ملاحظة للحارس (اختياري)" value={note} onChangeText={setNote} maxLength={200} /><Button title="أوافق على دخوله" busy={busy} onPress={() => void decide(x.id, true)} /><Button title="أرفض" variant="danger" busy={busy} onPress={() => void decide(x.id, false)} /></>}</Card>))
      : !list.length && !walk.length ? <Empty title={tab === 'next' ? 'لا زيارات قادمة' : tab === 'inside' ? 'لا زوار داخل المجمع الآن' : 'لا يوجد شيء هنا'} /> : <>{list.map((p) => <Card key={p.id} onPress={() => r.push(`/visitors/${p.id}` as never)} label={`تصريح ${p.visitor_name}`} style={{ gap: 6 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><T w="b" style={{ flex: 1 }}>{p.visitor_name}{p.visitors > 1 ? ` (${p.visitors})` : ''}</T><Badge map={p.inside ? { inside: ['داخل المجمع', 'success'] } : passState} value={p.inside ? 'inside' : p.state} /></View><T size={13} color={c.muted}>{visitType[p.visit_type]}، المنزل {p.property_number}</T><T size={13} color={c.muted}>من {dateTimeAr(p.valid_from)} إلى {dateTimeAr(p.valid_to)}</T></Card>)}
        {walk.map((x) => <Card key={x.id} style={{ gap: 6 }}><T w="b">{x.visitor_name}</T><T size={13} color={c.muted}>دخل من {x.gate_name}، {dateTimeAr(x.at)}، دون تصريح مسبق</T></Card>)}</>}
  </Screen>;
}
