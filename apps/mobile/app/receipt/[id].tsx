import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { colors as c, currencyName, dateTimeAr, methodLabel, num, paymentStatus, type Payment } from '@alghadeer/shared';
import { qrSvg, shareReceipt, verifyUrl } from '@/receipt';
import { useAct } from '@/session';
import { supabase } from '@/supabase';
import { Badge, Button, Card, ErrorView, Logo, Notice, Row, Screen, Skeleton, T } from '@/ui';
export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>(), { act, busy } = useAct(), [qr, setQr] = useState(''), q = useQuery({ queryKey: ['my', 'payment', id], refetchInterval: 15_000, queryFn: async () => { const { data, error } = await supabase.from('v_payments').select('*').eq('id', id).single(); if (error) throw error; return data as Payment; } }), p = q.data;
  useEffect(() => { if (p?.verify_token) void qrSvg(verifyUrl(p)).then(setQr); }, [p]);
  if (q.error) return <Screen title="الدفعة"><ErrorView error={q.error} retry={() => q.refetch()} /></Screen>; if (!p) return <Screen title="الدفعة"><Skeleton h={320} /></Screen>; const demo = !!p.receipt_snapshot?.is_demo;
  return <Screen title={p.receipt_number ? 'وصل الدفع' : 'حالة الدفعة'} refresh={() => q.refetch()} footer={p.receipt_number ? <Button title="حفظ الوصل PDF أو مشاركته" busy={busy} onPress={() => act(() => shareReceipt(p))} /> : undefined}><Card style={{ gap: 6 }}><Logo />{demo && <Notice>وصل تجريبي بلا قيمة مالية.</Notice>}{p.refunded > 0 && <Notice>استُرد من هذه الدفعة {num(p.refunded)} {currencyName(p.currency)}.</Notice>}<T center w="b" size={34} style={{ lineHeight: 56 }}>{num(p.amount)} <T size={16}>{currencyName(p.currency)}</T></T><Row k="الحالة" v={<Badge map={paymentStatus} value={p.status} />} />{p.receipt_number && <Row k="رقم الوصل" v={p.receipt_number} />}<Row k="العملية" v={p.code} /><Row k="طريقة الدفع" v={methodLabel[p.method]!} /><Row k="العقد" v={p.contract_code ?? '—'} /><Row k="القطعة" v={p.property_number} /><Row k="التاريخ" v={dateTimeAr(p.confirmed_at ?? p.created_at)} last />{qr !== '' && <View style={{ alignItems: 'center', gap: 8, paddingTop: 10 }}><SvgXml xml={qr} width={130} height={130} /><T center size={13} color={c.muted}>امسح الرمز للتحقق من صحة الوصل.</T></View>}</Card>{p.status === 'pending' && <Notice tone="info">بانتظار تأكيد المحاسب. يصدر الوصل بعد التأكد من وصول المبلغ.</Notice>}{p.status === 'initiated' && <Notice tone="info">لم يصل تأكيد مزود الدفع بعد.</Notice>}{['failed', 'canceled'].includes(p.status) && <Notice tone="danger">لم تكتمل الدفعة، ولم يتغير رصيدك.</Notice>}</Screen>;
}
