export type Env = (key: string) => string | undefined;
export interface SessionInput { paymentId: string; code: string; amount: number; currency: string }
export interface WebhookEvent { eventId: string; paymentId: string; providerRef: string; status: string; amount: number; currency: string; safePayload: Record<string, unknown> }
/** أي بوابة تُربط بتنفيذ هذه الواجهة فقط، دون تغيير قاعدة البيانات أو التطبيقين */
export interface PaymentProvider {
  isConfigured(env: Env): boolean;
  createSession(p: SessionInput, env: Env): Promise<{ redirectUrl: string }>;
  /** تعيد null إذا كان التوقيع غير صحيح */
  verifyWebhook(raw: string, headers: Headers, env: Env): Promise<WebhookEvent | null>;
}
export async function hmacHex(secret: string, data: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(data))), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function safeEqual(a: string, b: string): boolean { if (a.length !== b.length || !a.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

const sandbox: PaymentProvider = {
  isConfigured: (env) => env('PAYMENTS_SANDBOX_ENABLED') === 'true' && !!env('PAYMENTS_SANDBOX_SECRET'),
  async createSession(p, env) {
    const sig = await hmacHex(env('PAYMENTS_SANDBOX_SECRET')!, `${p.paymentId}.${p.amount}.${p.currency}`);
    const q = new URLSearchParams({ id: p.paymentId, amount: String(p.amount), currency: p.currency, code: p.code, sig });
    return { redirectUrl: `${env('PUBLIC_SUPABASE_URL') ?? env('SUPABASE_URL')}/functions/v1/sandbox-checkout?${q}` };
  },
  async verifyWebhook(raw, headers, env) {
    if (!safeEqual(await hmacHex(env('PAYMENTS_SANDBOX_SECRET')!, raw), headers.get('x-signature') ?? '')) return null;
    const b = JSON.parse(raw);
    return { eventId: String(b.event_id), paymentId: b.payment_id, providerRef: String(b.reference), status: b.status, amount: b.amount, currency: b.currency, safePayload: b };
  },
};
// ZainCash وMastercard: يُنفَّذان بعد التعاقد واستلام وثائق المزود وبيانات اعتماده. حتى ذلك الحين يرفضان بوضوح ولا يحاكيان نجاحاً.
const awaitingContract: PaymentProvider = {
  isConfigured: () => false,
  createSession: () => Promise.reject(new Error('PROVIDER_NOT_CONFIGURED')),
  verifyWebhook: () => Promise.resolve(null),
};
export const providers: Record<string, PaymentProvider | undefined> = { sandbox, zaincash: awaitingContract, mastercard: awaitingContract };
