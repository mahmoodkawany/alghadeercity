import { Redirect, Tabs } from 'expo-router';
import { Folder, House, Map, User, Wallet } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors as c } from '@alghadeer/shared';
import { useSession } from '@/session';
import { font } from '@/ui';
export default function L() {
  const { ready, session, profile } = useSession(), { bottom } = useSafeAreaInsets();
  if (!ready) return null; if (session && profile && !profile.terms_accepted_at) return <Redirect href="/profile" />;
  const t = (title: string, I: typeof House) => ({ title, tabBarIcon: ({ focused }: { focused: boolean }) => <I size={22} color={focused ? c.goldInk : c.muted} /> });
  return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.goldInk, tabBarInactiveTintColor: c.muted, tabBarLabelStyle: { fontFamily: font.m, fontSize: 12 }, tabBarStyle: { height: 66 + bottom, paddingTop: 6, paddingBottom: bottom, borderColor: c.line } }}><Tabs.Screen name="index" options={t('الرئيسية', House)} /><Tabs.Screen name="map" options={t('الخريطة', Map)} /><Tabs.Screen name="payments" options={t('أقساطي', Wallet)} /><Tabs.Screen name="file" options={t('ملفي', Folder)} /><Tabs.Screen name="account" options={t('حسابي', User)} /></Tabs>;
}
