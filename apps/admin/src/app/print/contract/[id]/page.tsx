import { dateTimeAr } from '@alghadeer/shared';
import { PrintButton } from '@/components/print';
import { Logo } from '@/components/ui';
import { serverClient } from '@/lib/server';
export default async function P({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id, sb = await serverClient(), [{ data: c }, { data: v }] = await Promise.all([sb.from('v_contracts').select('*').eq('id', id).single(), sb.from('contract_versions').select('*').eq('contract_id', id).order('version_no', { ascending: false }).limit(1)]);
  if (!c || !v?.[0]) return <main className="p-10">العقد غير موجود.</main>;
  const { data: a } = await sb.from('contract_acceptances').select('*').eq('version_id', v[0].id);
  return <main className="mx-auto max-w-3xl bg-white p-10 print:p-0"><PrintButton /><header className="mb-6 flex items-center justify-between border-b-2 border-navy pb-4"><Logo /><div className="n text-end"><b>{c.code}</b><div>الإصدار {v[0].version_no}</div></div></header><pre className="whitespace-pre-wrap font-sans leading-8">{v[0].body}</pre><div className="mt-14 grid break-inside-avoid grid-cols-2 gap-10 text-center"><div className="border-t border-navy pt-3">توقيع الطرف الأول</div><div className="border-t border-navy pt-3">توقيع الطرف الثاني</div></div><footer className="mt-10 border-t border-line pt-3 text-xs text-muted">{a?.[0] ? `قبول رقمي من المشتري بتاريخ ${dateTimeAr(a[0].accepted_at)}.` : 'لم يُسجل قبول رقمي لهذا الإصدار.'}<div dir="ltr" className="break-all">SHA-256 {v[0].sha256}</div></footer></main>;
}
