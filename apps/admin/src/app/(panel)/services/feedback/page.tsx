'use client';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { dateAr, dateTimeAr, isoDate, serviceStage, type ServiceReport, type ServiceRequest } from '@alghadeer/shared';
import { useApp } from '@/components/app';
import { Bars, Stars } from '@/components/services';
import { ServerTable } from '@/components/table';
import { Badge, Card, PageHead, Skeleton } from '@/components/ui';
import { rpc } from '@/lib/supabase';
export default function Feedback() {
  const router = useRouter(), { project, can } = useApp(), ok = can('services.reports|services.manage'), q = useQuery({ queryKey: ['svc-ratings', project.id], enabled: ok, queryFn: () => rpc<ServiceReport>('get_service_report', { p_project: project.id, p_from: isoDate(new Date(Date.now() - 365 * 864e5)), p_to: isoDate() }) }), open = (r: ServiceRequest) => router.push(`/services/requests/${r.id}`);
  return <><PageHead title="الشكاوى والمقترحات وتقييمات السكان" /><Card title="الشكاوى والمقترحات"><ServerTable<ServiceRequest> view="v_service_requests" order="-created_at" where={{ kind: 'complaint' }} dateKey="created_at" search={['code', 'description', 'contact_name']} searchLabel="النص أو الساكن" filters={[{ key: 'stage', label: 'الحالة', options: ['received', 'under_review', 'awaiting_confirmation', 'closed'].map((k) => [k, serviceStage[k]![0]]) }]} onRow={open} size={8} empty="لا توجد شكاوى." columns={[{ key: 'code', label: 'الرقم' }, { key: 'issue_name', label: 'النوع' }, { key: 'description', label: 'النص', cell: (r) => <span className="line-clamp-2 max-w-md">{r.description}</span> }, { key: 'contact_name', label: 'الساكن' }, { key: 'created_at', label: 'التاريخ', sort: true, cell: (r) => dateTimeAr(r.created_at) }, { key: 'stage', label: 'الحالة', cell: (r) => <Badge map={serviceStage} value={r.stage} /> }]} /></Card>
    <div className="mt-5 grid items-start gap-5 xl:grid-cols-[320px_1fr]">{ok && <Card title="توزيع التقييمات في سنة">{!q.data ? <Skeleton /> : <><p className="n mb-4 text-3xl font-bold">{q.data.summary.rating_avg ?? '—'} <span className="text-base font-normal text-muted">من 5، {q.data.summary.rating_count} تقييماً</span></p><Bars items={[5, 4, 3, 2, 1].map((n) => ({ name: `${n} نجوم`, value: q.data!.ratings[n] ?? 0 }))} empty="لا تقييمات بعد." /></>}</Card>}
      <Card title="التقييمات"><ServerTable<ServiceRequest> view="v_service_requests" order="-rated_at" where={{ rating: ['1', '2', '3', '4', '5'] }} filters={[{ key: 'rating', label: 'التقييم', options: [5, 4, 3, 2, 1].map((n) => [String(n), `${n} من 5`]) }]} onRow={open} size={8} empty="لا تقييمات بعد." columns={[{ key: 'code', label: 'الطلب' }, { key: 'category_name', label: 'الخدمة' }, { key: 'team_name', label: 'الفريق' }, { key: 'rating', label: 'التقييم', sort: true, cell: (r) => <Stars n={r.rating!} /> }, { key: 'rating_comment', label: 'التعليق' }, { key: 'rated_at', label: 'التاريخ', sort: true, cell: (r) => dateAr(r.rated_at) }]} /></Card></div></>;
}
