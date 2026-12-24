'use client';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Bell, Building2, FileText, HardHat, LogOut, Map as MapIcon, Menu, MessageSquare, ScrollText, Settings, Users, Wallet, CalendarCheck, Wrench, ShieldCheck, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { errorMessage, type Access, type AccessProject } from '@alghadeer/shared';
import { rpc, supabase } from '@/lib/supabase';
import { Button, ErrorBox, Logo, Skeleton } from './ui';

type Ctx = { project: AccessProject; access: Access; can: (p: string) => boolean };
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;
const ToastCtx = createContext<(m: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
/** ينفذ إجراءً ويعرض نتيجته ويحدّث كل البيانات. يعيد true عند النجاح. */
export function useAction() {
  const toast = useToast(), qc = useQueryClient();
  return useCallback(async (fn: () => Promise<unknown>, done: string) => { try { await fn(); toast(done); await qc.invalidateQueries(); return true; } catch (e) { toast(errorMessage(e), true); return false; } }, [toast, qc]);
}
const nav: [string, string, LucideIcon, string][] = [['/', 'نظرة عامة', BarChart3, 'dashboard.read'], ['/properties', 'العقارات والخريطة', MapIcon, 'properties.read'], ['/reservations', 'الحجوزات', CalendarCheck, 'reservations.read|reservations.read_assigned'], ['/customers', 'العملاء', Users, 'customers.read|customers.read_assigned'], ['/contracts', 'العقود', FileText, 'contracts.read'], ['/finance', 'الإدارة المالية', Wallet, 'payments.read'], ['/services', 'خدمات ما بعد البيع', Wrench, 'services.read|services.execute|utilities.read'], ['/security', 'الأمن وإدارة الزوار', ShieldCheck, 'security.read'], ['/documents', 'الأرشيف', Building2, 'documents.read'], ['/analytics', 'خريطة الطلب', BarChart3, 'analytics.read'], ['/content', 'الأخبار والإنجاز', HardHat, 'content.manage'], ['/communications', 'الإشعارات والحملات', Bell, 'notifications.send'], ['/tickets', 'الدعم', MessageSquare, 'tickets.read'], ['/staff', 'الموظفون والأدوار', Users, 'staff.manage'], ['/audit', 'سجل التدقيق', ScrollText, 'audit.read'], ['/settings', 'الإعدادات', Settings, 'settings.manage']];

function Shell({ children }: { children: ReactNode }) {
  const path = usePathname(), router = useRouter(), qc = useQueryClient(), [open, setOpen] = useState(false), [idx, setIdx] = useState(0);
  const q = useQuery({ queryKey: ['access'], queryFn: () => rpc<Access>('my_access') });
  const project = q.data?.projects[idx];
  const can = useCallback((p: string) => p.split('|').some((x) => project?.permissions.includes(x)), [project]);
  // تحديث لحظي: أي تغيير يعيد جلب البيانات عبر RLS، ولا نثق بمحتوى الحدث نفسه
  useEffect(() => { if (!project) return; let t: ReturnType<typeof setTimeout>; const hit = () => { clearTimeout(t); t = setTimeout(() => qc.invalidateQueries(), 400); };
    const ch = supabase.channel('admin'); for (const table of ['properties', 'reservations', 'contracts', 'payments', 'service_requests', 'visitor_access_logs', 'visitor_approval_requests', 'visitor_passes']) ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `project_id=eq.${project.id}` }, hit); ch.subscribe(); return () => { clearTimeout(t); void supabase.removeChannel(ch); }; }, [project, qc]);
  const alarm = useQuery({ queryKey: ['emergencies', project?.id], enabled: !!project && can('services.read'), queryFn: async () => (await supabase.from('service_requests').select('id', { count: 'exact', head: true }).eq('project_id', project!.id).eq('priority', 'emergency').in('stage', ['received', 'under_review'])).count ?? 0 });
  const first = nav.find((n) => can(n[3]))?.[0]; useEffect(() => { if (project && path === '/' && !can('dashboard.read') && first) router.replace(first); }, [project, path, can, first, router]);
  const out = async () => { await supabase.auth.signOut(); qc.clear(); router.replace('/login'); };
  const ctx = useMemo(() => (project && q.data ? { project, access: q.data, can } : null), [project, q.data, can]);
  if (q.isLoading) return <div className="p-8"><Skeleton h={400} /></div>;
  if (q.error) return <div className="mx-auto max-w-lg p-8"><ErrorBox message={errorMessage(q.error)} retry={() => q.refetch()} /></div>;
  if (!ctx) return <main className="mx-auto max-w-md p-10 text-center"><Logo /><p className="my-6">هذا الحساب بلا صلاحيات إدارية. اطلب من المدير العام منحك دوراً.</p><Button onClick={out}>تسجيل الخروج</Button></main>;
  if (project!.mfa_required && project!.permissions.length === 0 && path !== '/mfa') { router.replace('/mfa'); return null; }
  const current = [...nav].reverse().find(([h]) => (h === '/' ? path === '/' : path.startsWith(h)));
  return <AppCtx value={ctx}><div className="min-h-screen lg:grid lg:grid-cols-[250px_1fr]">
    <aside className={`no-print fixed inset-y-0 start-0 z-30 flex w-[250px] flex-col bg-navy p-4 text-white transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${open ? '' : 'translate-x-full lg:translate-x-0'}`}>
      <Logo light /><nav aria-label="الأقسام" className="mt-6 grid gap-1 overflow-y-auto">{nav.filter((n) => can(n[3])).map(([href, t, I]) => { const on = current?.[0] === href; return <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={on ? 'page' : undefined} className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${on ? 'bg-navy-soft font-semibold text-white' : 'text-white/80 hover:bg-white/10'}`}><I size={19} className={on ? 'text-gold' : ''} aria-hidden />{t}{href === '/services' && !!alarm.data && <span className="n ms-auto rounded-full bg-bad px-2 text-sm font-bold text-white" aria-label={`${alarm.data} بلاغ طارئ لم يُعالج`}>{alarm.data}</span>}</Link>; })}</nav>
      <div className="mt-auto border-t border-white/15 pt-4"><div className="font-semibold">{q.data!.full_name}</div><button type="button" onClick={out} className="mt-2 flex items-center gap-2 text-white/80 hover:text-white"><LogOut size={17} aria-hidden />تسجيل الخروج</button></div></aside>
    {open && <button type="button" aria-label="إغلاق القائمة" className="fixed inset-0 z-20 bg-navy/40 lg:hidden" onClick={() => setOpen(false)} />}
    <div className="min-w-0"><header className="no-print flex items-center gap-3 border-b border-line bg-white px-4 py-3 sm:px-7"><button type="button" aria-label="فتح القائمة" className="rounded-lg p-2 hover:bg-soft lg:hidden" onClick={() => setOpen(true)}><Menu /></button>
      {q.data!.projects.length > 1 ? <select aria-label="المشروع" value={idx} onChange={(e) => { setIdx(Number(e.target.value)); void qc.invalidateQueries(); }} className="rounded-lg border border-line px-3 py-2">{q.data!.projects.map((p, i) => <option key={p.id} value={i}>{p.name}</option>)}</select> : <span className="font-semibold">{project!.name}</span>}
      {project!.is_demo && <span className="rounded-full bg-warn-bg px-3 py-1 text-sm font-semibold text-warn">بيانات تجريبية</span>}<Link href="/mfa" className="ms-auto text-muted hover:text-navy">أمان الحساب</Link></header>
      {current && !can(current[3]) ? <main className="p-8"><ErrorBox message="لا تملك صلاحية لهذا القسم." /></main> : <main className="p-4 sm:p-7">{children}</main>}</div></div></AppCtx>;
}
export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, refetchInterval: 60_000, retry: 1 } } })), [toasts, setToasts] = useState<{ id: number; m: string; bad?: boolean }[]>([]);
  const toast = useCallback((m: string, bad?: boolean) => { const id = Date.now() + Math.random(); setToasts((t) => [...t, { id, m, bad }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), bad ? 8000 : 4000); }, []);
  return <QueryClientProvider client={qc}><ToastCtx value={toast}>{children}<div role="status" aria-live="polite" popover="manual" ref={(e) => { if (e && toasts.length) { try { e.hidePopover(); } catch { /* مغلق */ } e.showPopover(); } }} className="fixed inset-auto bottom-5 start-5 m-0 grid gap-2 bg-transparent p-0">{toasts.map((t) => <div key={t.id} className={`max-w-sm rounded-lg px-4 py-3 font-medium text-white ${t.bad ? 'bg-bad' : 'bg-ok'}`}>{t.m}</div>)}</div></ToastCtx></QueryClientProvider>;
}
export const AppShell = ({ children }: { children: ReactNode }) => <Shell>{children}</Shell>;
