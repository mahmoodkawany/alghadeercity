import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
process.env.GATEWAY_PORT ??= '54399'; process.env.STORE = '.local/test-storage'; rmSync('.local/test-storage', { recursive: true, force: true });
const gw = await import('../local/gateway.ts'); await gw.ready;
export const { pool, close, pushLog, SERVICE, ANON } = gw;
export const BASE = `http://127.0.0.1:${process.env.GATEWAY_PORT}`, P = '00000000-0000-4000-8000-000000000001', uuid = randomUUID;
export type Res = { status: number; body: any };
export async function call(token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const t = await r.text(); let b: unknown = t; try { b = t ? JSON.parse(t) : null; } catch { /* نص */ } return { status: r.status, body: b };
}
export const rpc = (t: string | null, fn: string, args: object = {}) => call(t, 'POST', `/rest/v1/rpc/${fn}`, args);
export const get = (t: string | null, q: string) => call(t, 'GET', `/rest/v1/${q}`);
export async function login(name: string): Promise<string> { const r = await call(null, 'POST', '/auth/v1/token?grant_type=password', { email: `${name}@demo.alghadeer.test`, password: 'Demo-12345!' }); if (r.status !== 200) throw new Error(`login ${name}`); return r.body.access_token; }
let n = 0;
export async function newCustomer(): Promise<{ token: string; id: string }> {
  const r = await call(null, 'POST', '/auth/v1/verify', { type: 'sms', phone: `+96475${String(10000000 + ++n)}`, token: '123456' });
  const token = r.body.access_token; await rpc(token, 'complete_profile', { p_full_name: `عميل اختبار ${n}`, p_email: null, p_terms_version: 'demo-1', p_project: P }); return { token, id: r.body.user.id };
}
export async function property(number: string) { return (await pool.query('select * from public.properties where number=$1', [number])).rows[0]; }
export async function freePlot(): Promise<{ id: string; number: string; total_price: number }> { const r = await pool.query(`select p.id, p.number, p.total_price::float8 from public.properties p where p.status='available' and p.is_published and not exists (select 1 from public.reservations r where r.property_id=p.id) and p.number::int > 230 order by p.number desc limit 1`); return r.rows[0]; }
export async function upload(token: string, bucket: string, path: string, mime = 'image/png') { return call(token, 'POST', `/storage/v1/object/${bucket}/${path}`, 'x'.repeat(100), { 'content-type': mime }); }
export const DOCS = ['national_id_front', 'national_id_back', 'residence_card'];
export async function reserve(u: { token: string }, plot: string) { const r = await rpc(u.token, 'create_reservation', { p_property: plot, p_idempotency_key: uuid() }); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); return r.body.id as string; }
export async function submitDocs(u: { token: string; id: string }, res: string) { for (const d of DOCS) { const path = `${u.id}/${res}/${uuid()}.png`; await upload(u.token, 'verification', path); const r = await rpc(u.token, 'register_verification_document', { p_reservation: res, p_doc_type: d, p_path: path }); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); } return rpc(u.token, 'submit_reservation', { p_reservation: res }); }
export async function approveAll(support: string, res: string) { const d = await pool.query(`select d.id from public.verification_documents d join public.verification_requests q on q.id=d.request_id where q.reservation_id=$1 and d.status='pending'`, [res]); for (const x of d.rows) await rpc(support, 'review_document', { p_document: x.id, p_accept: true }); return rpc(support, 'review_reservation', { p_reservation: res, p_decision: 'approve' }); }
/** يمر بالمسار كاملاً حتى عقد مقبول من العميل */
export async function acceptedContract(t: { ops: string; gm: string; support: string }, plan: object = { p_mode: 'installments', p_down: 10_000_000, p_count: 10, p_frequency: 1, p_first_due: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10) }) {
  const u = await newCustomer(), plot = await freePlot(), res = await reserve(u, plot.id); await submitDocs(u, res); await approveAll(t.support, res);
  const c = await rpc(t.ops, 'create_contract', { p_reservation: res, ...plan }); if (c.status !== 200) throw new Error(JSON.stringify(c.body));
  await rpc(t.ops, 'submit_contract', { p_contract: c.body }); await rpc(t.gm, 'approve_contract', { p_contract: c.body });
  const v = (await get(u.token, `contract_versions?contract_id=eq.${c.body}`)).body[0]; const a = await rpc(u.token, 'accept_contract', { p_version: v.id, p_sha256: v.sha256 }); if (a.status !== 204) throw new Error(JSON.stringify(a.body));
  return { u, plot, res, contract: c.body as string };
}
export async function pay(t: { accountant: string; gm: string }, contract: string, amount: number) { const r = await rpc(t.accountant, 'record_manual_payment', { p_contract: contract, p_reservation: null, p_amount: amount, p_method: 'cash', p_reference: null, p_note: null, p_idempotency_key: uuid() }); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); const d = await rpc(t.gm, 'decide_payment', { p_payment: r.body, p_approve: true }); if (d.status !== 204) throw new Error(JSON.stringify(d.body)); return r.body as string; }
export const balance = async (c: string) => Number((await pool.query('select app.contract_balance($1) b', [c])).rows[0].b);
