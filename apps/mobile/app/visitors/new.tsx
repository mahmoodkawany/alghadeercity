import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { colors as c, visitType } from '@alghadeer/shared';
import { WhenPicker } from '@/services';
import { useAct } from '@/session';
import { PROJECT, rpc, supabase } from '@/supabase';
import { Button, Chip, Empty, Input, Notice, Screen, Skeleton, T } from '@/ui';
import { usePlaces } from '@/visitors';
const hours = [0, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
const lens: [number, string][] = [[2, 'لساعتين'], [4, '4 ساعات'], [8, '8 ساعات'], [24, 'يوم'], [72, '3 أيام'], [168, 'أسبوع']];
const Wrap = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
export default function NewPass() {
  const r = useRouter(), { act, busy } = useAct(), places = usePlaces();
  const [prop, setProp] = useState(''), [type, setType] = useState('family'), [name, setName] = useState(''), [phone, setPhone] = useState(''), [n, setN] = useState('1'), [plate, setPlate] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [gate, setGate] = useState(''), [multi, setMulti] = useState(false), [note, setNote] = useState(''), [now, setNow] = useState('');
  const gates = useQuery({ queryKey: ['my', 'gates'], queryFn: async () => { const { data, error } = await supabase.from('compound_gates').select('id,name,number').eq('project_id', PROJECT).eq('is_open', true).order('number'); if (error) throw error; return data; } });
  const policy = useQuery({ queryKey: ['my', 'visit-policy'], queryFn: async () => (await supabase.from('visitor_policies').select('allow_multi_entry,review_above_persons,review_all').eq('project_id', PROJECT).maybeSingle()).data });
  const pid = prop || (places.data?.[0]?.id ?? ''), count = Number(n), ordered = !!from && !!to && new Date(to) > new Date(from), recurring = type === 'recurring';
  const send = async () => { const id = await act(() => rpc<string>('create_visitor_pass', { p_property: pid, p_name: name, p_phone: phone || null, p_visitors: count, p_type: type, p_plate: plate || null, p_from: from, p_to: to, p_gate: gate || null, p_multi: multi || recurring, p_note: note || null })); if (id) r.replace(`/visitors/${id}` as never); };
  if (!places.data) return <Screen title="تصريح جديد"><Skeleton h={300} /></Screen>;
  if (!places.data.length) return <Screen title="تصريح جديد"><Empty title="لا منزل مرتبط بحسابك" body="راجع الإدارة لربط حسابك بمنزل وتخويله." /></Screen>;
  return <Screen title="تصريح جديد" footer={<Button title="إصدار التصريح" variant="gold" busy={busy} disabled={name.trim().length < 2 || !(count > 0) || !ordered} onPress={send} />}>
    <T w="m">المنزل</T><Wrap>{places.data.map((p) => <Chip key={p.id} title={`${p.number}، قطاع ${p.block_name}${p.street_name ? `، ${p.street_name}` : ''}`} on={pid === p.id} onPress={() => setProp(p.id)} />)}</Wrap>
    <T w="m">نوع الزيارة</T><Wrap>{Object.entries(visitType).filter(([k]) => k !== 'walkin').map(([k, t]) => <Chip key={k} title={t} on={type === k} onPress={() => setType(k)} />)}</Wrap>
    <Input label="اسم الزائر" value={name} onChangeText={setName} maxLength={120} />
    <Input label="رقم هاتف الزائر (عند الحاجة)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={20} ltr />
    <Input label="عدد الأشخاص" value={n} onChangeText={(v) => setN(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={3} />
    <Input label="رقم السيارة (اختياري)" value={plate} onChangeText={setPlate} maxLength={30} />
    <T w="m">بداية الزيارة</T><Wrap><Chip title="من الآن" on={now !== '' && from === now} onPress={() => { const x = new Date().toISOString(); setNow(x); setFrom(x); }} /></Wrap><WhenPicker value={from === now ? '' : from} onChange={setFrom} hours={hours} count={14} />
    <T w="m">نهاية الزيارة</T>{!!from && <Wrap>{lens.map(([h, t]) => { const x = new Date(new Date(from).getTime() + h * 36e5).toISOString(); return <Chip key={h} title={t} on={to === x} onPress={() => setTo(x)} />; })}</Wrap>}<WhenPicker value={to.endsWith('Z') ? '' : to} onChange={setTo} hours={hours} count={recurring ? 30 : 14} />
    {!!from && !!to && !ordered && <Notice tone="danger">وقت النهاية يجب أن يكون بعد البداية.</Notice>}
    <T w="m">البوابة المسموحة</T><Wrap><Chip title="كل البوابات" on={!gate} onPress={() => setGate('')} />{gates.data?.map((g) => <Chip key={g.id} title={g.name} on={gate === g.id} onPress={() => setGate(g.id)} />)}</Wrap>
    {recurring ? <T size={13} color={c.muted}>الزيارة المتكررة تسمح بالدخول عدة مرات خلال المدة المحددة.</T> : policy.data?.allow_multi_entry && <><T w="m">مرات الدخول</T><Wrap><Chip title="مرة واحدة" on={!multi} onPress={() => setMulti(false)} /><Chip title="عدة مرات" on={multi} onPress={() => setMulti(true)} /></Wrap></>}
    <Input label="ملاحظات للحراسة (اختياري)" value={note} onChangeText={setNote} maxLength={300} multiline />
    {policy.data && (policy.data.review_all || count > policy.data.review_above_persons) && <Notice>هذا التصريح يحتاج موافقة الإدارة قبل أن يُقبل عند البوابة.</Notice>}
  </Screen>;
}
