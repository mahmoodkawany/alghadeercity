// الأمن والبوابات: حسابات الحراس، التصاريح، الدخول والخروج، موافقة الساكن، وعزل ما يراه الحارس
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { ANON, call, close, get, login, newCustomer, P, pool, rpc, uuid } from './helpers.ts';

type R = { status: number; body: any };
const err = (r: R, m: string) => { assert.ok(r.status >= 400, `توقعنا رفضاً (${m}) فجاء ${r.status} ${JSON.stringify(r.body)}`); assert.match(String(r.body?.message), new RegExp(m)); };
const ok = (r: R) => { assert.ok(r.status < 300, JSON.stringify(r.body)); return r.body; };
const one = async (q: string, a: unknown[] = []) => (await pool.query(q, a)).rows[0];
const at = (h: number) => new Date(Date.now() + h * 36e5).toISOString();
const t = {} as Record<'gm' | 'ops' | 'accountant' | 'auditor' | 'customer' | 'customer2', string>;
const U1 = '00000000-0000-4000-a000-000000000001', U2 = '00000000-0000-4000-a000-000000000002';
let p1 = '', p2 = '', main = '', east = '', guard = '', guard2 = '', gid = '', gid2 = '';
const PASS = 'Guard-pass-2026';
const signIn = (phone: string, password = PASS) => call(null, 'POST', '/auth/v1/token?grant_type=password', { phone, password });
const fn = (tok: string | null, body: object) => call(tok, 'POST', '/functions/v1/guard-admin', body);
const newGuard = (tok: string, n: string, o: object = {}) => fn(tok, { action: 'create', project_id: P, phone: `0750900000${n}`, password: PASS, name: `حارس اختبار ${n}`, employee_no: `G-${n}`, gate_id: main, shift_type: 'morning', start: '08:00', end: '16:00', active: true, ...o });
const pass = async (o: Record<string, unknown> = {}, tok = t.customer) => {
  const id = ok(await rpc(tok, 'create_visitor_pass', { p_property: p1, p_name: 'ضيف اختبار', p_phone: null, p_visitors: 2, p_type: 'family', p_plate: null, p_from: at(-0.5), p_to: at(5), p_gate: null, p_multi: false, p_note: null, ...o }));
  const token = (await get(tok, `visitor_pass_tokens?pass_id=eq.${id}`)).body[0].token as string;
  return { id: id as string, qr: `AGP1:${token}`, token };
};
const scan = async (x: string, g = guard) => ok(await rpc(g, 'guard_scan', { p_input: x }));

before(async () => {
  for (const k of ['gm', 'ops', 'accountant', 'auditor', 'customer', 'customer2'] as const) t[k] = await login(k);
  p1 = (await one(`select property_id p from contracts where customer_id=$1 and status in ('active','completed')`, [U1])).p;
  p2 = (await one(`select property_id p from contracts where customer_id=$1 and status in ('active','completed')`, [U2])).p;
  main = (await one('select id from compound_gates where number=1')).id; east = (await one('select id from compound_gates where number=2')).id;
  // الاختبارات لا تعتمد على ساعة تشغيلها؛ نافذة المناوبة تُختبر وحدها
  await pool.query('update visitor_policies set enforce_shift_hours = false, max_passes_per_day = 500');
  await pool.query('update compound_gates set opens_at = null, closes_at = null');
});
after(close);

