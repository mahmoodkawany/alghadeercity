'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { dateTimeAr, serviceCoverage, servicePriority, serviceStage, type ServiceRequest } from '@alghadeer/shared';
import { useApp } from '@/components/app';
import { useServiceRefs } from '@/components/services';
import { ServerTable } from '@/components/table';
import { Badge, Card, PageHead, Skeleton } from '@/components/ui';
export default function Page() { return <Suspense><Requests /></Suspense>; }
const views: [string, string, Record<string, string | string[]>][] = [['open', 'المفتوحة', { is_open: 'true' }], ['new', 'الجديدة', { stage: 'received' }], ['emergency', 'الطارئة', { priority: 'emergency' }], ['late', 'المتأخرة', { is_late: 'true' }], ['quotes', 'بانتظار موافقة الساكن', { quote_status: 'pending' }], ['confirm', 'بانتظار التأكيد', { stage: 'awaiting_confirmation' }], ['all', 'الكل', {}]];
function Requests() {
  const router = useRouter(), sp = useSearchParams(), { can } = useApp(), refs = useServiceRefs(), v = views.find((x) => x[0] === (sp.get('view') ?? (sp.get('priority') === 'emergency' ? 'emergency' : 'open'))) ?? views[0]!, prop = sp.get('property');
  if (!refs.data) return <Skeleton h={420} />;
  const { cats, blocks, streets, techs, teams } = refs.data;
  return <><PageHead title={can('services.read') ? 'طلبات السكان والبلاغات' : 'مهامي'} sub={can('services.read') ? 'افتح الطلب لتنقله إلى المرحلة التالية' : 'الطلبات المكلّف بها أنت أو فريقك'} />
    <div role="tablist" className="mb-4 flex flex-wrap gap-2">{views.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={v[0] === k} onClick={() => router.push(`/services/requests?view=${k}`)} className={`rounded-full px-4 py-2 font-medium ${v[0] === k ? 'bg-navy text-white' : 'border border-line bg-white'}`}>{t}</button>)}</div>
    <Card><ServerTable<ServiceRequest> key={v[0]} view="v_service_requests" order="-created_at" where={{ ...v[2], ...(prop ? { property_id: prop } : {}) }} dateKey="created_at" search={['code', 'property_number', 'contact_name', 'contact_phone', 'description']} searchLabel="الطلب أو القطعة أو الساكن" onRow={(r) => router.push(`/services/requests/${r.id}`)} empty="لا توجد طلبات بهذه المرشحات."
      filters={[{ key: 'category_id', label: 'الخدمة', options: cats.map((c) => [c.id, c.name_ar]) }, { key: 'block_id', label: 'القطاع', options: blocks.map((b) => [b.id, `قطاع ${b.name}`]) }, { key: 'street_id', label: 'الزقاق', options: streets.map((s) => [s.id, s.name]) }, { key: 'priority', label: 'الأولوية', options: Object.entries(servicePriority).map(([k, [t]]) => [k, t]) }, { key: 'stage', label: 'المرحلة', options: Object.entries(serviceStage).map(([k, [t]]) => [k, t]) }, { key: 'coverage', label: 'الضمان', options: Object.entries(serviceCoverage).map(([k, [t]]) => [k, t]) }, { key: 'team_id', label: 'الفريق', options: teams.map((t) => [t.id, t.name]) }, { key: 'technician_id', label: 'الفني', options: techs.map((t) => [t.id, t.full_name]) }]}
      columns={[{ key: 'code', label: 'الطلب', sort: true }, { key: 'category_name', label: 'الخدمة', cell: (r) => <>{r.category_name}{r.issue_name && <span className="block text-sm text-muted">{r.issue_name}</span>}</> }, { key: 'property_number', label: 'العقار', sort: true, cell: (r) => <>القطعة {r.property_number}<span className="block text-sm text-muted">قطاع {r.block_name}، {r.street_name}</span></> }, { key: 'contact_name', label: 'الساكن' }, { key: 'priority', label: 'الأولوية', cell: (r) => <Badge map={servicePriority} value={r.priority} /> }, { key: 'technician_name', label: 'المسؤول', cell: (r) => r.technician_name ?? r.team_name ?? '—' }, { key: 'created_at', label: 'التقديم', sort: true, cell: (r) => <>{dateTimeAr(r.created_at)}{r.is_late && <span className="block text-sm font-semibold text-bad">تجاوز المهلة</span>}</> }, { key: 'stage', label: 'المرحلة', cell: (r) => <Badge map={serviceStage} value={r.stage} /> }]} /></Card></>;
}
