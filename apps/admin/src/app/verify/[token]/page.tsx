import { currencyName, dateTimeAr, num } from '@alghadeer/shared';
import { Logo, Rows } from '@/components/ui';
export const dynamic = 'force-dynamic';
interface R { valid: boolean; number?: string; amount?: number; currency?: string; issued_at?: string; is_demo?: boolean; refunded?: number }
export default async function P({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token; let r: R | null = { valid: false };
  if (/^[0-9a-f-]{36}$/i.test(token)) { const k = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!; try { const x = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/verify_receipt`, { method: 'POST', cache: 'no-store', headers: { apikey: k, authorization: `Bearer ${k}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_token: token }) }); r = x.ok ? ((await x.json()) as R) : null; } catch { r = null; } }
  return <main className="grid min-h-screen place-items-center p-5"><div className="w-full max-w-md rounded-2xl border border-line bg-white p-7"><Logo /><h1 className={`my-5 text-2xl font-bold ${r?.valid ? 'text-ok' : 'text-bad'}`}>{!r ? 'تعذر التحقق الآن. أعد المحاولة.' : r.valid ? 'الوصل صحيح' : r.number ? 'أُلغي هذا الوصل باسترداد مبلغه' : 'لا يوجد وصل بهذا الرمز'}</h1>{r?.number && <Rows items={[['رقم الوصل', r.number], ['المبلغ', `${num(r.amount)} ${currencyName(r.currency)}`], ['تاريخ الإصدار', dateTimeAr(r.issued_at)], ...(r.refunded ? [['المسترد', num(r.refunded)] as [string, string]] : [])]} />}{r?.is_demo && <p className="mt-4 rounded-lg bg-warn-bg p-3 text-warn">وصل من بيئة تجريبية بلا قيمة مالية.</p>}</div></main>;
}