test('أ1) الحارس يُنشأ بيد المسؤول فقط، ولا تُخزن كلمة مروره نصاً', async () => {
  for (const x of [t.customer, t.accountant, t.auditor]) err(await newGuard(x, '1'), 'FORBIDDEN');
  err(await newGuard(t.gm, '1', { password: '1234' }), 'WEAK_PASSWORD'); err(await newGuard(t.gm, '1', { phone: '12345' }), 'INVALID_PHONE');
  gid = ok(await newGuard(t.gm, '1')).guard_id;
  err(await newGuard(t.gm, '1'), 'PHONE_EXISTS');
  err(await newGuard(t.gm, '2', { employee_no: 'G-1' }), 'EMPLOYEE_NO_EXISTS');
  assert.equal(Number((await one(`select count(*) n from auth.users where phone='9647509000002'`)).n), 0, 'فشل التسجيل لا يترك مستخدماً يتيماً');
  gid2 = ok(await newGuard(t.gm, '2', { gate_id: east })).guard_id;
  const u = await one('select encrypted_password p from auth.users where id=$1', [gid]); assert.match(u.p, /^\$2/); assert.ok(!u.p.includes(PASS));
  assert.ok(!JSON.stringify((await pool.query('select * from audit_logs')).rows).includes(PASS));
  // لا يمكن تحويل حساب قائم إلى حارس ثم إعادة تعيين كلمة مروره
  err(await rpc(t.gm, 'register_guard', { p_project: P, p_user: U1, p_name: 'استيلاء', p_employee_no: 'X', p_gate: main, p_shift_type: 'morning', p_start: '08:00', p_end: '16:00', p_active: true, p_notes: '', p_photo: null }), 'FORBIDDEN');
  err(await fn(t.gm, { action: 'reset_password', guard_id: U1, password: PASS }), 'FORBIDDEN|NOT_FOUND');
});

test('أ2) دخول برقم الهاتف وكلمة المرور فقط، وجلسة OTP مرفوضة', async () => {
  assert.equal((await signIn('+9647509000001', 'wrong-pass-1')).status, 400);
  guard = ok(await signIn('+9647509000001')).access_token; guard2 = ok(await signIn('+9647509000002')).access_token;
  assert.equal(ok(await rpc(guard, 'guard_me')).gate.number, 1);
  const otp = ok(await call(null, 'POST', '/auth/v1/verify', { type: 'sms', phone: '+9647509000001', token: '123456' })).access_token;
  err(await rpc(otp, 'guard_me'), 'SESSION_REVOKED');
  err(await rpc(t.customer, 'guard_me'), 'NOT_A_GUARD'); err(await rpc(t.gm, 'guard_scan', { p_input: 'x' }), 'NOT_A_GUARD');
});

test('أ3) الحارس لا يقرأ أي جدول فيه بيانات سكان أو أموال أو إدارة', async () => {
  for (const q of ['security_guards', 'compound_gates', 'visitor_passes', 'visitor_pass_tokens', 'visitor_access_logs', 'visitor_approval_requests', 'visitor_vehicles', 'contracts', 'payments', 'installments', 'verification_documents', 'user_roles', 'audit_logs', 'property_residents', 'v_guards', 'v_access_logs', 'v_visitor_passes']) {
    const r = await get(guard, q); assert.ok(r.status >= 400 || r.body.length === 0, `${q}: ${JSON.stringify(r.body).slice(0, 200)}`);
  }
  assert.equal((await get(guard, 'profiles')).body.length, 1);
  for (const q of ['customers']) assert.equal((await get(guard, q)).body.length, 0);
  err(await rpc(guard, 'save_gate', { p_project: P, p_id: null, p_name: 'بوابتي', p_number: 9, p_kind: 'main', p_open: true, p_lng: null, p_lat: null, p_opens: null, p_closes: null, p_note: '' }), 'FORBIDDEN');
  err(await newGuard(guard, '3'), 'FORBIDDEN');
  err(await rpc(guard, 'complete_profile', { p_full_name: 'حارس يشتري', p_email: null, p_terms_version: 'demo-1', p_project: P }), 'GUARD_ACCOUNT');
});

