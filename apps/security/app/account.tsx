import { useQuery } from '@tanstack/react-query';
import { UserRound } from 'lucide-react-native';
import { Image, View } from 'react-native';
import { useSession } from '@/session';
import { supabase } from '@/supabase';
import { useTheme } from '@/theme';
import { Button, Card, Loading, Row, Screen } from '@/ui';
export default function Account() {
  const { t, toggle } = useTheme(), { me, signOut } = useSession();
  // الصورة في حاوية خاصة، تُفتح برابط موقّع قصير بعد تحقق الخادم
  const photo = useQuery({ queryKey: ['photo', me?.photo_path], enabled: !!me?.photo_path, staleTime: 30_000, queryFn: async () => { const { data, error } = await supabase.functions.invoke<{ url: string }>('file-access', { body: { kind: 'guard', id: me!.id, action: 'view' } }); if (error) throw error; return data!.url; } });
  if (!me) return <Screen title="حسابي"><Loading /></Screen>;
  return <Screen title="حسابي">
    <View style={{ alignItems: 'center' }}>{photo.data ? <Image source={{ uri: photo.data }} accessibilityLabel="صورة الحارس" style={{ width: 120, height: 120, borderRadius: 60, borderWidth: 3, borderColor: t.gold }} /> : <View style={{ width: 120, height: 120, borderRadius: 60, borderWidth: 3, borderColor: t.gold, alignItems: 'center', justifyContent: 'center' }}><UserRound size={60} color={t.muted} /></View>}</View>
    <Card><Row k="الاسم" v={me.full_name} /><Row k="الرقم الوظيفي" v={me.employee_no} /><Row k="الهاتف" v={`+${me.phone.replace(/^\+/, '')}`} /><Row k="البوابة" v={me.gate?.name ?? '—'} /><Row k="حالة الحساب" v={me.is_active ? 'نشط' : 'معطل'} /></Card>
    <Button title={t.dark ? 'الوضع الفاتح' : 'الوضع الداكن'} variant="ghost" onPress={toggle} />
    <Button title="تسجيل الخروج" variant="red" onPress={() => void signOut()} />
  </Screen>;
}
