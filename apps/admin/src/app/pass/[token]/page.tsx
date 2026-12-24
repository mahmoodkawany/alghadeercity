import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { dateTimeAr, passState } from '@alghadeer/shared';
import { Logo, Rows } from '@/components/ui';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'تصريح زيارة — مدينة الغدير', robots: { index: false, follow: false }, referrer: 'no-referrer' };
interface P { state: string; code: string; visitor_name?: string; visitors?: number; valid_from?: string; valid_to?: string; gate_name?: string | null; property?: string; block?: string; street?: string | null; token?: string }
export default async function Pass({ params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token; let p: P | null = null, failed = false;
  if (/^[0-9a-f]{32}$/.test(token)) { const k = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!; try { const x = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/public_pass`, { method: 'POST', cache: 'no-store', headers: { apikey: k, authorization: `Bearer ${k}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_token: token }) }); if (x.ok) p = (await x.json()) as P | null; else failed = true; } catch { failed = true; } }
  const live = p?.token && ['approved', 'pending', 'inside'].includes(p.state), qr = live ? await QRCode.toString(`AGP1:${p!.token}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : '';
  return <main className="grid min-h-screen place-items-center p-4"><div className="w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-white"><div className="bg-navy p-5"><Logo light /></div><div className="p-5">
    {!p ? <h1 className="text-xl font-bold text-bad">{failed ? 'تعذر فتح التصريح الآن. أعد المحاولة.' : 'لا يوجد تصريح بهذا الرابط'}</h1> : <><h1 className="text-xl font-bold">تصريح زيارة {p.code}</h1><p className="mb-3 mt-1 text-muted">{p.state === 'inside' ? 'الزائر داخل المجمع' : passState[p.state]?.[0]}</p>
      {qr && <div className="mx-auto mb-4 w-64" role="img" aria-label="رمز QR للتصريح" dangerouslySetInnerHTML={{ __html: qr }} />}
      {live && <><Rows items={[['الزائر', `${p.visitor_name}${(p.visitors ?? 1) > 1 ? ` (${p.visitors})` : ''}`], ['المنزل', p.property], ['القطاع', p.block], ['الزقاق', p.street ?? '—'], ['من', dateTimeAr(p.valid_from!)], ['إلى', dateTimeAr(p.valid_to!)], ['البوابة', p.gate_name ?? 'كل البوابات']]} /><p className="mt-4 text-sm text-muted">أبرز الرمز للحارس عند البوابة. لا تشاركه مع غيرك.</p></>}</>}
  </div></div></main>;
}
