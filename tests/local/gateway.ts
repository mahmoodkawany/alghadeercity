// بوابة اختبار محلية: جزء من واجهات Supabase (REST/Auth/Storage/Functions) فوق PostgreSQL حقيقي بنفس RLS.
// للتطوير والاختبار فقط: رمز OTP فيها ثابت، ولا تدعم Realtime.
import http from 'node:http';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pg from 'pg';
import * as fns from '../../supabase/functions/_shared/handlers.ts';
if (process.env.NODE_ENV === 'production') throw new Error('gateway.ts ليست للإنتاج');

const PORT = Number(process.env.GATEWAY_PORT ?? 54321), SECRET = 'local-test-secret', STORE = process.env.STORE ?? '.local/storage';
export const pool = new pg.Pool({ host: process.env.PGHOST ?? '127.0.0.1', user: 'postgres', password: process.env.PGPASSWORD ?? 'postgres', database: process.env.PGDATABASE ?? 'alghadeer', max: 40 });
const b64 = (s: string) => Buffer.from(s).toString('base64url');
const sign = (c: object) => { const h = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify(c))}`; return `${h}.${createHmac('sha256', SECRET).update(h).digest('base64url')}`; };
const verify = (t: string) => { const [h, p, s] = t.split('.'); if (!s || createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url') !== s) return null; const c = JSON.parse(Buffer.from(p!, 'base64url').toString()); return c.exp && c.exp < Date.now() / 1000 ? null : c; };
export const ANON = sign({ role: 'anon' }), SERVICE = sign({ role: 'service_role' });
const envMap: Record<string, string> = { SUPABASE_URL: `http://127.0.0.1:${PORT}`, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, PAYMENTS_SANDBOX_ENABLED: 'true', PAYMENTS_SANDBOX_SECRET: 'sandbox-local', CRON_SECRET: 'cron-local', EXPO_PUSH_URL: `http://127.0.0.1:${PORT}/fake-expo`, ALLOWED_ORIGINS: 'http://localhost:3000,http://localhost:8081', PUBLIC_SUPABASE_URL: `http://localhost:${PORT}` };
const functions: Record<string, (r: Request) => Promise<Response>> = Object.fromEntries(Object.entries({ 'file-access': fns.fileAccess, 'payment-session': fns.paymentSession, 'payment-webhook': fns.paymentWebhook, 'sandbox-checkout': fns.sandboxCheckout, 'push-dispatch': fns.pushDispatch, 'staff-invite': fns.staffInvite, 'guard-admin': fns.guardAdmin }).map(([k, f]) => [k, f((e) => envMap[e])]));

type Claims = { role: string; sub?: string };
async function asRole<T>(claims: Claims, headers: http.IncomingHttpHeaders, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin'); await c.query(`set local role ${claims.role === 'service_role' ? 'service_role' : claims.role === 'authenticated' ? 'authenticated' : 'anon'}`);
    await c.query(`select set_config('request.jwt.claims',$1,true), set_config('request.headers',$2,true)`, [JSON.stringify(claims), JSON.stringify({ 'user-agent': headers['user-agent'], 'x-request-id': headers['x-request-id'] })]);
    const r = await fn(c); await c.query('commit'); return r;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}
