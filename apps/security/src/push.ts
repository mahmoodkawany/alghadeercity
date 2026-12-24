import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { rpc } from './supabase';
let token: string | null = null;
/** يعمل فقط بعد ربط مشروع EAS وإعداد Firebase/APNs. دونها تصل التنبيهات داخل التطبيق عبر Realtime. */
export async function registerPush() {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (Platform.OS === 'web' || !Device.isDevice || !projectId) return;
  try {
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', { name: 'تنبيهات البوابة', importance: Notifications.AndroidImportance.MAX });
    if ((await Notifications.requestPermissionsAsync()).status !== 'granted') return;
    token = (await Notifications.getExpoPushTokenAsync({ projectId })).data; await rpc('register_device', { p_token: token, p_platform: Platform.OS });
  } catch { /* لا بيانات اعتماد للإشعارات بعد */ }
}
export async function unregisterPush() { if (token) { try { await rpc('unregister_device', { p_token: token }); } catch { /* الجلسة منتهية */ } token = null; } }
