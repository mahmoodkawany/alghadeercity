import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { rpc } from './supabase';
const K = 'push-token';
export async function registerPush(): Promise<'ok' | 'denied' | 'unavailable'> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (Platform.OS === 'web' || !Device.isDevice || !projectId) return 'unavailable';
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', { name: 'التنبيهات', importance: Notifications.AndroidImportance.HIGH });
  const { status } = await Notifications.requestPermissionsAsync(); if (status !== 'granted') return 'denied';
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId }); await rpc('register_device', { p_token: data, p_platform: Platform.OS }); await AsyncStorage.setItem(K, data); return 'ok';
}
export async function unregisterPush() { const t = await AsyncStorage.getItem(K); if (t) { try { await rpc('unregister_device', { p_token: t }); } catch { /* الجلسة منتهية */ } await AsyncStorage.removeItem(K); } }