const id = (s: string) => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw Object.assign(new Error('bad identifier'), { code: '22023' }); return `"${s}"`; };
const ops: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', ilike: 'ilike', like: 'like' };
const sigs = new Map<string, { args: Record<string, string>; set: boolean; ret: string }>();
async function rpcCall(c: pg.PoolClient, name: string, body: Record<string, unknown>) {
  if (!sigs.has(name)) {
    const r = await c.query(`select p.proargnames n, p.proretset s, format_type(p.prorettype,null) r, array(select format_type(t,null) from unnest(p.proargtypes) t) t, exists(select 1 from pg_type y where y.oid=p.prorettype and y.typtype='c') comp from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=$1`, [name]);
    if (!r.rows[0]) throw Object.assign(new Error('function not found'), { status: 404 });
    const x = r.rows[0]; sigs.set(name, { args: Object.fromEntries(x.t.map((t: string, i: number) => [x.n[i], t])), set: x.s, ret: x.r });
  }
  const s = sigs.get(name)!, keys = Object.keys(body);
  const vals = keys.map((k) => { const t = s.args[k]; if (!t) throw Object.assign(new Error('function not found'), { status: 404 }); return body[k] === null ? null : /^jsonb?$/.test(t) ? JSON.stringify(body[k]) : body[k]; });
  const call = `public.${id(name)}(${keys.map((k, i) => `${id(k)} => $${i + 1}::${s.args[k]}`).join(', ')})`;
  if (s.set) return (await c.query(`select coalesce(json_agg(t),'[]') j from ${call} t`, vals)).rows[0].j;
  const r = (await c.query(`select to_json(x) j from (select ${call} as x) q`, vals)).rows[0].j; return s.ret === 'void' ? undefined : r;
}
async function select(c: pg.PoolClient, table: string, q: URLSearchParams, count: boolean) {
  const vals: unknown[] = [], where: string[] = [];
  for (const [k, v] of q) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    if (k === 'or') { where.push(`(${v.slice(1, -1).split(',').map((x) => { const [a, o, ...r] = x.split('.'); vals.push(r.join('.').replaceAll('*', '%').replaceAll('"', '')); return `${id(a!)}::text ${ops[o!]} $${vals.length}`; }).join(' or ')})`); continue; }
    let [op, ...rest] = v.split('.'); let val = rest.join('.'); const neg = op === 'not'; if (neg) { [op, ...rest] = val.split('.'); val = rest.join('.'); }
    let s: string;
    if (op === 'is') s = `${id(k)} is ${val === 'null' ? 'null' : val === 'true' ? 'true' : 'false'}`;
    else if (op === 'in') { vals.push(val.slice(1, -1).split(',').map((x) => x.replace(/^"|"$/g, ''))); s = `${id(k)}::text = any($${vals.length})`; }
    else { if (!ops[op!]) throw Object.assign(new Error('bad operator'), { code: '22023' }); vals.push(/like/.test(op!) ? val.replaceAll('*', '%') : val); s = /like/.test(op!) ? `${id(k)}::text ${ops[op!]} $${vals.length}` : `${id(k)} ${ops[op!]} $${vals.length}`; }
    where.push(neg ? `not (${s})` : s);
  }
  const w = where.length ? ` where ${where.join(' and ')}` : '', cols = (q.get('select') ?? '*') === '*' ? '*' : q.get('select')!.split(',').map(id).join(',');
  const ord = q.get('order') ? ` order by ${q.get('order')!.split(',').map((o) => { const [a, d, n] = o.split('.'); return `${id(a!)} ${d === 'desc' ? 'desc' : 'asc'} ${n === 'nullslast' ? 'nulls last' : ''}`; }).join(',')}` : '';
  const lim = ` limit ${Math.min(Number(q.get('limit') ?? 1000), 1000)} offset ${Number(q.get('offset') ?? 0)}`;
  const rows = (await c.query(`select coalesce(json_agg(t),'[]') j from (select ${cols} from public.${id(table)}${w}${ord}${lim}) t`, vals)).rows[0].j;
  const total = count ? Number((await c.query(`select count(*) n from public.${id(table)}${w}`, vals)).rows[0].n) : null;
  return { rows, total };
}
type Amr = { method: string; timestamp: number }[];
async function session(uid: string, amr: Amr = []) {
  const u = (await pool.query('select id,email,phone,raw_user_meta_data,created_at from auth.users where id=$1', [uid])).rows[0], exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, phone: u.phone, app_metadata: {}, user_metadata: u.raw_user_meta_data ?? {}, factors: [], created_at: u.created_at };
  return { access_token: sign({ sub: uid, role: 'authenticated', aal: 'aal1', aud: 'authenticated', exp, amr, session_id: randomUUID() }), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `r.${sign({ sub: uid, role: 'refresh', amr })}`, user };
}
const otpAt = new Map<string, number>();
export const pushLog = { count: 0, failNext: 0 };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url!, `http://${req.headers.host}`), p = u.pathname;
  const cors = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, prefer, accept-profile, content-profile, x-upsert, x-request-id, x-supabase-api-version, cache-control, range', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS', 'access-control-expose-headers': 'content-range' };
  const send = (status: number, body?: unknown, h: Record<string, string> = {}) => { res.writeHead(status, { ...cors, 'content-type': 'application/json', ...h }); res.end(body === undefined || req.method === 'HEAD' ? undefined : JSON.stringify(body)); };
  if (req.method === 'OPTIONS') return send(204);
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks), body = () => (raw.length ? JSON.parse(raw.toString()) : {});
  try {
    const tok = req.headers.authorization?.replace(/^Bearer /, ''); const claims: Claims | null = tok ? verify(tok) : { role: 'anon' };
    if (p.startsWith('/functions/v1/')) {
      const f = functions[p.split('/')[3]!]; if (!f) return send(404, { message: 'NOT_FOUND' });
      const r = await f(new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body: ['GET', 'HEAD'].includes(req.method!) ? undefined : raw }));
      res.writeHead(r.status, { ...cors, ...Object.fromEntries(r.headers) }); return void res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (p === '/fake-expo') { if (pushLog.failNext > 0) { pushLog.failNext--; return send(503, {}); } const m = body(); pushLog.count += m.length; return send(200, { data: m.map((x: { to: string }) => x.to.includes('DeadToken') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: randomUUID() }) }); }
    if (p === '/auth/v1/token') {
      const b = body();
      if (u.searchParams.get('grant_type') === 'password') {
        const col = b.phone ? 'phone' : 'email', r = await pool.query(`update auth.users set last_sign_in_at = now() where ${col}=$1 and encrypted_password = extensions.crypt($2, encrypted_password) returning id`, [b.phone ? String(b.phone).replace('+', '') : b.email, b.password]);
        return r.rows[0] ? send(200, await session(r.rows[0].id, [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }])) : send(400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      const c = verify(String(b.refresh_token).slice(2)); return c ? send(200, await session(c.sub, c.amr)) : send(400, { error_code: 'refresh_token_not_found', msg: 'x' });
    }
    if (p.startsWith('/auth/v1/admin/users')) {
      if (claims?.role !== 'service_role') return send(403, {});
      const uid = p.split('/')[5], b = body(), ph = b.phone ? String(b.phone).replace('+', '') : null;
      try {
        if (req.method === 'POST') { const r = await pool.query(`insert into auth.users(phone, phone_confirmed_at, aud, role, raw_user_meta_data, encrypted_password) values ($1, now(),'authenticated','authenticated',$2, extensions.crypt($3, extensions.gen_salt('bf'))) returning id`, [ph, b.user_metadata ?? {}, b.password]); return send(200, { id: r.rows[0].id }); }
        if (req.method === 'PUT') { await pool.query(`update auth.users set phone = coalesce($2, phone), encrypted_password = case when $3::text is null then encrypted_password else extensions.crypt($3, extensions.gen_salt('bf')) end where id = $1`, [uid, ph, b.password ?? null]); return send(200, { id: uid }); }
        if (req.method === 'DELETE') { await pool.query('delete from auth.users where id = $1', [uid]); return send(200, {}); }
      } catch { return send(422, { msg: 'phone exists' }); }
    }
    if (p === '/auth/v1/otp') { const ph = body().phone.replace('+', ''); if (Date.now() - (otpAt.get(ph) ?? 0) < 1500) return send(429, { error_code: 'over_sms_send_rate_limit', msg: 'x' }); otpAt.set(ph, Date.now()); return send(200, {}); }
    if (p === '/auth/v1/verify') {
      const b = body(), ph = b.phone.replace('+', ''); if (b.token !== '123456') return send(403, { error_code: 'otp_expired', msg: 'x' });
      const r = await pool.query(`insert into auth.users(phone, phone_confirmed_at, aud, role) values ($1, now(),'authenticated','authenticated') on conflict (phone) do update set phone_confirmed_at = now() returning id`, [ph]); return send(200, await session(r.rows[0].id));
    }
    if (p === '/auth/v1/user') return claims?.sub ? send(200, (await session(claims.sub)).user) : send(401, { msg: 'x' });
    if (p === '/auth/v1/logout') return send(204);
    if (p === '/auth/v1/invite') { if (claims?.role !== 'service_role') return send(403, {}); const b = body(); try { const r = await pool.query(`insert into auth.users(email, raw_user_meta_data) values ($1,$2) returning id`, [b.email, b.data]); return send(200, { id: r.rows[0].id }); } catch { return send(422, { msg: 'exists' }); } }
    if (p.startsWith('/storage/v1/object/')) {
      const parts = p.slice('/storage/v1/object/'.length).split('/').map(decodeURIComponent);
      if (parts[0] === 'sign' && req.method === 'GET') { const t = verify(u.searchParams.get('token') ?? ''), path = parts.slice(1).join('/'); if (!t || t.url !== path) return send(400, { message: 'InvalidJWT' }); const f = readFileSync(join(STORE, path)); const mt = (await pool.query(`select metadata->>'mimetype' m from storage.objects where bucket_id=$1 and name=$2`, [parts[1], parts.slice(2).join('/')])).rows[0]?.m; res.writeHead(200, { ...cors, 'content-type': mt ?? 'application/octet-stream' }); return void res.end(f); }
      if (parts[0] === 'sign') { if (claims?.role !== 'service_role') return send(400, { message: 'Object not found' }); const path = parts.slice(1).join('/'); return send(200, { signedURL: `/object/sign/${path.split('/').map(encodeURIComponent).join('/')}?token=${sign({ url: path, exp: Math.floor(Date.now() / 1000) + body().expiresIn })}` }); }
      if (req.method === 'POST') {
        const [bucket, ...rest] = parts, name = rest.join('/'); let data = raw, mime = req.headers['content-type'] ?? '';
        if (mime.startsWith('multipart/')) { const fd = await new Response(raw, { headers: { 'content-type': mime } }).formData(); const f = [...fd.values()].find((x): x is File => x instanceof File)!; data = Buffer.from(await f.arrayBuffer()); mime = f.type; }
        const bk = (await pool.query('select * from storage.buckets where id=$1', [bucket])).rows[0]; if (!bk || data.length > bk.file_size_limit || !bk.allowed_mime_types.includes(mime.split(';')[0])) return send(400, { message: 'FILE_TYPE_NOT_ALLOWED' });
        await asRole(claims ?? { role: 'anon' }, req.headers, (c) => c.query('insert into storage.objects(bucket_id,name,metadata) values ($1,$2,$3)', [bucket, name, { mimetype: mime.split(';')[0], size: data.length }]));
        const f = join(STORE, bucket!, name); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data); return send(200, { Key: `${bucket}/${name}` });
      }
      return send(400, { message: 'Object not found' });
    }
    if (p.startsWith('/rest/v1/')) {
      if (!claims) return send(401, { message: 'NOT_AUTHENTICATED', code: 'PGRST301' });
      if (p.startsWith('/rest/v1/rpc/')) { const r = await asRole(claims, req.headers, (c) => rpcCall(c, p.slice(13), body())); return r === undefined ? send(204) : send(200, r); }
      if (!['GET', 'HEAD'].includes(req.method!)) { // الكتابة المباشرة: تُجرَّب فعلاً كي يثبت الاختبار أن قاعدة البيانات ترفضها
        const t = id(p.slice(9)); const b = req.method === 'DELETE' ? {} : body(), k = Object.keys(b); const f = [...u.searchParams][0];
        await asRole(claims, req.headers, (c) => c.query(req.method === 'POST' ? `insert into public.${t}(${k.map(id)}) values (${k.map((_, i) => `$${i + 1}`)})` : req.method === 'PATCH' ? `update public.${t} set ${k.map((x, i) => `${id(x)}=$${i + 1}`)}${f ? ` where ${id(f[0])}::text='${f[1].replace(/^eq\./, '').replaceAll("'", '')}'` : ''}` : `delete from public.${t}`, k.map((x) => b[x]))); return send(204);
      }
      const count = /count=exact/.test(String(req.headers.prefer ?? ''));
      const { rows, total } = await asRole(claims, req.headers, (c) => select(c, p.slice(9), u.searchParams, count));
      const h = { 'content-range': `${rows.length ? `0-${rows.length - 1}` : '*'}/${total ?? '*'}` };
      if (String(req.headers.accept).includes('vnd.pgrst.object')) return rows.length === 1 ? send(200, rows[0], h) : send(406, { code: 'PGRST116', message: 'NOT_FOUND', details: `${rows.length} rows` });
      return send(200, rows, h);
    }
    send(404, { message: 'NOT_FOUND' });
  } catch (e) { const x = e as pg.DatabaseError & { status?: number }; send(x.status ?? (x.code === '42501' ? 403 : x.code === '28000' ? 401 : x.code === 'P0002' ? 404 : x.code ? 400 : 500), { message: x.message, code: x.code ?? 'XX000', details: x.detail ?? null, hint: null }); }
});
export const ready = new Promise<void>((r) => server.listen(PORT, () => r()));
export const close = async () => { server.closeAllConnections(); server.close(); await pool.end(); };
if (process.argv[1]?.endsWith('gateway.ts')) { await ready; console.log(`بوابة محلية على http://localhost:${PORT}\nANON=${ANON}`); }
