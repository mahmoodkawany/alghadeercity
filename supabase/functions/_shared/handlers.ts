// منطق Edge Functions بلا اعتماد على Deno، فيُختبر هو نفسه محلياً عبر Node.
import { providers, hmacHex, safeEqual, type Env } from './providers.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
class HttpError extends Error { status: number; constructor(code: string, status = 400) { super(code); this.status = status; } }

function need(env: Env, k: string): string { const v = env(k); if (!v) throw new HttpError('SERVER_NOT_CONFIGURED', 500); return v; }
async function rpc<T>(env: Env, fn: string, args: unknown, auth: string, extra: Record<string, string> = {}): Promise<T> {
  const r = await fetch(`${need(env, 'SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: need(env, 'SUPABASE_ANON_KEY'), authorization: auth, 'content-type': 'application/json', ...extra }, body: JSON.stringify(args) });
  const body = r.status === 204 ? null : await r.json();
  if (!r.ok) throw new HttpError((body as { message?: string })?.message ?? 'UNKNOWN', r.status);
  return body as T;
}
const service = (env: Env) => `Bearer ${need(env, 'SUPABASE_SERVICE_ROLE_KEY')}`;
const userAuth = (req: Request) => { const a = req.headers.get('authorization'); if (!a) throw new HttpError('NOT_AUTHENTICATED', 401); return a; };

function handler(methods: string[], fn: (req: Request, env: Env) => Promise<Response>) {
  return (env: Env) => async (req: Request): Promise<Response> => {
    const origin = req.headers.get('origin') ?? '';
    const allowed = (env('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const cors: Record<string, string> = allowed.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'origin', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-request-id', 'access-control-allow-methods': methods.join(', ') } : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res: Response;
    try { res = methods.includes(req.method) ? await fn(req, env) : json({ message: 'METHOD_NOT_ALLOWED' }, 405); }
    catch (e) {
      const known = e instanceof HttpError;
      if (!known) console.error('unhandled', (e as Error).name); // لا تُسجل حمولة الطلب
      res = json({ message: known ? e.message : 'UNKNOWN' }, known ? e.status : 500);
    }
    const h = new Headers(res.headers); for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(res.body, { status: res.status, headers: h });
  };
}

/** رابط موقع 60 ثانية لملف خاص، بعد تحقق قاعدة البيانات وتسجيل الاطلاع */
export const fileAccess = handler(['POST'], async (req, env) => {
  const { kind, id, action = 'view' } = await req.json();
  const a = await rpc<{ allowed: boolean; bucket?: string; path?: string }>(env, 'authorize_file_access', { p_kind: kind, p_id: id, p_action: action }, userAuth(req));
  if (!a.allowed) throw new HttpError('FORBIDDEN', 403);
  const r = await fetch(`${need(env, 'SUPABASE_URL')}/storage/v1/object/sign/${a.bucket}/${a.path!.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { apikey: need(env, 'SUPABASE_ANON_KEY'), authorization: service(env), 'content-type': 'application/json' }, body: JSON.stringify({ expiresIn: 60 }) });
  if (!r.ok) throw new HttpError('NOT_FOUND', 404);
  const { signedURL } = await r.json();
  const pub = env('PUBLIC_SUPABASE_URL') ?? need(env, 'SUPABASE_URL');
  return json({ url: `${pub}/storage/v1${signedURL}${action === 'download' ? '&download=' : ''}`, expires_in: 60 });
});

export const paymentSession = handler(['POST'], async (req, env) => {
  const { contract_id, amount, method, idempotency_key } = await req.json();
  const provider = providers[method];
  if (!provider) throw new HttpError('METHOD_DISABLED');
  if (!provider.isConfigured(env)) throw new HttpError('PROVIDER_NOT_CONFIGURED', 503);
  const p = await rpc<{ id: string; code: string; amount: number; currency: string; status: string }>(env, 'create_payment_session', { p_contract: contract_id, p_amount: amount, p_method: method, p_idempotency_key: idempotency_key }, userAuth(req));
  if (p.status !== 'initiated') return json({ payment_id: p.id, status: p.status });
  const s = await provider.createSession({ paymentId: p.id, code: p.code, amount: p.amount, currency: p.currency }, env);
  return json({ payment_id: p.id, status: p.status, redirect_url: s.redirectUrl });
});