test('أ4) لا عمل بلا مناوبة، والمناوبة تحترم وقتها وساعات البوابة', async () => {
  err(await rpc(guard, 'guard_scan', { p_input: 'x' }), 'NOT_ON_SHIFT');
  const local = (h: number) => new Date(Date.now() + (3 + h) * 36e5).toISOString().slice(11, 16);
  await pool.query('update visitor_policies set enforce_shift_hours = true');
  await pool.query('update security_guards set shift_start=$1, shift_end=$2 where id=$3', [local(3), local(5), gid]);
  err(await rpc(guard, 'guard_start_shift'), 'OUTSIDE_SHIFT_HOURS');
  await pool.query('update security_guards set shift_start=$1, shift_end=$2 where id=$3', [local(-2), local(2), gid]);
  ok(await rpc(guard, 'guard_start_shift'));
  await pool.query('update visitor_policies set enforce_shift_hours = false');
  await pool.query('update compound_gates set opens_at=$1, closes_at=$2 where id=$3', [local(3), local(5), main]);
  err(await rpc(guard, 'guard_scan', { p_input: 'x' }), 'GATE_HOURS');
  await pool.query('update compound_gates set opens_at = null, closes_at = null');
  ok(await rpc(guard2, 'guard_start_shift'));
});

test('أ5) تصريح QR: أخضر ثم دخول واحد ثم خروج، ولا تكرار حتى مع ضغطتين متزامنتين', async () => {
  const x = await pass({ p_plate: 'أ 111' });
  assert.ok(!x.token.includes('ضيف') && /^[0-9a-f]{32}$/.test(x.token));
  const card = ok(await call(ANON, 'POST', '/rest/v1/rpc/public_pass', { p_token: x.token })); assert.equal(card.visitor_name, 'ضيف اختبار'); assert.ok(card.property && card.block);
  assert.equal((await get(t.customer2, `visitor_pass_tokens?pass_id=eq.${x.id}`)).body.length, 0);
  assert.equal((await get(t.gm, `visitor_pass_tokens?pass_id=eq.${x.id}`)).body.length, 0, 'ولا الإدارة ترى رمز QR');
  const s = await scan(x.qr); assert.equal(s.result, 'green'); assert.equal(s.mode, 'entry'); assert.equal(s.visitor_name, 'ضيف اختبار');
  assert.ok(!('phone' in s));
  const both = await Promise.all([rpc(guard, 'guard_confirm_entry', { p_input: x.qr }), rpc(guard, 'guard_confirm_entry', { p_input: x.qr })]);
  assert.equal(both.filter((r) => r.status < 300).length, 1); err(both.find((r) => r.status >= 300)!, 'ALREADY_INSIDE');
  const inside = await scan(x.qr, guard2); assert.equal(inside.mode, 'exit'); assert.equal(inside.result, 'green');
  ok(await rpc(guard2, 'guard_confirm_exit', { p_entry: inside.entry_id })); err(await rpc(guard, 'guard_confirm_exit', { p_entry: inside.entry_id }), 'ALREADY_EXITED');
  const again = await scan(x.qr); assert.equal(again.result, 'red'); assert.equal(again.reason, 'USED_UP'); assert.ok(!('visitor_name' in again) && !('property' in again));
  err(await rpc(guard, 'guard_confirm_entry', { p_input: x.qr }), 'USED_UP');
  const log = (await get(t.gm, `v_access_logs?pass_id=eq.${x.id}&order=at.asc`)).body; assert.deepEqual(log.map((l: any) => l.direction), ['in', 'out', 'denied']);
  assert.equal(log[1].gate_name, 'البوابة الشرقية'); assert.ok(log[0].guard_name);
  const titles = (await get(t.customer, `notifications?kind=eq.security`)).body.map((n: any) => n.title);
  for (const w of ['وصل زائرك إلى البوابة', 'دخل زائرك', 'غادر زائرك']) assert.ok(titles.includes(w), w);
});

