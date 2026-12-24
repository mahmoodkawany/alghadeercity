import NetInfo from '@react-native-community/netinfo';
import type { Session } from '@supabase/supabase-js';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, Platform } from 'react-native';
import { errorMessage, OFFLINE } from '@alghadeer/shared';
import { unregisterPush } from './push';
import { PROJECT, rpc, supabase } from './supabase';
interface Profile { id: string; full_name: string; phone: string; email: string | null; terms_accepted_at: string | null; deletion_requested_at: string | null }
interface Ctx { ready: boolean; session: Session | null; profile?: Profile | null; settings: Record<string, any>; clockOffset: number; online: boolean; signOut: () => Promise<void> }
const C = createContext<Ctx>(null!);
export const useSession = () => useContext(C);
onlineManager.setEventListener((set) => NetInfo.addEventListener((s) => set(s.isConnected !== false)));
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, set] = useState<Session | null>(null), [ready, setReady] = useState(false), [online, setOnline] = useState(true), qc = useQueryClient(), uid = session?.user.id;
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => { set(data.session); setReady(true); }); const { data } = supabase.auth.onAuthStateChange((_e, x) => set(x)); const off = onlineManager.subscribe(setOnline); return () => { data.subscription.unsubscribe(); off(); }; }, []);
  const profile = useQuery({ queryKey: ['me', uid], enabled: !!uid, queryFn: async () => { const { data, error } = await supabase.from('profiles').select('*').eq('id', uid!).single(); if (error) throw error; return data as Profile; } });
  const settings = useQuery({ queryKey: ['catalog', 'settings'], queryFn: async () => { const { data, error } = await supabase.from('app_settings').select('key,value').eq('project_id', PROJECT).eq('is_public', true); if (error) throw error; return Object.fromEntries(data.map((x) => [x.key, x.value])) as Record<string, any>; } });
  const clock = useQuery({ queryKey: ['clock'], staleTime: 10 * 60_000, queryFn: async () => { const a = Date.now(), t = await rpc<string>('server_now'); return new Date(t).getTime() - (a + Date.now()) / 2; } });
  // أحداث Realtime إشارة لإعادة الجلب فقط؛ البيانات تأتي دائماً عبر RLS. الحجوزات والدفعات تصل لصاحبها فقط.
  useEffect(() => { let t: ReturnType<typeof setTimeout>; const hit = (k: string[]) => () => { clearTimeout(t); t = setTimeout(() => k.forEach((x) => void qc.invalidateQueries({ queryKey: [x] })), 300); };
    const ch = supabase.channel('app').on('postgres_changes', { event: '*', schema: 'public', table: 'properties', filter: `project_id=eq.${PROJECT}` }, hit(['catalog'])).on('postgres_changes', { event: '*', schema: 'public', table: 'project_updates' }, hit(['updates']));
    if (uid) { ch.on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, hit(['notifications', 'my'])); ch.on('postgres_changes', { event: '*', schema: 'public', table: 'service_requests', filter: `requester_id=eq.${uid}` }, hit(['my'])); for (const table of ['visitor_passes', 'visitor_approval_requests', 'visitor_access_logs']) ch.on('postgres_changes', { event: '*', schema: 'public', table }, hit(['my'])); for (const table of ['reservations', 'contracts', 'payments']) ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `customer_id=eq.${uid}` }, hit(['my'])); }
    ch.subscribe((st) => { if (st === 'SUBSCRIBED') void qc.invalidateQueries(); }); return () => { clearTimeout(t); void supabase.removeChannel(ch); }; }, [uid, qc]);
  const signOut = useCallback(async () => { await unregisterPush(); await supabase.auth.signOut(); qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'catalog' }); }, [qc]);
  const v = useMemo(() => ({ ready, session, profile: uid ? profile.data : null, settings: settings.data ?? {}, clockOffset: clock.data ?? 0, online, signOut }), [ready, session, uid, profile.data, settings.data, clock.data, online, signOut]);
  return <C value={v}>{children}</C>;
}
export const say = (title: string, body?: string) => (Platform.OS === 'web' ? window.alert(body ? `${title}\n${body}` : title) : Alert.alert(title, body));
export const ask = (title: string, body: string, ok: string, danger = false) => Platform.OS === 'web' ? Promise.resolve(window.confirm(`${title}\n${body}`)) : new Promise<boolean>((r) => Alert.alert(title, body, [{ text: 'تراجع', style: 'cancel', onPress: () => r(false) }, { text: ok, style: danger ? 'destructive' : 'default', onPress: () => r(true) }], { onDismiss: () => r(false) }));
/** إجراء حساس: يُرفض بلا اتصال، ولا يُخزن ليُرسل لاحقاً */
export function useAct() {
  const { online } = useSession(), qc = useQueryClient(), [busy, setBusy] = useState(false);
  const act = useCallback(async <R,>(fn: () => Promise<R>): Promise<R | undefined> => { if (!online) { say('أنت غير متصل', OFFLINE); return undefined; } setBusy(true); try { const r = await fn(); await qc.invalidateQueries(); return r; } catch (e) { say('لم يكتمل الإجراء', errorMessage(e)); await qc.invalidateQueries(); return undefined; } finally { setBusy(false); } }, [online, qc]);
  return { act, busy };
}
