'use client';
import { useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { errorMessage, heatScale, isoDate, num, type MapLayer, type MapProperty } from '@alghadeer/shared';
import { useApp } from '@/components/app';
import { Card, Empty, ErrorBox, PageHead, Select, Skeleton } from '@/components/ui';
import { rpc, supabase } from '@/lib/supabase';
const PlotMap = dynamic(() => import('@/components/plot-map').then((m) => m.PlotMap), { ssr: false, loading: () => <Skeleton h={560} /> });
interface D { area_id: string; area_name: string; block_name: string; views: number; reservations: number; contracts: number }
const metrics = { views: 'مشاهدات القطع', reservations: 'الحجوزات', contracts: 'العقود' };
export default function Analytics() {
  const { project } = useApp(), [days, setDays] = useState(30), [m, setM] = useState<keyof typeof metrics>('views');
  const q = useQuery({ queryKey: ['demand', project.id, days], queryFn: () => rpc<D[]>('get_demand', { p_project: project.id, p_from: isoDate(new Date(Date.now() - days * 864e5)), p_to: isoDate(), p_level: 'street' }) });
  const g = useQuery({ queryKey: ['heatgeo', project.id], queryFn: async () => { const [p, l] = await Promise.all([supabase.from('v_map_properties').select('*').eq('project_id', project.id).order('id').limit(1000), supabase.from('v_map_layers').select('*').eq('project_id', project.id)]); return { p: (p.data ?? []) as MapProperty[], l: (l.data ?? []) as MapLayer[] }; } });
  const rows = useMemo(() => [...(q.data ?? [])].sort((a, b) => b[m] - a[m]), [q.data, m]), max = rows[0]?.[m] ?? 0, heat = useMemo(() => new Map(rows.map((r) => [r.area_id, max ? r[m] / max : 0])), [rows, m, max]);
  return <><PageHead title="خريطة حرارة الطلب" sub="بيانات مجمعة من التطبيق: زيارة واحدة لكل جهاز وقطعة في اليوم، بلا موقع ولا هوية"><Select aria-label="الفترة" className="!w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>آخر 7 أيام</option><option value={30}>آخر 30 يوماً</option><option value={90}>آخر 90 يوماً</option></Select><Select aria-label="المؤشر" className="!w-auto" value={m} onChange={(e) => setM(e.target.value as keyof typeof metrics)}>{Object.entries(metrics).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></PageHead>
    {q.error ? <ErrorBox message={errorMessage(q.error)} retry={() => q.refetch()} /> : !q.data || !g.data ? <Skeleton h={560} /> : <div className="grid gap-5 xl:grid-cols-[1fr_400px]"><div><PlotMap properties={g.data.p} layers={g.data.l} heat={heat} /><div className="mt-3 flex items-center gap-3"><span className="n">0</span><span className="h-3 grow rounded-full" style={{ background: `linear-gradient(to left, ${heatScale.map(([, c]) => c).join(',')})` }} /><span className="n">{num(max)} {metrics[m]}</span></div></div><Card title="الأزقة الأكثر طلباً">{max === 0 ? <Empty>لا توجد بيانات في هذه الفترة.</Empty> : <table className="w-full"><thead><tr className="text-muted">{['الزقاق', 'المشاهدات', 'الحجوزات', 'العقود'].map((h) => <th key={h} className="py-2 text-start font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-line">{rows.slice(0, 12).map((r) => <tr key={r.area_id} className="n"><td className="py-2">{r.area_name}، {r.block_name}</td><td>{num(r.views)}</td><td>{num(r.reservations)}</td><td>{num(r.contracts)}</td></tr>)}</tbody></table>}</Card></div>}</>;
}
