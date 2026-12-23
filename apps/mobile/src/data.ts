import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { uuid, type Contract, type DocumentRow, type MapLayer, type MapProperty, type Notification, type Payment, type ProgressReport, type ProjectUpdate, type Reservation } from '@alghadeer/shared';
import { useSession } from './session';
import { PROJECT, supabase } from './supabase';
async function all<T>(view: string): Promise<T[]> { const out: T[] = []; for (let i = 0; ; i += 1000) { const { data, error } = await supabase.from(view).select('*').eq('project_id', PROJECT).order('id').range(i, i + 999); if (error) throw error; out.push(...(data as T[])); if (data.length < 1000) return out; } }
export const useProperties = () => useQuery({ queryKey: ['catalog', 'props'], queryFn: () => all<MapProperty>('v_map_properties'), staleTime: 15_000, refetchInterval: 30_000 });
export const useLayers = () => useQuery({ queryKey: ['catalog', 'layers'], queryFn: () => all<MapLayer>('v_map_layers'), staleTime: 3600_000 });
function useMine<T>(key: string, view: string, order: string) { const { session } = useSession(), uid = session?.user.id; return useQuery({ queryKey: ['my', key, uid], enabled: !!uid, refetchInterval: 30_000, queryFn: async () => { const { data, error } = await supabase.from(view).select('*').eq('project_id', PROJECT).eq('customer_id', uid!).order(order, { ascending: false }).limit(200); if (error) throw error; return data as T[]; } }); }
export const useReservations = () => useMine<Reservation>('reservations', 'v_reservations', 'created_at');
export const useContracts = () => useMine<Contract>('contracts', 'v_contracts', 'created_at');
export const usePayments = () => useMine<Payment>('payments', 'v_payments', 'created_at');
export const useDocuments = () => useMine<DocumentRow>('documents', 'v_documents', 'created_at');
export function useNotifications() { const { session } = useSession(), uid = session?.user.id; return useQuery({ queryKey: ['notifications', uid], enabled: !!uid, refetchInterval: 60_000, queryFn: async () => { const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(100); if (error) throw error; return data as Notification[]; } }); }
export const useUpdates = () => useQuery({ queryKey: ['updates'], queryFn: async () => { const [u, p] = await Promise.all([supabase.from('project_updates').select('*').eq('project_id', PROJECT).eq('status', 'published').order('publish_at', { ascending: false }).limit(30), supabase.from('progress_reports').select('*').eq('project_id', PROJECT).order('measured_on', { ascending: false }).limit(50)]); if (u.error) throw u.error; if (p.error) throw p.error; const seen = new Set<string>(); return { news: u.data as ProjectUpdate[], progress: (p.data as ProgressReport[]).filter((x) => !seen.has(x.title) && seen.add(x.title)) }; } });
/** معرف عشوائي للجهاز لمنع تكرار عد المشاهدات. لا يرتبط بالحساب ولا بالموقع. */
export async function visitorId() { let v = await AsyncStorage.getItem('visitor'); if (!v) { v = uuid(); await AsyncStorage.setItem('visitor', v); } return v; }
/** الوقت الحالي بساعة الخادم، يتحدث كل ثانية */
export function useNow(active = true) { const { clockOffset } = useSession(), [t, set] = useState(() => Date.now()); useEffect(() => { if (!active) return; const i = setInterval(() => set(Date.now()), 1000); return () => clearInterval(i); }, [active]); return t + clockOffset; }
