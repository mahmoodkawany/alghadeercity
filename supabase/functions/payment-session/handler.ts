import { HttpError, handler, json, rpc, userAuth } from '../_shared/http.ts';
import { providers } from '../_shared/providers.ts';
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
