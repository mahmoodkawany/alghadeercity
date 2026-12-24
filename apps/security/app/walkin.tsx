import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { approvalState, dateTimeAr, errorMessage } from '@alghadeer/shared';
import { useAct } from '@/session';
import { rpc } from '@/supabase';
import { status, useTheme } from '@/theme';
import { Button, Card, Chip, Input, Note, Screen, T } from '@/ui';
interface Home_ { id: string; reachable: boolean; property: string; block: string; street: string | null }
interface Req { id: string; code: string; visitor_name: string; visitors: number; plate: string | null; reason: string; created_at: string; expires_at: string; property: string; status: string; decision_note: string | null }
export default function WalkIn() {
  const { t } = useTheme(), { act, busy } = useAct(), [num, setNum] = useState(''), [home, setHome] = useState(''), [name, setName] = useState(''), [phone, setPhone] = useState(''), [n, setN] = useState('1'), [plate, setPlate] = useState(''), [reason, setReason] = useState('');
  const homes = useQuery({ queryKey: ['home', num], enabled: num.trim().length > 0, queryFn: () => rpc<Home_[]>('guard_find_property', { p_number: num }) });
  const reqs = useQuery({ queryKey: ['approvals'], refetchInterval: 5_000, queryFn: () => rpc<Req[]>('guard_approvals') });
  const sel = homes.data?.find((h) => h.id === home) ?? (homes.data?.length === 1 ? homes.data[0] : undefined);
  const send = async () => { const ok = await act(async () => { await rpc('guard_request_entry', { p_property: sel!.id, p_name: name, p_phone: phone || null, p_visitors: Number(n), p_plate: plate || null, p_reason: reason }); return true; }); if (ok) { setNum(''); setHome(''); setName(''); setPhone(''); setN('1'); setPlate(''); setReason(''); } };
  return <Screen title="زائر دون تصريح" refresh={() => void reqs.refetch()}>
    {reqs.data?.map((x) => { const s = x.status === 'pending' && new Date(x.expires_at) < new Date() ? 'expired' : x.status; return <Card key={x.id} style={{ borderColor: s === 'approved' ? status.green : s === 'rejected' ? status.red : t.line, borderWidth: 2 }}><T w="b" size={18}>{x.visitor_name}، المنزل {x.property}</T><T w="b" color={s === 'approved' ? status.green : s === 'rejected' ? status.red : t.gold}>{approvalState[s]?.[0]}</T><T size={13} color={t.muted}>{x.reason}، {dateTimeAr(x.created_at)}</T>{x.decision_note && <T>ملاحظة الساكن: {x.decision_note}</T>}{s === 'approved' && <Button title="تأكيد الدخول" variant="green" busy={busy} onPress={() => void act(() => rpc('guard_confirm_walkin', { p_request: x.id }))} />}{s === 'pending' && <Button title="إلغاء الطلب" variant="ghost" busy={busy} onPress={() => void act(() => rpc('guard_cancel_request', { p_request: x.id }))} />}</Card>; })}
    <Card style={{ gap: 12 }}><T w="b" size={18}>طلب جديد</T><T color={t.muted}>لا دخول قبل موافقة الساكن.</T>
      <Input label="رقم المنزل" value={num} onChangeText={(v) => { setNum(v); setHome(''); }} autoCorrect={false} />
      {homes.error && <Note tone="red">{errorMessage(homes.error)}</Note>}
      {homes.data && !homes.data.length && <Note>لا يوجد منزل بهذا الرقم.</Note>}
      {!!homes.data?.length && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{homes.data.map((h) => <Chip key={h.id} title={`${h.property}، قطاع ${h.block}${h.street ? `، ${h.street}` : ''}`} on={sel?.id === h.id} onPress={() => setHome(h.id)} />)}</View>}
      {sel && !sel.reachable && <Note>لا حساب ساكن لهذا المنزل. اتصل بالإدارة.</Note>}
      <Input label="اسم الزائر" value={name} onChangeText={setName} maxLength={120} />
      <Input label="سبب الزيارة" value={reason} onChangeText={setReason} maxLength={300} />
      <Input label="رقم الهاتف (اختياري)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" ltr />
      <Input label="عدد الأشخاص" value={n} onChangeText={(v) => setN(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={3} />
      <Input label="رقم السيارة (اختياري)" value={plate} onChangeText={setPlate} maxLength={30} />
      <Button title="إرسال الطلب للساكن" busy={busy} disabled={!sel?.reachable || name.trim().length < 2 || reason.trim().length < 2 || !(Number(n) > 0)} onPress={() => void send()} />
    </Card>
  </Screen>;
}
