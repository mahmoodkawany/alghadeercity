import { useRouter } from 'expo-router';
import { registerPush } from '@/push';
import { ask, say, useAct, useSession } from '@/session';
import { rpc } from '@/supabase';
import { Button, Card, Notice, Row, Screen } from '@/ui';
export default function Account() {
  const { session, profile, signOut } = useSession(), r = useRouter(), { act, busy } = useAct();
  if (!session) return <Screen title="حسابي" back={false}><Button title="تسجيل الدخول أو إنشاء حساب" onPress={() => r.push('/login')} /><Button title="المساعدة" variant="ghost" onPress={() => r.push('/support')} /><Button title="الشروط والخصوصية" variant="ghost" onPress={() => r.push('/legal')} /></Screen>;
  const push = async () => { const x = await act(registerPush); if (x === 'ok') say('فُعّلت الإشعارات على هذا الهاتف'); if (x === 'denied') say('الإشعارات غير مسموحة', 'اسمح بها من إعدادات الهاتف.'); if (x === 'unavailable') say('غير متاحة هنا', 'تعمل إشعارات الهاتف في النسخة المثبتة على جهاز حقيقي. تبقى الإشعارات محفوظة داخل التطبيق.'); };
  return <Screen title="حسابي" back={false}><Card><Row k="الاسم" v={profile?.full_name || '—'} /><Row k="الهاتف" v={profile?.phone ? `+${profile.phone.replace(/^\+/, '')}` : '—'} /><Row k="البريد" v={profile?.email || '—'} last /></Card>{profile?.deletion_requested_at && <Notice>طلب حذف حسابك قيد المعالجة.</Notice>}<Button title="تعديل البيانات" variant="ghost" onPress={() => r.push('/profile')} /><Button title="تفعيل إشعارات الهاتف" variant="ghost" busy={busy} onPress={push} /><Button title="المساعدة والتذاكر" variant="ghost" onPress={() => r.push('/support')} /><Button title="الشروط والخصوصية" variant="ghost" onPress={() => r.push('/legal')} /><Button title="تسجيل الخروج" onPress={async () => { await signOut(); r.replace('/welcome'); }} />{!profile?.deletion_requested_at && <Button title="طلب حذف الحساب" variant="danger" onPress={async () => { if (await ask('طلب حذف الحساب؟', 'تراجع الإدارة الطلب. تبقى العقود والسجلات المالية التي يلزم حفظها.', 'إرسال الطلب', true)) await act(() => rpc('request_account_deletion')); }} />}</Screen>;
}
