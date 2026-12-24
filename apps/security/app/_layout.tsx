import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_700Bold, useFonts } from '@expo-google-fonts/ibm-plex-sans-arabic';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { Stack } from 'expo-router';
import * as Splash from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { I18nManager, Platform, View } from 'react-native';
import { SessionProvider, useSession } from '@/session';
import { ThemeProvider, useTheme } from '@/theme';
import { Loading, Note, T } from '@/ui';
if (Platform.OS === 'web') { if (typeof document !== 'undefined') { document.documentElement.dir = 'rtl'; document.documentElement.lang = 'ar'; } } else { I18nManager.allowRTL(true); I18nManager.forceRTL(true); Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) }); }
void Splash.preventAutoHideAsync();
const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5_000 }, mutations: { retry: 0 } } });
function Root() {
  const { ready, session, online, offlineText } = useSession(), { t } = useTheme();
  if (!ready) return <View style={{ flex: 1, backgroundColor: '#0B1F33', justifyContent: 'center', gap: 8 }}><T center w="b" size={24} color="#fff">أمن مدينة الغدير</T><T center color="#E0B469">Al Ghadeer Security</T><Loading /></View>;
  return <View style={{ flex: 1, backgroundColor: t.bg }}><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
    <Stack.Protected guard={!session}><Stack.Screen name="login" /></Stack.Protected>
    <Stack.Protected guard={!!session}>{['index', 'scan', 'result', 'exit', 'walkin', 'log', 'shift', 'account', 'notices'].map((n) => <Stack.Screen key={n} name={n} />)}</Stack.Protected>
  </Stack>{!online && <View style={{ padding: 8 }}><Note tone="red">لا يوجد اتصال بالخادم. {offlineText}</Note></View>}</View>;
}
export default function Layout() {
  const [ok, err] = useFonts({ IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_700Bold });
  useEffect(() => { if (ok || err) void Splash.hideAsync(); }, [ok, err]); if (!ok && !err) return null;
  return <QueryClientProvider client={client}><ThemeProvider><SessionProvider><StatusBar style="light" /><Root /></SessionProvider></ThemeProvider></QueryClientProvider>;
}
