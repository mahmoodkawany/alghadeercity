import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { colors as c } from '@alghadeer/shared';
import { useAct, useSession } from '@/session';
import { PROJECT, rpc } from '@/supabase';
import { Button, Input, Screen, T } from '@/ui';
export default function Profile() {
  const r = useRouter(), { next } = useLocalSearchParams<{ next?: string }>(), { profile, settings } = useSession(), { act, busy } = useAct(), [n, setN] = useState<string | null>(null), [e, setE] = useState<string | null>(null), [ok, setOk] = useState(false), name = n ?? profile?.full_name ?? '', email = e ?? profile?.email ?? '', agreed = ok || !!profile?.terms_accepted_at;
  const save = async () => { const done = await act(async () => { await rpc('complete_profile', { p_full_name: name, p_email: email, p_terms_version: settings['legal.terms_version'] ?? 'demo-1', p_project: PROJECT }); return true; }); if (done) r.replace((next && next.startsWith('/') ? next : '/') as never); };
  return <Screen title="بيانات الحساب"><Input label="الاسم الكامل (كما في البطاقة الوطنية)" value={name} onChangeText={setN} autoComplete="name" maxLength={120} /><Input label="البريد الإلكتروني (اختياري)" value={email} onChangeText={setE} keyboardType="email-address" autoCapitalize="none" autoComplete="email" ltr />{!profile?.terms_accepted_at && <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: ok }} onPress={() => setOk(!ok)} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 8 }}><View style={{ width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: c.navy, backgroundColor: ok ? c.navy : '#fff', alignItems: 'center', justifyContent: 'center' }}>{ok && <T color="#fff" size={14} w="b">✓</T>}</View><T style={{ flex: 1 }}>قرأت الشروط وسياسة الخصوصية وأوافق عليها.</T></Pressable>}<Button title="قراءة الشروط والخصوصية" variant="ghost" onPress={() => r.push('/legal')} /><Button title="حفظ البيانات" onPress={save} busy={busy} disabled={!agreed || name.trim().length < 3} /></Screen>;
}
