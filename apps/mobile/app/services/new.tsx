import { useLocalSearchParams, useRouter } from 'expo-router';
import { Camera, Images, Video, X } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { colors as c, errorMessage, uuid } from '@alghadeer/shared';
import { pickMedia, uploadService, type Picked } from '@/files';
import { EmergencyCall, NoProperty, PropertyPicker, useCatalog, useMyProperties, WhenPicker } from '@/services';
import { say, useAct, useSession } from '@/session';
import { rpc } from '@/supabase';
import { Button, Card, Chip, Empty, ErrorView, Input, Notice, Screen, Skeleton, T } from '@/ui';
const where = ['المطبخ', 'الحمام', 'غرفة نوم', 'الصالة', 'السطح', 'الحديقة', 'أمام الدار'];
export default function NewRequest() {
  const a = useLocalSearchParams<{ category?: string; property?: string; issue?: string }>(), r = useRouter(), { session, profile } = useSession(), { act, busy } = useAct(), p = useMyProperties(), k = useCatalog(), [key] = useState(uuid);
  const [prop, setProp] = useState(a.property ?? ''), [issue, setIssue] = useState(a.issue ?? ''), [loc, setLoc] = useState(''), [desc, setDesc] = useState(''), [pr, setPr] = useState('normal'), [at, setAt] = useState(''), [phone, setPhone] = useState(''), [files, setFiles] = useState<Picked[]>([]), [step, setStep] = useState('');
  const err = p.error ?? k.error; if (err) return <Screen title="طلب خدمة"><ErrorView error={err} retry={() => { void p.refetch(); void k.refetch(); }} /></Screen>; if (!p.data || !k.data) return <Screen title="طلب خدمة"><Skeleton h={400} /></Screen>;
  if (!p.data.length) return <Screen title="طلب خدمة"><NoProperty go={() => r.push('/support')} /></Screen>;
  const cat = k.data.cats.find((x) => x.id === a.category); if (!cat || ['permit', 'vehicle'].includes(cat.kind)) return <Screen title="طلب خدمة"><Empty title="هذه الخدمة غير متاحة حالياً" action="كل الخدمات" onPress={() => r.replace('/services' as never)} /></Screen>;
  const em = cat.kind === 'emergency', talk = cat.kind === 'complaint', issues = k.data.issues.filter((x) => x.category_id === cat.id), pid = p.data.some((x) => x.id === prop) ? prop : p.data[0]!.id, ready = (!issues.length || issue !== '') && desc.trim().length >= 5;
  const add = async (from: 'photo' | 'video' | 'library') => { try { const l = await pickMedia(from); setFiles((f) => [...f, ...l].slice(0, 10)); } catch (e) { say('تعذرت إضافة الملف', errorMessage(e)); } };
  const send = async () => {
    const x = await act(() => rpc<{ id: string; code: string }>('create_service_request', { p_property: pid, p_category: cat.id, p_issue: issue || null, p_location: loc, p_description: desc, p_priority: em ? 'emergency' : pr, p_preferred_at: at || null, p_phone: phone || null, p_idempotency_key: key })); if (!x) return;
    // الطلب محفوظ الآن. فشل مرفق لا يلغيه، ويمكن إضافته من صفحة الطلب.
    let bad = 0; for (let i = 0; i < files.length; i++) { setStep(`جارٍ رفع الملف ${i + 1} من ${files.length}`); try { await uploadService(session!.user.id, x.id, files[i]!); } catch { bad++; } } setStep('');
    say(`رقم طلبك ${x.code}`, bad ? `وصل طلبك إلى الإدارة، ولم يُرفع ${bad} من المرفقات. أضفها من صفحة الطلب.` : 'وصل طلبك إلى الإدارة. نبلغك بكل تحديث.'); r.replace(`/service/${x.id}` as never);
  };
  return <Screen title={cat.name_ar} footer={<>{step !== '' && <T center>{step}</T>}<Button title={em ? 'إرسال البلاغ الآن' : talk ? 'إرسال' : 'إرسال الطلب'} variant={em ? 'primary' : 'gold'} busy={busy || step !== ''} disabled={!ready} onPress={send} /></>}>
    {em && <><Notice tone="danger">عند الخطر على الحياة ابتعد عن المكان واتصل أولاً، ثم أرسل البلاغ.</Notice><EmergencyCall /></>}
    <Card style={{ gap: 10 }}><T w="b">العقار</T><PropertyPicker list={p.data} value={pid} onChange={setProp} /></Card>
    {issues.length > 0 && <Card style={{ gap: 10 }}><T w="b">{talk ? 'نوع الرسالة' : em ? 'نوع الخطر' : 'نوع العطل'}</T><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{issues.map((x) => <Chip key={x.id} title={x.name_ar} on={issue === x.id} onPress={() => setIssue(x.id)} />)}</View></Card>}
    {!talk && <Card style={{ gap: 10 }}><Input label={cat.scope === 'unit' ? 'المكان داخل العقار' : 'أين المشكلة؟'} value={loc} onChangeText={setLoc} maxLength={200} placeholder={cat.scope === 'unit' ? 'مثلاً: حمام الطابق الأول' : 'مثلاً: أول الزقاق 5'} />{cat.scope === 'unit' && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{where.map((x) => <Chip key={x} title={x} on={loc === x} onPress={() => setLoc(x)} />)}</View>}</Card>}
    <Input label={talk ? 'اكتب رسالتك' : 'وصف المشكلة'} value={desc} onChangeText={setDesc} multiline maxLength={2000} placeholder={talk ? undefined : 'ماذا يحدث؟ ومنذ متى؟'} />
    <Card style={{ gap: 12 }}><T w="b">صور أو فيديو</T><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{([['photo', 'تصوير', Camera], ...(Platform.OS === 'android' ? [['video', 'فيديو', Video] as const] : []), ['library', 'من الهاتف', Images]] as const).map(([v, t, I]) => <View key={v} style={{ flexGrow: 1 }}><Button title={t} variant="ghost" icon={I} onPress={() => void add(v)} /></View>)}</View>{files.map((f, i) => <View key={f.uri} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><T style={{ flex: 1 }}>{f.name} {i + 1}</T><Pressable accessibilityRole="button" accessibilityLabel={`حذف ${f.name} ${i + 1}`} hitSlop={10} onPress={() => setFiles(files.filter((_, j) => j !== i))}><X size={20} color={c.danger} /></Pressable></View>)}<T size={13} color={c.muted}>اختياري. حتى 10 ملفات، والملف الواحد حتى 50 ميغابايت.</T></Card>
    {!em && !talk && <><Card style={{ gap: 10 }}><T w="b">الوقت المناسب للزيارة</T><WhenPicker value={at} onChange={setAt} hours={[9, 11, 13, 15, 17, 19]} optional /><T size={13} color={c.muted}>تؤكد الإدارة الموعد النهائي.</T></Card><Card style={{ gap: 10 }}><T w="b">الأولوية</T><View style={{ flexDirection: 'row', gap: 8 }}>{[['low', 'يمكن أن تنتظر'], ['normal', 'عادية'], ['high', 'مستعجلة']].map(([v, t]) => <Chip key={v} title={t!} on={pr === v} onPress={() => setPr(v!)} />)}</View></Card></>}
    {!talk && <Input label="هاتف آخر للتواصل (اختياري)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" ltr maxLength={20} placeholder={profile?.phone} />}
    {cat.billing === 'warranty' && <T size={13} color={c.muted}>إن شمل الضمان العطل فالإصلاح مجاني. وإلا تصلك التكلفة أولاً ولا يبدأ العمل إلا بموافقتك.</T>}{cat.billing === 'paid' && <T size={13} color={c.muted}>هذه خدمة مدفوعة. تصلك التكلفة أولاً ولا يبدأ العمل إلا بموافقتك.</T>}</Screen>;
}
