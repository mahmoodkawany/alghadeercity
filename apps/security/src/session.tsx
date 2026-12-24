import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import type { Session } from '@supabase/supabase-js';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Alert, Platform, Vibration } from 'react-native';
import { errorMessage } from '@alghadeer/shared';
import { registerPush, unregisterPush } from './push';
import { rpc, supabase } from './supabase';
export interface Me { id: string; project_id: string; full_name: string; phone: string; employee_no: string; photo_path: string | null; is_active: boolean; shift_type: string; shift_start: string; shift_end: string; blocked: string | null; gate: { id: string; name: string; number: number; is_open: boolean } | null; shift: { id: string; started_at: string; gate_id: string } | null; offline_instructions: string; security_phone: string }
export interface Alert_ { id: string; title: string; body: string; link: string | null; created_at: string; read_at: string | null }
export const OFFLINE_DEFAULT = 'لا تُدخل الزائر قبل التحقق من الخادم. اتصل بإدارة المجمع واتبع إجراءها المعتمد.';
interface Ctx { ready: boolean; session: Session | null; me?: Me; online: boolean; alerts: Alert_[]; offlineText: string; ended: string; signOut: (reason?: string) => Promise<void> }
const C = createContext<Ctx>(null!);
export const useSession = () => useContext(C);
onlineManager.setEventListener((set) => NetInfo.addEventListener((s) => set(s.isConnected !== false)));
const FATAL = ['NOT_A_GUARD', 'ACCOUNT_DISABLED', 'SESSION_REVOKED'];
export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, set] = useState<Session | null>(null), [ready, setReady] = useState(false), [online, setOnline] = useState(true), [offlineText, setOfflineText] = useState(OFFLINE_DEFAULT), [ended, setEnded] = useState(''), qc = useQueryClient(), uid = session?.user.id;
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => { set(data.session); setReady(true); }); const { data } = supabase.auth.onAuthStateChange((_e, x) => set(x)); const off = onlineManager.subscribe(setOnline); void AsyncStorage.getItem('offline-text').then((v) => v && setOfflineText(v)); return () => { data.subscription.unsubscribe(); off(); }; }, []);
  const signOut = useCallback(async (reason = '') => { setEnded(reason); await unregisterPush(); await supabase.auth.signOut({ scope: 'local' }); qc.clear(); }, [qc]);
  const me = useQuery({ queryKey: ['me', uid], enabled: !!uid, refetchInterval: 20_000, retry: false, queryFn: () => rpc<Me>('guard_me') });
  const code = (me.error as { message?: string } | null)?.message;
  useEffect(() => { if (uid && code && FATAL.includes(code)) void signOut(errorMessage({ message: code })); }, [uid, code, signOut]);
  useEffect(() => { const x = me.data?.offline_instructions; if (x) { setOfflineText(x); void AsyncStorage.setItem('offline-text', x); } }, [me.data?.offline_instructions]);
  useEffect(() => { if (uid) void registerPush(); }, [uid]);
  const alerts = useQuery({ queryKey: ['alerts', uid], enabled: !!uid, refetchInterval: 30_000, queryFn: async () => { const { data, error } = await supabase.from('notifications').select('id,title,body,link,created_at,read_at').eq('user_id', uid!).order('created_at', { ascending: false }).limit(50); if (error) throw error; return data as Alert_[]; } });
  useEffect(() => { if (!uid) return; const ch = supabase.channel('guard').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, () => { if (Platform.OS !== 'web') Vibration.vibrate(400); void qc.invalidateQueries(); }).subscribe((s) => { if (s === 'SUBSCRIBED') void qc.invalidateQueries(); }); return () => { void supabase.removeChannel(ch); }; }, [uid, qc]);
  return <C value={{ ready, session, me: uid ? me.data : undefined, online, alerts: alerts.data ?? [], offlineText, ended, signOut }}>{children}</C>;
}
export const say = (title: string, body?: string) => (Platform.OS === 'web' ? window.alert(body ? `${title}\n${body}` : title) : Alert.alert(title, body));
/** لا عملية على البوابة بلا اتصال، ولا تُخزن لتُرسل لاحقاً */
export function useAct() {
  const { online, offlineText } = useSession(), qc = useQueryClient(), [busy, setBusy] = useState(false);
  const act = useCallback(async <R,>(fn: () => Promise<R>): Promise<R | undefined> => { if (!online) { say('لا يوجد اتصال', offlineText); return undefined; } setBusy(true); try { const r = await fn(); await qc.invalidateQueries(); return r; } catch (e) { say('لم تكتمل العملية', errorMessage(e)); await qc.invalidateQueries(); return undefined; } finally { setBusy(false); } }, [online, offlineText, qc]);
  return { act, busy };
}