/** المصدر الوحيد لتأكيد الدفع الإلكتروني. التوقيع يُفحص على النص الخام قبل أي معالجة. */
export const paymentWebhook = handler(['POST'], async (req, env) => {
  const name = new URL(req.url).searchParams.get('provider') ?? '';
  const provider = providers[name];
  if (!provider || !provider.isConfigured(env)) throw new HttpError('NOT_FOUND', 404);
  const raw = await req.text();
  const ev = await provider.verifyWebhook(raw, req.headers, env);
  if (!ev) throw new HttpError('INVALID_SIGNATURE', 401);
  const outcome = await rpc<string>(env, 'process_payment_webhook', { p_provider: name, p_event_id: ev.eventId, p_payment: ev.paymentId, p_provider_ref: ev.providerRef, p_status: ev.status, p_amount: ev.amount, p_currency: ev.currency, p_payload: ev.safePayload }, service(env));
  return json({ outcome });
});

/** صفحة بوابة تجريبية: موسومة بوضوح، ولا تعمل إلا مع PAYMENTS_SANDBOX_ENABLED=true */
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

/** عامل الإشعارات: يستدعيه المجدول كل دقيقة مع CRON_SECRET */
export const pushDispatch = handler(['POST'], async (req, env) => {
  if (!safeEqual(req.headers.get('x-cron-secret') ?? '', need(env, 'CRON_SECRET'))) throw new HttpError('FORBIDDEN', 403);
  const deadline = Date.now() + Number(env('PUSH_BUDGET_MS') ?? 45_000); let processed = 0;
  type Job = { notification_id: string; title: string; body: string; deep_link: string | null; tokens: string[] };
  type Delivery = { token: string; status: 'ok' | 'error'; error?: string; ticket_id?: string };
  while (Date.now() < deadline) {
    const jobs = await rpc<Job[]>(env, 'claim_notification_jobs', { p_limit: 500 }, service(env));
    if (!jobs.length) break;
    const out = new Map<string, { status: string; error?: string; deliveries: Delivery[] }>(jobs.map((j) => [j.notification_id, { status: j.tokens.length ? 'sent' : 'no_device', deliveries: [] }]));
    const msgs = jobs.flatMap((j) => j.tokens.map((to) => ({ nid: j.notification_id, to, title: j.title, body: j.body, sound: 'default', data: { url: j.deep_link } })));
    for (let i = 0; i < msgs.length; i += 100) { // حد Expo: 100 رسالة في الطلب
      const chunk = msgs.slice(i, i + 100);
      try {
        const token = env('EXPO_ACCESS_TOKEN');
        const r = await fetch(env('EXPO_PUSH_URL') ?? 'https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(chunk.map(({ nid: _nid, ...m }) => m)) });
        if (!r.ok) throw new Error(`HTTP_${r.status}`);
        const { data } = await r.json() as { data: { status: 'ok' | 'error'; id?: string; details?: { error?: string } }[] };
        chunk.forEach((m, k) => { const t = data[k]; const o = out.get(m.nid)!; o.deliveries.push({ token: m.to, status: t?.status ?? 'error', error: t?.details?.error, ticket_id: t?.id }); });
      } catch (e) { for (const m of chunk) { const o = out.get(m.nid)!; if (!o.deliveries.some((d) => d.status === 'ok')) { o.status = 'retry'; o.error = (e as Error).message.slice(0, 200); } } }
    }
    await rpc(env, 'complete_notification_jobs', { p_results: [...out].map(([notification_id, o]) => ({ notification_id, ...o })) }, service(env));
    processed += jobs.length;
  }
  return json({ processed });
});

/** دعوة موظف: الصلاحية تُفحص بجلسة المدير نفسه، ثم يُمنح الدور بجلسته أيضاً */
export const staffInvite = handler(['POST'], async (req, env) => {
  const auth = userAuth(req); const { project_id, email, full_name, role, reason } = await req.json();
  const access = await rpc<{ projects: { id: string; permissions: string[] }[] }>(env, 'my_access', {}, auth);
  if (!access.projects.some((p) => p.id === project_id && p.permissions.includes('staff.manage'))) throw new HttpError('FORBIDDEN', 403);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? '') || String(full_name ?? '').trim().length < 3) throw new HttpError('INVALID_VALUE');
  const r = await fetch(`${need(env, 'SUPABASE_URL')}/auth/v1/invite`, { method: 'POST', headers: { apikey: need(env, 'SUPABASE_SERVICE_ROLE_KEY'), authorization: service(env), 'content-type': 'application/json' }, body: JSON.stringify({ email, data: { full_name } }) });
  const u = await r.json(); if (!r.ok) throw new HttpError(r.status === 422 ? 'ALREADY_EXISTS' : 'UNKNOWN', r.status);
  await rpc(env, 'set_staff_role', { p_project: project_id, p_user: u.id, p_role: role, p_grant: true, p_reason: reason ?? 'دعوة موظف جديد' }, auth);
  return json({ user_id: u.id });
});
