import { HttpError, handler, need } from '../_shared/http.ts';
import { hmacHex, safeEqual } from '../_shared/providers.ts';
export const sandboxCheckout = handler(['GET', 'POST'], async (req, env) => {
  if (env('PAYMENTS_SANDBOX_ENABLED') !== 'true') throw new HttpError('NOT_FOUND', 404);
  const u = new URL(req.url), q = Object.fromEntries(['id', 'amount', 'currency', 'code'].map((k) => [k, u.searchParams.get(k) ?? '']));
  const sig = await hmacHex(need(env, 'PAYMENTS_SANDBOX_SECRET'), `${q.id}.${q.amount}.${q.currency}`);
  if (!safeEqual(sig, u.searchParams.get('sig') ?? '')) throw new HttpError('INVALID_SIGNATURE', 401);
  const page = (inner: string) => new Response(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>دفع تجريبي</title><style>body{font:16px system-ui;background:#F5F7FA;color:#102D49;display:grid;place-items:center;min-height:95vh;margin:0}main{background:#fff;border:1px solid #DFE5EA;border-radius:16px;padding:28px;max-width:340px;text-align:center}b{font-size:26px}button{width:100%;padding:14px;border-radius:10px;border:1px solid #102D49;background:#102D49;color:#fff;font:inherit;margin-top:10px}button.x{background:#fff;color:#102D49}</style><main>${inner}</main></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'" } });
  if (req.method === 'GET') return page(`<p>بوابة تجريبية — لا يُسحب أي مبلغ حقيقي</p><b dir="ltr">${Number(q.amount).toLocaleString('en-US')} ${q.currency!.replace(/[^A-Z]/g, '')}</b><form method="post"><button name="r" value="confirmed">محاكاة دفع ناجح</button><button class="x" name="r" value="failed">محاكاة فشل</button></form>`);
  const result = new URLSearchParams(await req.text()).get('r') === 'confirmed' ? 'confirmed' : 'failed';
  const body = JSON.stringify({ event_id: `sbx-${q.id}-${result}`, payment_id: q.id, reference: `SBX-${q.code}`, status: result, amount: Number(q.amount), currency: q.currency });
  const r = await fetch(`${need(env, 'SUPABASE_URL')}/functions/v1/payment-webhook?provider=sandbox`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': await hmacHex(need(env, 'PAYMENTS_SANDBOX_SECRET'), body) }, body });
  return page(r.ok ? `<b>${result === 'confirmed' ? 'تمت المحاكاة' : 'فشلت العملية'}</b><p>عُد إلى التطبيق لمتابعة الحالة.</p>` : '<b>تعذر إرسال النتيجة</b>');
});
