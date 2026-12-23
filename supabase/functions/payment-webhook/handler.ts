import { HttpError, handler, json, rpc, service } from '../_shared/http.ts';
import { providers } from '../_shared/providers.ts';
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