test('أ6) أسباب الرفض: ملغى، منتهٍ، قبل وقته، بوابة أخرى، مجهول، محجوب؛ والمراجعة صفراء', async () => {
  const a = await pass(); err(await rpc(t.customer2, 'cancel_visitor_pass', { p_pass: a.id }), 'NOT_FOUND'); ok(await rpc(t.customer, 'cancel_visitor_pass', { p_pass: a.id }));
  assert.equal((await scan(a.qr)).reason, 'CANCELLED'); err(await rpc(guard, 'guard_confirm_entry', { p_input: a.qr }), 'CANCELLED');
  const b = await pass(); await pool.query(`update visitor_passes set valid_from = now() - interval '3 hours', valid_to = now() - interval '1 minute' where id=$1`, [b.id]); assert.equal((await scan(b.qr)).reason, 'EXPIRED'); err(await rpc(guard, 'guard_confirm_entry', { p_input: b.qr }), 'EXPIRED');
  assert.equal((await scan((await pass({ p_from: at(2), p_to: at(4) })).qr)).reason, 'NOT_YET');
  const c = await pass({ p_gate: east }), r = await scan(c.qr); assert.equal(r.reason, 'WRONG_GATE'); assert.equal(r.gate_name, 'البوابة الشرقية'); assert.equal((await scan(c.qr, guard2)).result, 'green');
  assert.equal((await scan('AGP1:' + '0'.repeat(32))).reason, 'NOT_FOUND'); assert.equal((await scan('ZZZZZZZZ')).reason, 'NOT_FOUND');
  const d = await pass({ p_visitors: 20, p_type: 'group' }), y = await scan(d.qr); assert.equal(y.result, 'yellow'); err(await rpc(guard, 'guard_confirm_entry', { p_input: d.qr }), 'REVIEW');
  err(await rpc(guard, 'decide_visitor_pass', { p_pass: d.id, p_approve: true }), 'FORBIDDEN'); ok(await rpc(t.ops, 'decide_visitor_pass', { p_pass: d.id, p_approve: true })); assert.equal((await scan(d.qr)).result, 'green');
  const e = await pass({ p_phone: '07701234567' }); const v = (await one('select visitor_id v from visitor_passes where id=$1', [e.id])).v; ok(await rpc(t.gm, 'set_visitor_blocked', { p_visitor: v, p_blocked: true, p_reason: 'سلوك مخالف' })); assert.equal((await scan(e.qr)).reason, 'BLOCKED'); err(await rpc(guard, 'guard_confirm_entry', { p_input: e.qr }), 'BLOCKED');
  assert.ok((await get(t.gm, 'v_access_logs?direction=eq.denied')).body.length >= 4);
});

test('أ7) التصريح المتعدد يدخل ويخرج أكثر من مرة، ورقم التصريح يعمل بدل الكاميرا', async () => {
  const x = await pass({ p_type: 'recurring', p_to: at(24 * 10) }), code = (await one('select code from visitor_passes where id=$1', [x.id])).code;
  for (let i = 0; i < 2; i++) { const entry = ok(await rpc(guard, 'guard_confirm_entry', { p_input: code })); ok(await rpc(guard, 'guard_confirm_exit', { p_entry: entry })); }
  err(await rpc(t.customer, 'create_visitor_pass', { p_property: p1, p_name: 'طويل', p_phone: null, p_visitors: 1, p_type: 'family', p_plate: null, p_from: at(0), p_to: at(24 * 20), p_gate: null, p_multi: false, p_note: null }), 'PASS_TOO_LONG');
});

test('أ8) لا تصريح لمنزل غير مرتبط، والفرد غير المخول لا يدعو', async () => {
  const s = await newCustomer();
  const mk = (tok: string, prop: string) => rpc(tok, 'create_visitor_pass', { p_property: prop, p_name: 'ضيف', p_phone: null, p_visitors: 1, p_type: 'friends', p_plate: null, p_from: at(0), p_to: at(2), p_gate: null, p_multi: false, p_note: null });
  err(await mk(s.token, p1), 'NOT_RESIDENT'); err(await mk(t.customer2, p1), 'NOT_RESIDENT');
  await pool.query(`insert into property_residents(property_id,user_id,relation,added_by) values ($1,$2,'family',$2)`, [p1, s.id]);
  ok(await mk(s.token, p1));
  err(await rpc(s.token, 'set_resident_invite', { p_property: p1, p_user: s.id, p_allow: true }), 'FORBIDDEN');
  ok(await rpc(t.customer, 'set_resident_invite', { p_property: p1, p_user: s.id, p_allow: false }));
  err(await mk(s.token, p1), 'INVITE_NOT_ALLOWED');
  assert.equal((await get(s.token, 'visitor_approval_requests')).body.length, 0);
  await pool.query('delete from property_residents where user_id = $1', [s.id]); // أرقام العملاء الجدد تتكرر بين ملفات الاختبار
});

