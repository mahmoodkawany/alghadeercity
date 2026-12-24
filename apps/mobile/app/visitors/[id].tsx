import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import * as Sharing from 'expo-sharing';
import QRCode from 'qrcode';
import { useRef } from 'react';
import { Linking, Platform, Share, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import { colors as c, dateTimeAr, passState, visitType, type VisitorPass } from '@alghadeer/shared';
import { ask, say, useAct } from '@/session';
import { rpc, SITE, supabase } from '@/supabase';
import { Badge, Button, Card, Empty, ErrorView, Logo, Notice, Row, Screen, Skeleton, T } from '@/ui';
function Qr({ value, size = 230 }: { value: string; size?: number }) {
  const m = QRCode.create(value, { errorCorrectionLevel: 'M' }).modules, n = m.size + 8;
  let d = ''; for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return <View accessibilityRole="image" accessibilityLabel="رمز QR للتصريح" style={{ alignSelf: 'center' }}><Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}><Rect width={n} height={n} fill="#fff" /><Path d={d} fill="#000" /></Svg></View>;
}
export default function PassCard() {
  const id = useLocalSearchParams<{ id: string }>().id, { act, busy } = useAct(), shot = useRef<React.ComponentRef<typeof View>>(null);
  const q = useQuery({ queryKey: ['my', 'pass', id], refetchInterval: 15_000, queryFn: async () => { const [a, b] = await Promise.all([supabase.from('v_visitor_passes').select('*').eq('id', id).maybeSingle(), supabase.from('visitor_pass_tokens').select('token').eq('pass_id', id).maybeSingle()]); if (a.error) throw a.error; if (b.error) throw b.error; return { p: a.data as VisitorPass | null, token: b.data?.token as string | undefined }; } });
  if (q.error) return <Screen title="بطاقة الزيارة"><ErrorView error={q.error} retry={() => q.refetch()} /></Screen>;
  if (!q.data) return <Screen title="بطاقة الزيارة"><Skeleton h={420} /></Screen>;
  const { p, token } = q.data;
  if (!p) return <Screen title="بطاقة الزيارة"><Empty title="التصريح غير موجود" /></Screen>;
  const live = ['pending', 'approved'].includes(p.state), link = token ? `${SITE}/pass/${token}` : '';
  const text = `تصريح دخول مدينة الغدير\nالزائر: ${p.visitor_name}\nرقم التصريح: ${p.code}\nمن ${dateTimeAr(p.valid_from)} إلى ${dateTimeAr(p.valid_to)}\nافتح الرابط وأبرز الرمز للحارس:\n${link}`;
  const whatsapp = () => { const digits = (p.visitor_phone ?? '').replace(/\D/g, ''), to = /^07\d{9}$/.test(digits) ? `964${digits.slice(1)}` : /^9647\d{9}$/.test(digits) ? digits : ''; void Linking.openURL(`https://wa.me/${to}?text=${encodeURIComponent(text)}`).catch(() => say('تعذر فتح واتساب')); };
  const image = async () => { try { await Sharing.shareAsync(await captureRef(shot, { format: 'png', quality: 1 }), { mimeType: 'image/png', dialogTitle: 'حفظ أو مشاركة البطاقة' }); } catch { say('تعذر إنشاء الصورة'); } };
  return <Screen title="بطاقة الزيارة" refresh={() => q.refetch()}>
    <View ref={shot} collapsable={false} style={{ backgroundColor: '#fff', borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: c.line }}>
      <View style={{ backgroundColor: c.navy, padding: 16 }}><Logo light /></View>
      <View style={{ padding: 18, gap: 10 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><T w="b" size={20} style={{ flex: 1 }}>{p.visitor_name}</T><Badge map={p.inside ? { inside: ['داخل المجمع', 'success'] } : passState} value={p.inside ? 'inside' : p.state} /></View>
        {token && (live || p.inside) && <Qr value={`AGP1:${token}`} />}
        <View><Row k="رقم التصريح" v={p.code} /><Row k="المنزل" v={p.property_number} /><Row k="القطاع" v={p.block_name} /><Row k="الزقاق" v={p.street_name ?? '—'} /><Row k="من" v={dateTimeAr(p.valid_from)} /><Row k="إلى" v={dateTimeAr(p.valid_to)} /><Row k="البوابة" v={p.gate_name ?? 'كل البوابات'} last /></View></View>
    </View>
    {p.state === 'pending' && <Notice>بانتظار موافقة الإدارة. لا يُقبل عند البوابة قبلها.</Notice>}
    {p.decision_note && <Notice tone="danger">{p.decision_note}</Notice>}
    {live && link !== '' && <><Button title="إرسال بواتساب" variant="gold" onPress={whatsapp} />{Platform.OS !== 'web' && <Button title="حفظ أو مشاركة كصورة" variant="ghost" onPress={() => void image()} />}<Button title="مشاركة الرابط الآمن" variant="ghost" onPress={() => void Share.share({ message: text }).catch(() => {})} /></>}
    <Card><Row k="نوع الزيارة" v={visitType[p.visit_type] ?? p.visit_type} /><Row k="عدد الأشخاص" v={p.visitors} />{p.plate && <Row k="السيارة" v={p.plate} />}<Row k="مرات الدخول" v={`${p.uses_count}${p.max_uses ? ` من ${p.max_uses}` : ''}`} last /></Card>
    {live && <Button title="إلغاء التصريح" variant="danger" busy={busy} onPress={async () => { if (await ask('إلغاء التصريح؟', `لن يتمكن ${p.visitor_name} من الدخول بهذا الرمز.`, 'إلغاء التصريح', true)) await act(() => rpc('cancel_visitor_pass', { p_pass: p.id })); }} />}
  </Screen>;
}
