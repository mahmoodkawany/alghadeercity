import QRCode from 'qrcode';
import { currencyName, dateTimeAr, methodLabel, num, type Payment } from '@alghadeer/shared';
import { PrintButton } from '@/components/print';
import { Logo, Rows } from '@/components/ui';
import { serverClient } from '@/lib/server';
export default async function P({ params }: { params: Promise<{ id: string }> }) {
  const sb = await serverClient(), { data } = await sb.from('v_payments').select('*').eq('id', (await params).id).single(), p = data as Payment | null;
  if (!p?.receipt_number) return <main className="p-10">لا يوجد وصل لهذه الدفعة.</main>;
  const s = p.receipt_snapshot!, qr = await QRCode.toString(`${process.env.NEXT_PUBLIC_SITE_URL ?? ''}/verify/${p.verify_token}`, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#102D49' } });
  return <main className="mx-auto max-w-2xl p-8 print:p-0"><PrintButton /><article className="rounded-2xl border border-line bg-white p-8"><header className="flex items-center justify-between border-b border-line pb-5"><Logo /><div className="text-end"><h1 className="text-xl font-bold">وصل استلام</h1><b className="n">{p.receipt_number}</b></div></header>
    {(s.is_demo || p.refunded > 0) && <p className="mt-4 rounded-lg bg-warn-bg p-3 font-semibold text-warn">{s.is_demo && 'وصل تجريبي بلا قيمة مالية. '}{p.refunded > 0 && `استُرد منه ${num(p.refunded)} ${currencyName(p.currency)}.`}</p>}
    <p className="n my-6 text-center text-4xl font-bold">{num(p.amount)} <span className="text-xl">{currencyName(p.currency)}</span></p><Rows items={[['استلمنا من', String(s.payer)], ['التاريخ والوقت', dateTimeAr(p.receipt_issued_at)], ['العقد', String(s.contract ?? s.reservation)], ['القطعة', String(s.property)], ['طريقة الدفع', methodLabel[p.method]], ['مرجع العملية', String(s.reference ?? s.payment_code)]]} />
    <footer className="mt-6 flex items-center gap-5"><div className="size-28 shrink-0" dangerouslySetInnerHTML={{ __html: qr }} /><p className="text-muted">امسح الرمز للتحقق من صحة الوصل. صفحة التحقق لا تعرض اسم الدافع ولا رقم القطعة.</p></footer></article></main>;
}
