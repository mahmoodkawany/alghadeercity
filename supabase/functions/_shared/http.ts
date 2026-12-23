// منطق Edge Functions بلا اعتماد على Deno، فيُختبر هو نفسه محلياً عبر Node.
import type { Env } from './providers.ts';

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export class HttpError extends Error { status: number; constructor(code: string, status = 400) { super(code); this.status = status; } }

export function need(env: Env, k: string): string { const v = env(k); if (!v) throw new HttpError('SERVER_NOT_CONFIGURED', 500); return v; }
export async function rpc<T>(env: Env, fn: string, args: unknown, auth: string, extra: Record<string, string> = {}): Promise<T> {
  const r = await fetch(`${need(env, 'SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: need(env, 'SUPABASE_ANON_KEY'), authorization: auth, 'content-type': 'application/json', ...extra }, body: JSON.stringify(args) });
  const body = r.status === 204 ? null : await r.json();
  if (!r.ok) throw new HttpError((body as { message?: string })?.message ?? 'UNKNOWN', r.status);
  return body as T;
}
export const service = (env: Env) => `Bearer ${need(env, 'SUPABASE_SERVICE_ROLE_KEY')}`;
export const userAuth = (req: Request) => { const a = req.headers.get('authorization'); if (!a) throw new HttpError('NOT_AUTHENTICATED', 401); return a; };

export function handler(methods: string[], fn: (req: Request, env: Env) => Promise<Response>) {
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

