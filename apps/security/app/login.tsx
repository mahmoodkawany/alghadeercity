import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '@alghadeer/shared';
import { useSession } from '@/session';
import { phoneOf, PROJECT, supabase } from '@/supabase';
import { useTheme } from '@/theme';
import { Button, Input, Note, T } from '@/ui';
export default function Login() {
  const { t } = useTheme(), i = useSafeAreaInsets(), { ended } = useSession(), [phone, setPhone] = useState(''), [password, setPassword] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [help, setHelp] = useState(false);
  const contact = useQuery({ queryKey: ['contact'], queryFn: async () => { const { data } = await supabase.from('app_settings').select('key,value').eq('project_id', PROJECT).in('key', ['contact.security', 'contact.phone']); const m = Object.fromEntries((data ?? []).map((x) => [x.key, String(x.value ?? '')])); return m['contact.security'] || m['contact.phone'] || ''; } });
  const submit = async () => { const p = phoneOf(phone); if (!p) return setError('اكتب رقم الهاتف بصيغة 07XXXXXXXXX.'); setBusy(true); setError('');
    const { error: e } = await supabase.auth.signInWithPassword({ phone: p, password }); setBusy(false);
    if (e) setError(e.message === 'Invalid login credentials' || (e as { code?: string }).code === 'invalid_credentials' ? 'رقم الهاتف أو كلمة المرور غير صحيحة.' : errorMessage(e)); };
  return <ScrollView keyboardShouldPersistTaps="handled" style={{ backgroundColor: t.bg }} contentContainerStyle={{ padding: 24, paddingTop: i.top + 56, gap: 18 }}>
    <View style={{ alignItems: 'center', gap: 8, marginBottom: 12 }}><View style={{ width: 92, height: 92, borderRadius: 24, backgroundColor: t.head, borderWidth: 2, borderColor: t.gold, alignItems: 'center', justifyContent: 'center' }}><ShieldCheck size={50} color={t.gold} /></View><T center w="b" size={26}>أمن مدينة الغدير</T><T center color={t.muted}>Al Ghadeer Security</T></View>
    {(error || ended) !== '' && <Note tone="red">{error || ended}</Note>}
    <Input label="رقم الهاتف" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={16} ltr />
    <Input label="كلمة المرور" value={password} onChangeText={setPassword} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} ltr onSubmitEditing={() => void submit()} right={<Pressable accessibilityRole="button" accessibilityLabel={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'} onPress={() => setShow(!show)} style={{ width: 58, height: 58, borderRadius: 14, borderWidth: 1.5, borderColor: t.line, alignItems: 'center', justifyContent: 'center' }}>{show ? <EyeOff color={t.text} /> : <Eye color={t.text} />}</Pressable>} />
    <Button title="تسجيل الدخول" busy={busy} disabled={!phone || !password} onPress={() => void submit()} />
    <Button title="نسيت كلمة المرور؟ تواصل مع الإدارة" variant="ghost" onPress={() => setHelp(true)} />
    {help && <View style={{ gap: 10 }}><T center color={t.muted}>كلمة المرور يعيد تعيينها مدير النظام فقط.</T>{contact.data ? <Button title={`اتصل بالإدارة ${contact.data}`} variant="ghost" onPress={() => void Linking.openURL(`tel:${contact.data}`)} /> : <T center color={t.muted}>راجع إدارة المجمع.</T>}</View>}
  </ScrollView>;
}
