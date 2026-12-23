import '@/crypto';
import { IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold, useFonts } from '@expo-google-fonts/ibm-plex-sans-arabic';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import * as Splash from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { I18nManager, Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { safeLink } from '@/links';
import { SessionProvider, useSession } from '@/session';
import { T } from '@/ui';
if (Platform.OS === 'web') { if (typeof document !== 'undefined') { document.documentElement.dir = 'rtl'; document.documentElement.lang = 'ar'; } } else { I18nManager.allowRTL(true); I18nManager.forceRTL(true); Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) }); }
void Splash.preventAutoHideAsync();
const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 10_000, gcTime: 7 * 864e5 }, mutations: { retry: 0 } } }), persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'alghadeer-public' });
function Offline() { const { online } = useSession(), i = useSafeAreaInsets(); return online ? null : <View style={{ backgroundColor: '#7D5B0C', padding: 8, paddingBottom: 8 + i.bottom }}><T center color="#fff" size={13}>غير متصل. البيانات من آخر تحديث، والحجز والدفع متوقفان.</T></View>; }
function Deep() { const r = useRouter(); useEffect(() => { if (Platform.OS === 'web') return; const go = (x: Notifications.NotificationResponse | null) => { const u = safeLink(x?.notification.request.content.data?.url); if (u) r.push(u as never); }; void Notifications.getLastNotificationResponseAsync().then(go); const s = Notifications.addNotificationResponseReceivedListener(go); return () => s.remove(); }, [r]); return null; }
export default function Layout() {
  const [ok, err] = useFonts({ IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_600SemiBold, IBMPlexSansArabic_700Bold });
  useEffect(() => { if (ok || err) void Splash.hideAsync(); }, [ok, err]); if (!ok && !err) return null;
  // يُحفظ على الجهاز الكتالوج العام فقط، لا بيانات العميل
  return <PersistQueryClientProvider client={client} persistOptions={{ persister, maxAge: 7 * 864e5, dehydrateOptions: { shouldDehydrateQuery: (q) => q.queryKey[0] === 'catalog' && q.state.status === 'success' } }}><SessionProvider><StatusBar style="dark" /><Deep /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#F5F7FA' } }} /><Offline /></SessionProvider></PersistQueryClientProvider>;
}