test('أ9) زائر دون تصريح: لا دخول قبل موافقة صاحب المنزل', async () => {
  const num = (await one('select number from properties where id=$1', [p2])).number;
  const found = ok(await rpc(guard, 'guard_find_property', { p_number: num })); assert.ok(found.length >= 1); assert.deepEqual(Object.keys(found[0]).sort(), ['block', 'id', 'property', 'reachable', 'street']);
  const id = ok(await rpc(guard, 'guard_request_entry', { p_property: p2, p_name: 'عامل توصيل', p_phone: null, p_visitors: 1, p_plate: 'ب 222', p_reason: 'توصيل طلب' }));
  err(await rpc(guard, 'guard_confirm_walkin', { p_request: id }), 'APPROVAL_REQUIRED');
  err(await rpc(t.customer, 'decide_walkin', { p_request: id, p_approve: true }), 'NOT_FOUND'); err(await rpc(guard, 'decide_walkin', { p_request: id, p_approve: true }), 'NOT_FOUND'); err(await rpc(t.gm, 'decide_walkin', { p_request: id, p_approve: true }), 'NOT_FOUND');
  assert.equal((await get(t.customer2, `visitor_approval_requests?id=eq.${id}`)).body.length, 1);
  ok(await rpc(t.customer2, 'decide_walkin', { p_request: id, p_approve: true })); err(await rpc(t.customer2, 'decide_walkin', { p_request: id, p_approve: false }), 'ALREADY_DECIDED');
  assert.ok((await get(guard, 'notifications')).body.some((n: any) => n.title === 'وافق الساكن على الدخول'));
  err(await rpc(guard2, 'guard_confirm_walkin', { p_request: id }), 'NOT_FOUND');
  const entry = ok(await rpc(guard, 'guard_confirm_walkin', { p_request: id })); err(await rpc(guard, 'guard_confirm_walkin', { p_request: id }), 'ALREADY_INSIDE');
  assert.ok(ok(await rpc(guard, 'guard_inside', { p_q: num })).some((x: any) => x.id === entry)); ok(await rpc(guard, 'guard_confirm_exit', { p_entry: entry }));
  const no = ok(await rpc(guard, 'guard_request_entry', { p_property: p2, p_name: 'زائر مرفوض', p_phone: null, p_visitors: 1, p_plate: null, p_reason: 'زيارة' })); ok(await rpc(t.customer2, 'decide_walkin', { p_request: no, p_approve: false })); err(await rpc(guard, 'guard_confirm_walkin', { p_request: no }), 'APPROVAL_REQUIRED');
  const late = ok(await rpc(guard, 'guard_request_entry', { p_property: p2, p_name: 'متأخر', p_phone: null, p_visitors: 1, p_plate: null, p_reason: 'زيارة' })); await pool.query(`update visitor_approval_requests set expires_at = now() - interval '1 second' where id=$1`, [late]); err(await rpc(t.customer2, 'decide_walkin', { p_request: late, p_approve: true }), 'EXPIRED');
  await pool.query('select app.run_security_minutely()'); assert.equal((await one('select status from visitor_approval_requests where id=$1', [late])).status, 'expired');
});

