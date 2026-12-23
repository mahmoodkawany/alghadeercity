import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
const URL_ = process.env.EXPO_PUBLIC_SUPABASE_URL!, KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;
export const PROJECT = process.env.EXPO_PUBLIC_PROJECT_ID!, SITE = process.env.EXPO_PUBLIC_SITE_URL ?? '';
// Keychain/Keystore. الجلسة أكبر من حد القيمة الواحدة (2048 بايت)، فتُقسم أجزاء.
const SIZE = 1800, safe = (k: string) => k.replace(/[^\w.-]/g, '_');
const secure = {
  async getItem(k: string) { const n = await SecureStore.getItemAsync(`${safe(k)}.n`); if (!n) return null; const parts = await Promise.all(Array.from({ length: Number(n) }, (_, i) => SecureStore.getItemAsync(`${safe(k)}.${i}`))); return parts.some((p) => p == null) ? null : decodeURIComponent(parts.join('')); },
  async setItem(k: string, v: string) { const e = encodeURIComponent(v), n = Math.ceil(e.length / SIZE), old = Number((await SecureStore.getItemAsync(`${safe(k)}.n`)) ?? 0); for (let i = 0; i < n; i++) await SecureStore.setItemAsync(`${safe(k)}.${i}`, e.slice(i * SIZE, (i + 1) * SIZE)); await SecureStore.setItemAsync(`${safe(k)}.n`, String(n)); for (let i = n; i < old; i++) await SecureStore.deleteItemAsync(`${safe(k)}.${i}`); },
  async removeItem(k: string) { const n = Number((await SecureStore.getItemAsync(`${safe(k)}.n`)) ?? 0); await SecureStore.deleteItemAsync(`${safe(k)}.n`); for (let i = 0; i < n; i++) await SecureStore.deleteItemAsync(`${safe(k)}.${i}`); },
};
export const supabase = createClient(URL_, KEY, { auth: { storage: Platform.OS === 'web' ? undefined : secure, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false } });
if (Platform.OS !== 'web') AppState.addEventListener('change', (s) => { if (s === 'active') void supabase.auth.startAutoRefresh(); else void supabase.auth.stopAutoRefresh(); });
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data as T; }
export async function callFunction<T>(name: string, body: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch(`${URL_}/functions/v1/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: KEY, authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw j; return j as T;
}
