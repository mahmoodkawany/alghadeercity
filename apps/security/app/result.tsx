import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CircleAlert, CircleCheck, CircleX } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { dateTimeAr, denyReason, errorMessage, visitType, type ScanResult } from '@alghadeer/shared';
import { useAct, useSession } from '@/session';
import { rpc } from '@/supabase';
import { status } from '@/theme';
import { Button, Card, Loading, Note, Row, Screen, T } from '@/ui';
export default function Result() {
  const { input, k } = useLocalSearchParams<{ input: string; k: string }>(), r = useRouter(), { online, offlineText } = useSession(), { act, busy } = useAct(), [done, setDone] = useState('');
  // النتيجة لا تُخزن: كل مسح يُتحقق منه في الخادم من جديد، ولا شيء يظهر أخضر دون رده
  const q = useQuery({ queryKey: ['scan', input, k], enabled: online && !done, gcTime: 0, staleTime: Infinity, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, queryFn: () => rpc<ScanResult>('guard_scan', { p_input: input }) });
  const next = <><Button title="مسح رمز آخر" onPress={() => r.replace('/scan')} /><Button title="الرئيسية" variant="ghost" onPress={() => r.dismissTo('/')} /></>;
  if (done) return <Screen title="تم"><Banner tone="green" title={done} />{next}</Screen>;
  if (!online) return <Screen title="تعذر التحقق"><Banner tone="yellow" title="لا يمكن تأكيد التصريح الآن" /><Note tone="red">{offlineText}</Note>{next}</Screen>;
  if (q.error) return <Screen title="تعذر التحقق"><Banner tone="yellow" title="لم يتم التحقق" /><Note>{errorMessage(q.error)}</Note><Button title="إعادة المحاولة" onPress={() => void q.refetch()} />{next}</Screen>;
  const x = q.data;
  if (!x) return <Screen title="جارٍ التحقق"><Loading /></Screen>;
  const exit = x.mode === 'exit', confirm = async () => { const ok = await act(async () => { await (exit ? rpc('guard_confirm_exit', { p_entry: x.entry_id }) : rpc('guard_confirm_entry', { p_input: input })); return true; }); if (ok) setDone(exit ? 'سُجل الخروج' : 'سُجل الدخول'); };
  const reason = x.reason ? denyReason[x.reason] ?? errorMessage({ message: x.reason }) : '';
  return <Screen title="نتيجة التحقق">
    <Banner tone={x.result} title={x.result === 'red' ? 'مرفوض' : x.result === 'yellow' ? 'يحتاج مراجعة الإدارة' : exit ? 'داخل المجمع: سجّل خروجه' : 'تصريح صالح'} sub={x.result !== 'green' ? reason : undefined} />
    {x.result === 'red' ? <Card>{x.code && <Row k="رقم التصريح" v={x.code} />}{x.valid_from && <Row k="يبدأ" v={dateTimeAr(x.valid_from)} />}{x.gate_name && <Row k="بوابته المسموحة" v={x.gate_name} />}<T>لا تسمح بالدخول.</T></Card>
      : <Card><Row k="الزائر" v={x.visitor_name ?? ''} /><Row k="المنزل" v={x.property ?? '—'} /><Row k="القطاع" v={x.block ?? '—'} /><Row k="الزقاق" v={x.street ?? '—'} />{x.host && <Row k="المضيف" v={x.host} />}<Row k="نوع الزيارة" v={visitType[x.visit_type ?? ''] ?? '—'} /><Row k="عدد الأشخاص" v={x.visitors ?? 1} /><Row k="السيارة" v={x.plate || '—'} />{x.valid_to && <Row k="صالح حتى" v={dateTimeAr(x.valid_to)} />}{x.code && <Row k="رقم التصريح" v={x.code} />}{x.note ? <Row k="ملاحظة" v={x.note} /> : null}</Card>}
    {x.result === 'green' && <Button big title={exit ? 'تأكيد الخروج' : 'تأكيد الدخول'} variant="green" busy={busy} onPress={() => void confirm()} />}
    {next}
  </Screen>;
}
function Banner({ tone, title, sub }: { tone: keyof typeof status; title: string; sub?: string }) {
  const I = tone === 'green' ? CircleCheck : tone === 'red' ? CircleX : CircleAlert;
  return <View accessibilityRole="alert" style={{ backgroundColor: status[tone], borderRadius: 20, padding: 22, alignItems: 'center', gap: 8 }}><I size={64} color="#fff" /><T center w="b" size={24} color="#fff">{title}</T>{!!sub && <T center size={18} color="#fff">{sub}</T>}</View>;
}