test('أ10) السجل لا يُعدل، ولا كتابة مباشرة، ولا دوال أمن لمجهول', async () => {
  await assert.rejects(pool.query(`update visitor_access_logs set visitor_name='x'`), /IMMUTABLE/); await assert.rejects(pool.query(`delete from visitor_access_logs`), /IMMUTABLE/);
  for (const tb of ['compound_gates', 'security_guards', 'guard_gate_assignments', 'guard_shifts', 'visitor_policies', 'visitor_profiles', 'visitor_pass_tokens', 'visitor_approval_requests', 'visitor_access_logs', 'visitor_vehicles', 'security_incidents', 'security_notifications'])
    for (const x of [null, t.customer, guard, t.gm]) for (const m of ['POST', 'PATCH', 'DELETE']) assert.ok((await call(x, m, `/rest/v1/${tb}`, m === 'DELETE' ? undefined : { created_at: '2020-01-01' })).status >= 400, `${m} ${tb}`);
  for (const f of ['guard_me', 'guard_dashboard', 'security_dashboard', 'save_gate']) assert.ok((await rpc(null, f, f.startsWith('guard') ? {} : { p_project: P })).status >= 400, f);
  const dash = ok(await rpc(t.gm, 'security_dashboard', { p_project: P })); assert.ok(dash.entries_today >= 4 && dash.denied_month >= 4 && dash.active_guards === 2);
  err(await rpc(t.accountant, 'security_dashboard', { p_project: P }), 'FORBIDDEN'); err(await rpc(guard, 'security_dashboard', { p_project: P }), 'FORBIDDEN');
  assert.ok(Number((await one(`select count(*) n from audit_logs where action in ('security.scan','security.entry','security.exit','visitor.walkin_approved')`)).n) > 10);
});

test('أ11) تغيير البوابة ينهي المناوبة، وإغلاق البوابة يوقف العمل', async () => {
  ok(await rpc(t.gm, 'assign_guard_gate', { p_guard: gid2, p_gate: main }));
  err(await rpc(guard2, 'guard_scan', { p_input: 'x' }), 'NOT_ON_SHIFT'); ok(await rpc(guard2, 'guard_start_shift'));
  assert.ok((await get(guard2, 'notifications')).body.some((n: any) => n.title === 'تغيرت بوابتك'));
  ok(await rpc(t.gm, 'save_gate', { p_project: P, p_id: main, p_name: 'البوابة الرئيسية', p_number: 1, p_kind: 'main', p_open: false, p_lng: null, p_lat: null, p_opens: null, p_closes: null, p_note: '' }));
  err(await rpc(guard2, 'guard_scan', { p_input: 'x' }), 'GATE_CLOSED');
  await pool.query('update compound_gates set is_open = true');
  ok(await rpc(guard2, 'guard_end_shift', { p_note: 'المفاتيح في الغرفة' }));
  assert.equal(ok(await rpc(guard, 'guard_shift_history')).handover.note, 'المفاتيح في الغرفة');
});

test('أ12) التعطيل وإعادة تعيين كلمة المرور وإنهاء الجلسات تسري فوراً', async () => {
  await new Promise((r) => setTimeout(r, 1100));
  ok(await rpc(t.gm, 'revoke_guard_sessions', { p_guard: gid })); err(await rpc(guard, 'guard_me'), 'SESSION_REVOKED');
  await new Promise((r) => setTimeout(r, 1100));
  guard = ok(await signIn('+9647509000001')).access_token; ok(await rpc(guard, 'guard_me'));
  ok(await fn(t.gm, { action: 'reset_password', guard_id: gid, password: 'New-pass-2027' })); err(await rpc(guard, 'guard_me'), 'SESSION_REVOKED');
  assert.equal((await signIn('+9647509000001')).status, 400);
  await new Promise((r) => setTimeout(r, 1100));
  guard = ok(await signIn('+9647509000001', 'New-pass-2027')).access_token; ok(await rpc(guard, 'guard_me'));
  err(await rpc(t.gm, 'set_guard_active', { p_guard: gid, p_active: false, p_reason: '' }), 'REASON_REQUIRED');
  ok(await rpc(t.gm, 'set_guard_active', { p_guard: gid, p_active: false, p_reason: 'إيقاف تأديبي' })); err(await rpc(guard, 'guard_me'), 'ACCOUNT_DISABLED');
  err(await rpc(guard, 'guard_scan', { p_input: 'x' }), 'ACCOUNT_DISABLED');
  assert.ok((await one('select ended_at from guard_shifts where guard_id=$1 order by started_at desc limit 1', [gid])).ended_at);
  assert.ok(uuid());
});
