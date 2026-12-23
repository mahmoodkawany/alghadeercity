import { HttpError, handler, json, need, rpc, service } from '../_shared/http.ts';
import { safeEqual } from '../_shared/providers.ts';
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
