// اختبارات القبول 1–12 من المواصفة، عبر HTTP وبجلسات مستخدمين حقيقية فوق RLS
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { acceptedContract, approveAll, balance, BASE, call, close, DOCS, freePlot, get, login, newCustomer, P, pay, pool, property, pushLog, reserve, rpc, SERVICE, submitDocs, upload, uuid } from './helpers.ts';
import { hmacHex } from '../../supabase/functions/_shared/providers.ts';
const t = {} as Record<'gm' | 'ops' | 'accountant' | 'support' | 'sales' | 'auditor', string>;
before(async () => { for (const k of ['gm', 'ops', 'accountant', 'support', 'sales', 'auditor'] as const) t[k] = await login(k); });
after(close);
const err = (r: { status: number; body: any }, m: string) => { assert.ok(r.status >= 400, `توقعنا رفضاً (${m}) فجاء ${r.status} ${JSON.stringify(r.body)}`); assert.match(String(r.body?.message), new RegExp(m)); };

test('1) عشرون عميلاً يتنافسون على قطعة واحدة: ينجح واحد فقط', async () => {
  const users = await Promise.all(Array.from({ length: 20 }, newCustomer)), plot = await freePlot();
  const rs = await Promise.all(users.map((u) => rpc(u.token, 'create_reservation', { p_property: plot.id, p_idempotency_key: uuid() })));
  assert.equal(rs.filter((r) => r.status === 200).length, 1); for (const r of rs.filter((x) => x.status !== 200)) err(r, 'PROPERTY_NOT_AVAILABLE');
  assert.equal((await get(users[1]!.token, `v_map_properties?id=eq.${plot.id}`)).body[0].status, 'reserved');
});
test('1ب) إعادة الطلب بالمفتاح نفسه لا تنشئ حجزاً ثانياً، والحد الأقصى يصمد أمام التوازي', async () => {
  const u = await newCustomer(), plot = await freePlot(), key = uuid(), body = { p_property: plot.id, p_idempotency_key: key };
  const [a, b] = await Promise.all([rpc(u.token, 'create_reservation', body), rpc(u.token, 'create_reservation', body)]);
  const again = await rpc(u.token, 'create_reservation', body); assert.equal(again.status, 200); assert.ok([a, b].some((x) => x.body.id === again.body.id));
  assert.equal(Number((await pool.query('select count(*) n from reservations where customer_id=$1', [u.id])).rows[0].n), 1);
  const w = await newCustomer(), plots = (await pool.query(`select id from properties where status='available' and is_published order by number desc limit 5`)).rows;
  const rs = await Promise.all(plots.map((p) => rpc(w.token, 'create_reservation', { p_property: p.id, p_idempotency_key: uuid() }))); assert.equal(rs.filter((r) => r.status === 200).length, 2);
});
test('2) انتهاء المهلة يحرر القطعة، ولا يمس حجز عميل لاحق', async () => {
  const a = await newCustomer(), b = await newCustomer(), plot = await freePlot(), r1 = await reserve(a, plot.id);
  await pool.query(`update reservations set expires_at = now() - interval '1 second' where id=$1`, [r1]);
  err(await rpc(a.token, 'submit_reservation', { p_reservation: r1 }), 'RESERVATION_EXPIRED');
  await pool.query('select app.run_minutely()'); assert.equal((await property(plot.number)).status, 'available');
  const r2 = await reserve(b, plot.id); await pool.query('select app.run_minutely()'); err(await rpc(a.token, 'cancel_reservation', { p_reservation: r1, p_reason: null }), 'INVALID_TRANSITION');
  assert.equal((await property(plot.number)).status, 'reserved'); assert.equal((await get(b.token, `reservations?id=eq.${r2}`)).body[0].status, 'temporary');
});
test('2ب) الرفض يحرر القطعة، والدفعة المعلقة تمنع التحرير', async () => {
  const u = await newCustomer(), plot = await freePlot(), r = await reserve(u, plot.id); await submitDocs(u, r);
  err(await rpc(t.support, 'review_reservation', { p_reservation: r, p_decision: 'reject' }), 'REASON_REQUIRED');
  await pool.query(`update app_settings set value='1000000' where key='reservation.deposit_amount'`);
  const p = await rpc(t.accountant, 'record_manual_payment', { p_contract: null, p_reservation: r, p_amount: 1_000_000, p_method: 'cash', p_reference: null, p_note: null, p_idempotency_key: uuid() }); assert.equal(p.status, 200);
  err(await rpc(t.support, 'review_reservation', { p_reservation: r, p_decision: 'reject', p_reason: 'صورة غير مطابقة' }), 'HAS_PENDING_MONEY');
  await rpc(t.gm, 'decide_payment', { p_payment: p.body, p_approve: false, p_reason: 'لم يُستلم' });
  assert.equal((await rpc(t.support, 'review_reservation', { p_reservation: r, p_decision: 'reject', p_reason: 'صورة غير مطابقة' })).status, 204);
  assert.equal((await property(plot.number)).status, 'available'); await pool.query(`update app_settings set value='0' where key='reservation.deposit_amount'`);
});
test('3) تغيير السعر يصل للعميل، والحجز محمي السعر', async () => {
  const u = await newCustomer(), plot = await freePlot(), before = plot.total_price, r = await reserve(u, plot.id), street = (await property(plot.number)).street_id, scope = { street_id: street };
  const pv = await rpc(t.ops, 'preview_price_change', { p_project: P, p_scope: scope, p_mode: 'percent', p_value: 10 }); assert.ok(pv.body.length > 0); assert.ok(!pv.body.some((x: any) => x.id === plot.id), 'المحجوز مستثنى');
  err(await rpc(t.ops, 'apply_price_change', { p_project: P, p_scope: scope, p_mode: 'percent', p_value: 10, p_reason: 'تحديث السوق', p_expected_count: pv.body.length + 1 }), 'STALE_VERSION');
  const ap = await rpc(t.ops, 'apply_price_change', { p_project: P, p_scope: scope, p_mode: 'percent', p_value: 10, p_reason: 'تحديث السوق', p_expected_count: pv.body.length }); assert.equal(ap.body.applied, pv.body.length);
  const s = (await get(null, `v_map_properties?id=eq.${pv.body[0].id}`)).body[0]; assert.equal(s.price_per_sqm, pv.body[0].new_price); assert.equal(s.total_price, pv.body[0].new_total);
  assert.equal((await get(u.token, `reservations?id=eq.${r}`)).body[0].price_snapshot, before);
  assert.equal(Number((await pool.query('select count(*) n from price_history where batch_id=$1', [ap.body.batch_id])).rows[0].n), pv.body.length);
});
test('4) البحث عن 104 و255 ومثال الملف المرجعي', async () => {
  const a = (await get(null, 'v_map_properties?number=eq.104')).body; assert.equal(a.length, 1); assert.equal(a[0].street_name, 'زقاق 5'); assert.equal(a[0].total_price, 100_000_000); assert.equal(a[0].geometry.type, 'Polygon');
  assert.equal((await get(null, 'v_map_properties?number=eq.255')).body.length, 1); assert.equal((await get(null, 'v_map_properties?number=eq.265')).body.length, 0, 'المحجوب لا يظهر للزائر'); assert.equal((await get(t.ops, 'v_map_properties?number=eq.265')).body.length, 1);
});
test('5) المستمسكات: رفض بسبب، إعادة رفع، ولا يصل إليها غير المخول', async () => {
  const a = await newCustomer(), b = await newCustomer(), plot = await freePlot(), r = await reserve(a, plot.id);
  err(await rpc(a.token, 'submit_reservation', { p_reservation: r }), 'DOCUMENTS_MISSING');
  assert.ok((await upload(b.token, 'verification', `${a.id}/${r}/x.png`)).status >= 400, 'الرفع في مجلد عميل آخر'); assert.ok((await upload(a.token, 'verification', `${a.id}/${r}/x.html`, 'text/html')).status >= 400);
  err(await rpc(a.token, 'register_verification_document', { p_reservation: r, p_doc_type: DOCS[0], p_path: `${a.id}/${r}/ghost.png` }), 'FILE_NOT_UPLOADED');
  await submitDocs(a, r); const docs = (await get(t.support, 'verification_documents?status=eq.pending&order=created_at.desc&limit=3')).body, d = docs[0];
  err(await rpc(t.support, 'review_document', { p_document: d.id, p_accept: false }), 'REASON_REQUIRED'); await rpc(t.support, 'review_document', { p_document: d.id, p_accept: false, p_reason: 'الصورة غير واضحة' });
  err(await rpc(t.support, 'review_reservation', { p_reservation: r, p_decision: 'approve' }), 'DOCUMENTS_NOT_ACCEPTED');
  await rpc(t.support, 'review_reservation', { p_reservation: r, p_decision: 'needs_changes', p_reason: 'أعد رفع الصورة' });
  // العزل: B والمبيعات والمحاسب
  for (const x of [b.token, t.sales, t.accountant, t.auditor]) { assert.equal((await get(x, `verification_documents?id=eq.${d.id}`)).body.length, 0); assert.equal((await call(x, 'POST', '/functions/v1/file-access', { kind: 'verification', id: d.id })).status, 403); assert.ok((await call(x, 'POST', `/storage/v1/object/sign/verification/${d.storage_path}`, { expiresIn: 60 })).status >= 400); }
  for (const x of [a.token, t.support]) { const f = await call(x, 'POST', '/functions/v1/file-access', { kind: 'verification', id: d.id }); assert.equal(f.status, 200); assert.equal((await fetch(f.body.url)).status, 200); assert.ok((await fetch(f.body.url.replace(/token=.*/, 'token=a.b.c'))).status >= 400); }
  const denied = await get(t.gm, `audit_logs?action=eq.file.access_denied&target_id=eq.${d.id}`); assert.equal(denied.body.length, 4);
  const path = `${a.id}/${r}/new.png`; await upload(a.token, 'verification', path); assert.equal((await rpc(a.token, 'register_verification_document', { p_reservation: r, p_doc_type: d.doc_type, p_path: path })).status, 200); assert.equal((await rpc(a.token, 'submit_reservation', { p_reservation: r })).status, 204); assert.equal((await approveAll(t.support, r)).status, 204);
});
test('5ب) لا يرى عميل شيئاً من بيانات عميل آخر في أي جدول أو View', async () => {
  const u = await newCustomer();
  for (const x of ['reservations', 'v_reservations', 'contracts', 'v_contracts', 'installments', 'v_installments', 'payments', 'v_payments', 'payment_allocations', 'refunds', 'receipts', 'contract_versions', 'contract_acceptances', 'documents', 'v_documents', 'document_versions', 'support_tickets', 'v_tickets', 'ticket_messages', 'notifications', 'reservation_events', 'audit_logs', 'user_roles', 'v_staff', 'price_history', 'notification_campaigns', 'reconciliation_records', 'contract_templates', 'document_access_logs']) { const r = await get(u.token, `${x}?limit=5`); assert.equal(r.status, 200, x); assert.deepEqual(r.body, [], `تسرّب من ${x}`); }
  assert.deepEqual((await get(u.token, 'profiles')).body.map((p: any) => p.id), [u.id]); assert.equal((await get(u.token, 'v_customers')).body.length, 1);
  for (const x of ['payments', 'reservations', 'profiles', 'audit_logs', 'v_contracts', 'customers', 'payment_webhook_events', 'device_tokens', 'analytics_events']) assert.ok((await get(null, x)).status >= 400, `الزائر وصل إلى ${x}`);
  for (const x of ['payment_webhook_events', 'device_tokens', 'notification_jobs', 'analytics_events']) assert.equal((await get(t.gm, x)).status, 403);
});
test('5ج) الكتابة المباشرة على كل جدول مرفوضة حتى للمدير', async () => {
  const tabs = (await pool.query(`select tablename from pg_tables where schemaname='public'`)).rows.map((r) => r.tablename);
  const bad = (await pool.query(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated') and privilege_type <> 'SELECT'`)).rows; assert.deepEqual(bad, []);
  assert.deepEqual((await pool.query(`select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity`)).rows, []);
  for (const x of tabs) assert.ok((await call(t.gm, 'DELETE', `/rest/v1/${x}`)).status === 403, x);
  assert.equal((await call(t.gm, 'PATCH', '/rest/v1/properties?number=eq.104', { price_per_sqm: 1 })).status, 403); assert.equal((await call(t.gm, 'POST', '/rest/v1/user_roles', { user_id: uuid(), project_id: P, role_key: 'general_manager' })).status, 403);
});
test('5د) كل دالة SECURITY DEFINER تثبّت search_path، ولا تصل anon إلا للمسموح', async () => {
  assert.deepEqual((await pool.query(`select proname from pg_proc where pronamespace in ('public'::regnamespace,'app'::regnamespace) and prosecdef and not coalesce(array_to_string(proconfig,',') like '%search_path=%',false)`)).rows, []);
  const a = (await pool.query(`select proname from pg_proc where pronamespace='public'::regnamespace and has_function_privilege('anon',oid,'execute') order by 1`)).rows.map((r) => r.proname); assert.deepEqual(a, ['public_pass', 'server_now', 'track_property_view', 'verify_receipt']);
  for (const f of ['process_payment_webhook', 'claim_notification_jobs', 'complete_notification_jobs']) assert.equal((await pool.query(`select has_function_privilege('authenticated',oid,'execute') x from pg_proc where proname=$1`, [f])).rows[0].x, false);
  assert.deepEqual((await pool.query(`select c.relname from pg_class c where relnamespace='public'::regnamespace and relkind='v' and not coalesce(array_to_string(reloptions,',') like '%security_invoker=true%',false)`)).rows, []);
});
test('6) فصل الصلاحيات ومنع رفع الدور', async () => {
  const id104 = (await property('104')).id, scope = { property_ids: [id104] };
  for (const x of [t.accountant, t.sales, t.support, t.auditor]) { err(await rpc(x, 'apply_price_change', { p_project: P, p_scope: scope, p_mode: 'set', p_value: 1, p_reason: 'محاولة', p_expected_count: 1 }), 'FORBIDDEN'); err(await rpc(x, 'set_property_blocked', { p_property: id104, p_blocked: true, p_reason: 'محاولة' }), 'FORBIDDEN'); }
  for (const x of ['payments', 'v_payments', 'payment_allocations', 'v_installments', 'v_contracts']) assert.deepEqual((await get(t.sales, x)).body, [], `المبيعات قرأت ${x}`);
  const d = await rpc(t.ops, 'get_dashboard', { p_project: P, p_from: '2026-01-01', p_to: '2026-12-31' }); assert.equal(d.body.finance_visible, false); assert.equal(d.body.net_collected_total, undefined);
  const sales = (await get(t.sales, 'v_customers')).body; assert.ok(sales.length > 0 && sales.every((c: any) => c.assigned_name === 'مبيعات تجريبي'));
  const u = await newCustomer(); for (const [x, target] of [[u.token, u.id], [t.accountant, '00000000-0000-4000-9000-000000000003'], [t.sales, u.id]] as const) err(await rpc(x, 'set_staff_role', { p_project: P, p_user: target, p_role: 'general_manager', p_grant: true, p_reason: 'محاولة' }), 'FORBIDDEN');
  err(await rpc(t.gm, 'set_staff_role', { p_project: P, p_user: '00000000-0000-4000-9000-000000000001', p_role: 'auditor', p_grant: true, p_reason: 'محاولة' }), 'CANNOT_CHANGE_OWN_ROLE');
  err(await rpc(u.token, 'get_dashboard', { p_project: P, p_from: '2026-01-01', p_to: '2026-12-31' }), 'FORBIDDEN');
});
test('6ب) المشاريع معزولة، والموظف المعطّل يفقد الوصول فوراً، وMFA عند إلزامه', async () => {
  const p2 = uuid(); await pool.query(`insert into projects(id,slug,name) values ($1,'p2','مشروع آخر')`, [p2]); await pool.query(`insert into app_settings(project_id,key,value) values ($1,'x','1')`, [p2]);
  for (const x of [t.gm, t.ops]) { assert.deepEqual((await get(x, `projects?id=eq.${p2}`)).body, []); assert.deepEqual((await get(x, `app_settings?project_id=eq.${p2}`)).body, []); err(await rpc(x, 'save_property', { p_project: p2, p_data: {} }), 'FORBIDDEN'); }
  err(await rpc(t.gm, 'set_role_permission', { p_project: P, p_role: 'sales', p_permission: 'payments.read', p_grant: true, p_reason: 'دور مشترك بين مشروعين' }), 'FORBIDDEN');
  await pool.query('delete from app_settings where project_id=$1', [p2]); await pool.query('delete from projects where id=$1', [p2]);
  const s = '00000000-0000-4000-9000-000000000006'; assert.ok((await get(t.auditor, 'audit_logs?limit=1')).body.length); await rpc(t.gm, 'set_staff_active', { p_project: P, p_user: s, p_active: false, p_reason: 'اختبار التعطيل' }); assert.deepEqual((await get(t.auditor, 'audit_logs?limit=1')).body, []); await rpc(t.gm, 'set_staff_active', { p_project: P, p_user: s, p_active: true, p_reason: 'انتهى الاختبار' });
  await pool.query(`update app_settings set value='true' where key='security.require_staff_mfa'`); assert.deepEqual((await get(t.gm, 'v_payments?limit=1')).body, []); await pool.query(`update app_settings set value='false' where key='security.require_staff_mfa'`);
});
const hook = async (o: object, secret = 'sandbox-local') => { const b = JSON.stringify(o); return call(null, 'POST', '/functions/v1/payment-webhook?provider=sandbox', b, { 'x-signature': await hmacHex(secret, b) }); };
test('7) الدفع الإلكتروني: توقيع، تكرار متزامن، مبلغ وعملة خاطئان، وفشل بلا أثر', async () => {
  const c = await acceptedContract(t), b0 = await balance(c.contract);
  const s = async (amount: number) => (await call(c.u.token, 'POST', '/functions/v1/payment-session', { contract_id: c.contract, amount, method: 'sandbox', idempotency_key: uuid() })).body;
  const p1 = await s(10_000_000); assert.match(p1.redirect_url, /sandbox-checkout/); assert.equal(await balance(c.contract), b0, 'بدء الدفع لا يغيّر الرصيد'); assert.deepEqual((await get(c.u.token, `receipts?payment_id=eq.${p1.payment_id}`)).body, []);
  const ok = { event_id: uuid(), payment_id: p1.payment_id, reference: `S-${uuid()}`, status: 'confirmed', amount: 10_000_000, currency: 'IQD' };
  assert.equal((await hook(ok, 'wrong')).status, 401); assert.equal((await hook({ ...ok, event_id: uuid(), amount: 1 })).body.outcome, 'amount_mismatch'); assert.equal((await hook({ ...ok, event_id: uuid(), currency: 'USD' })).body.outcome, 'currency_mismatch'); assert.equal(await balance(c.contract), b0);
  const out = (await Promise.all(Array.from({ length: 10 }, () => hook(ok)))).map((r) => r.body.outcome); assert.equal(out.filter((o) => o === 'confirmed').length, 1); assert.equal(out.filter((o) => o === 'duplicate').length, 9);
  assert.equal((await hook({ ...ok, event_id: uuid() })).body.outcome, 'ignored'); assert.equal(await balance(c.contract), b0 - 10_000_000); assert.equal((await get(c.u.token, `receipts?payment_id=eq.${p1.payment_id}`)).body.length, 1);
  const p2 = await s(5_000_000); assert.equal((await hook({ event_id: uuid(), payment_id: p2.payment_id, reference: 'x', status: 'failed', amount: 5_000_000, currency: 'IQD' })).body.outcome, 'failed'); assert.equal(await balance(c.contract), b0 - 10_000_000);
  err(await rpc(t.gm, 'decide_payment', { p_payment: p2.payment_id, p_approve: true }), 'PROVIDER_CONFIRM_ONLY'); err(await call(c.u.token, 'POST', '/functions/v1/payment-session', { contract_id: c.contract, amount: 1000, method: 'zaincash', idempotency_key: uuid() }), 'PROVIDER_NOT_CONFIGURED');
  const other = await newCustomer(); err(await call(other.token, 'POST', '/functions/v1/payment-session', { contract_id: c.contract, amount: 1000, method: 'sandbox', idempotency_key: uuid() }), 'NOT_FOUND');
  assert.equal((await get(t.accountant, `reconciliation_records?payment_id=eq.${p1.payment_id}`)).body.length, 2);
});
test('7ب) دفعات متزامنة لا تتجاوز الرصيد، وقاعدة الشخصين', async () => {
  const c = await acceptedContract(t), b0 = await balance(c.contract), body = () => ({ p_contract: c.contract, p_reservation: null, p_amount: b0 * 0.6, p_method: 'cash', p_reference: null, p_note: null, p_idempotency_key: uuid() });
  const rs = await Promise.all([rpc(t.accountant, 'record_manual_payment', body()), rpc(t.accountant, 'record_manual_payment', body())]); assert.equal(rs.filter((r) => r.status === 200).length, 1); err(rs.find((r) => r.status !== 200)!, 'AMOUNT_EXCEEDS_BALANCE');
  const id = rs.find((r) => r.status === 200)!.body; assert.equal(await balance(c.contract), b0, 'المعلق ليس محصّلاً'); err(await rpc(t.accountant, 'decide_payment', { p_payment: id, p_approve: true }), 'FOUR_EYES');
  const two = await Promise.all([1, 2].map(() => rpc(t.gm, 'decide_payment', { p_payment: id, p_approve: true }))); assert.equal(two.filter((r) => r.status === 204).length, 1); assert.equal(await balance(c.contract), b0 - b0 * 0.6);
  err(await rpc(t.accountant, 'record_manual_payment', { ...body(), p_amount: 1000, p_method: 'check' }), 'REFERENCE_REQUIRED');
});
test('8) الدفع الجزئي والاسترداد والوصل وQR', async () => {
  const c = await acceptedContract(t), b0 = await balance(c.contract), p = await pay(t, c.contract, 13_000_000), inst = async () => (await get(c.u.token, `v_installments?contract_id=eq.${c.contract}&order=seq`)).body;
  let i = await inst(); assert.equal(i.reduce((s: number, x: any) => s + x.amount, 0), c.plot.total_price, 'مجموع الأقساط = قيمة العقد'); assert.equal(i[0].status, 'paid'); assert.equal(i[1].paid, 3_000_000); assert.equal(i[1].status, 'partial');
  const rc = (await get(c.u.token, `v_payments?id=eq.${p}`)).body[0], v = await call(null, 'POST', '/rest/v1/rpc/verify_receipt', { p_token: rc.verify_token }); assert.equal(v.body.valid, true); assert.equal(v.body.amount, 13_000_000); assert.deepEqual(Object.keys(v.body).sort(), ['amount', 'currency', 'is_demo', 'issued_at', 'number', 'project', 'refunded', 'valid']); assert.equal((await call(null, 'POST', '/rest/v1/rpc/verify_receipt', { p_token: uuid() })).body.valid, false);
  const rf = await rpc(t.accountant, 'request_refund', { p_payment: p, p_amount: 4_000_000, p_reason: 'دفع زائد' }); err(await rpc(t.accountant, 'decide_refund', { p_refund: rf.body, p_approve: true }), 'FOUR_EYES'); err(await rpc(t.accountant, 'request_refund', { p_payment: p, p_amount: 9_500_000, p_reason: 'يتجاوز المتاح' }), 'AMOUNT_EXCEEDS_BALANCE');
  assert.equal((await rpc(t.gm, 'decide_refund', { p_refund: rf.body, p_approve: true })).status, 204); i = await inst(); assert.equal(i[1].paid, 0); assert.equal(i[0].paid, 9_000_000); assert.equal(await balance(c.contract), b0 - 9_000_000);
  err(await rpc(t.gm, 'cancel_contract', { p_contract: c.contract, p_reason: 'طلب العميل' }), 'HAS_PENDING_MONEY');
  const rest = await rpc(t.accountant, 'request_refund', { p_payment: p, p_amount: 9_000_000, p_reason: 'إلغاء العقد' }); await rpc(t.gm, 'decide_refund', { p_refund: rest.body, p_approve: true }); assert.equal((await call(null, 'POST', '/rest/v1/rpc/verify_receipt', { p_token: rc.verify_token })).body.valid, false);
  assert.equal((await rpc(t.gm, 'cancel_contract', { p_contract: c.contract, p_reason: 'طلب العميل' })).status, 204); assert.equal((await property(c.plot.number)).status, 'available');
});
test('8ب) البيع لا يتم إلا بالقبول والمقدمة والوثيقة النهائية', async () => {
  const c = await acceptedContract(t); err(await rpc(t.gm, 'finalize_sale', { p_contract: c.contract }), 'DOWN_PAYMENT_REQUIRED'); assert.equal((await property(c.plot.number)).status, 'reserved');
  await pay(t, c.contract, 10_000_000); err(await rpc(t.gm, 'finalize_sale', { p_contract: c.contract }), 'FINAL_DOCUMENT_REQUIRED'); err(await rpc(t.ops, 'finalize_sale', { p_contract: c.contract }), 'FORBIDDEN');
  const path = `${P}/${uuid()}.pdf`; await upload(t.ops, 'documents', path, 'application/pdf'); const d = await rpc(t.ops, 'save_document', { p_project: P, p_document: null, p_category: 'contract_final', p_title: 'العقد النهائي', p_path: path, p_contract: c.contract }); assert.equal(d.status, 200);
  assert.deepEqual((await get(c.u.token, `v_documents?contract_id=eq.${c.contract}`)).body, [], 'غير المعتمد لا يظهر للعميل'); await rpc(t.gm, 'decide_document', { p_document: d.body, p_status: 'approved' }); const doc = (await get(c.u.token, `v_documents?contract_id=eq.${c.contract}`)).body[0];
  assert.equal((await call(c.u.token, 'POST', '/functions/v1/file-access', { kind: 'document', id: doc.version_id, action: 'download' })).status, 200); const o = await newCustomer(); assert.equal((await call(o.token, 'POST', '/functions/v1/file-access', { kind: 'document', id: doc.version_id })).status, 403);
  assert.equal((await rpc(t.gm, 'finalize_sale', { p_contract: c.contract })).status, 204); assert.equal((await property(c.plot.number)).status, 'sold'); err(await rpc(t.gm, 'cancel_reservation', { p_reservation: c.res, p_reason: 'محاولة تجاوز' }), 'CONTRACT_EXISTS');
});
test('8ج) تعديل العقد نسخة جديدة تلغي القبول السابق، ولا يقبل العميل نسخة قديمة', async () => {
  const c = await acceptedContract(t), old = (await get(c.u.token, `contract_versions?contract_id=eq.${c.contract}`)).body[0]; assert.match(old.body, new RegExp(c.plot.number));
  await rpc(t.ops, 'revise_contract', { p_contract: c.contract, p_body: 'نص معدل للعقد رقم {{contract_code}} بشروط جديدة', p_reason: 'تصحيح بند' }); assert.deepEqual((await get(c.u.token, `contracts?id=eq.${c.contract}`)).body, []); await rpc(t.ops, 'submit_contract', { p_contract: c.contract }); await rpc(t.gm, 'approve_contract', { p_contract: c.contract });
  err(await rpc(c.u.token, 'accept_contract', { p_version: old.id, p_sha256: old.sha256 }), 'STALE_VERSION'); assert.equal((await get(c.u.token, `contract_versions?contract_id=eq.${c.contract}`)).body.length, 2);
});
test('9) تذكير قبل 3 أيام مرة واحدة، ولا يصل لمن سدد', async () => {
  const i = (await pool.query(`select v.id, v.due_date::text d, v.customer_id from v_installments v join contracts c on c.id=v.contract_id where c.status='active' and v.status='upcoming' order by v.due_date limit 1`)).rows[0], run = async (d: string) => Number((await pool.query(`select app.run_installment_reminders($1::date - 3) n`, [d])).rows[0].n);
  assert.ok(await run(i.d) >= 1); assert.equal(await run(i.d), 0, 'لا تكرار'); assert.equal((await pool.query(`select count(*)::int n from notifications where dedupe_key=$1`, [`inst:${i.id}:before`])).rows[0].n, 1);
  const paid = (await pool.query(`select v.id, v.due_date::text d from v_installments v where v.status='paid' order by due_date desc limit 1`)).rows[0]; await run(paid.d); assert.equal((await pool.query(`select count(*)::int n from notifications where dedupe_key=$1`, [`inst:${paid.id}:before`])).rows[0].n, 0);
});
test('9ب) حملة 20,000 مستخدم: دفعات، إعادة محاولة، وعاملان متوازيان بلا تكرار', async () => {
  await pool.query(`insert into auth.users(id, phone) select gen_random_uuid(), '96478' || lpad(g::text,8,'0') from generate_series(1,20000) g`); await pool.query(`insert into customers(project_id,user_id) select $1, id from profiles where phone like '96478%'`, [P]); await pool.query(`insert into device_tokens(token,user_id,platform) select 'ExponentPushToken[' || case when phone like '%00' then 'DeadToken' else '' end || id || ']', id, 'android' from profiles where phone like '96478%'`);
  await pool.query(`update notification_jobs set status='no_device'`); err(await rpc(t.sales, 'preview_campaign', { p_project: P, p_audience: { type: 'all' } }), 'FORBIDDEN');
  const n = (await rpc(t.gm, 'preview_campaign', { p_project: P, p_audience: { type: 'all' } })).body; assert.ok(n >= 20000); const t0 = Date.now(), id = (await rpc(t.gm, 'create_campaign', { p_project: P, p_title: 'إعلان هام', p_body: 'تم افتتاح مدخل جديد للمدينة.', p_audience: { type: 'all' }, p_expected: n })).body, enq = Date.now() - t0;
  pushLog.count = 0; pushLog.failNext = 3; const run = () => call(null, 'POST', '/functions/v1/push-dispatch', {}, { 'x-cron-secret': 'cron-local' }); assert.equal((await call(null, 'POST', '/functions/v1/push-dispatch', {}, { 'x-cron-secret': 'no' })).status, 403);
  const t1 = Date.now(); await Promise.all([run(), run()]); assert.ok((await pool.query(`select count(*)::int n from notification_jobs where status='queued'`)).rows[0].n > 0, 'الفاشل مجدول لإعادة المحاولة'); await pool.query(`update notification_jobs set next_attempt_at=now() where status='queued'`); await run();
  const s = (await pool.query(`select j.status, count(*)::int n from notification_jobs j join notifications x on x.id=j.notification_id where x.campaign_id=$1 group by 1`, [id])).rows; assert.equal(s.reduce((a, x) => a + x.n, 0), n); assert.equal(s.find((x) => x.status === 'sent')!.n, 20000); assert.equal(pushLog.count, 20000, 'رسالة واحدة لكل جهاز');
  assert.equal((await pool.query('select status from notification_campaigns where id=$1', [id])).rows[0].status, 'sent'); assert.equal((await pool.query('select count(*)::int n from device_tokens where not is_valid')).rows[0].n, 200); console.log(`# إدراج ${n} في الطابور: ${enq}ms، الإرسال لمزود وهمي: ${Date.now() - t1}ms`);
  await pool.query(`delete from notifications where campaign_id=$1`, [id]);
});
test('10) مؤشرات اللوحة تطابق القيود والتقارير', async () => {
  const d = (await rpc(t.gm, 'get_dashboard', { p_project: P, p_from: '2026-01-01', p_to: '2026-12-31' })).body, ps = (await get(t.accountant, 'v_payments')).body, cs = (await get(t.accountant, 'v_contracts')).body.filter((c: any) => ['active', 'completed'].includes(c.status));
  const sum = (a: any[], k: string) => a.reduce((s, x) => s + x[k], 0); assert.equal(d.net_collected_total, sum(ps, 'net_amount')); assert.equal(d.outstanding, sum(cs, 'balance')); assert.equal(d.overdue, sum(cs, 'overdue')); assert.equal(d.contract_value, sum(cs, 'total_amount')); assert.equal(sum(d.series, 'amount'), d.net_collected_period);
  for (const c of cs) assert.equal(c.total_amount - c.waived - c.paid, c.balance);
  const inv = d.inventory; assert.equal(inv.sold + inv.available + inv.reserved + inv.blocked, inv.total); assert.equal(inv.sold_ratio, Math.round(1000 * inv.sold / inv.sellable) / 10);
});
test('12) سجلات التدقيق والمال لا تُعدّل حتى من مالك القاعدة، وتسجل التغييرات', async () => {
  for (const q of ['update audit_logs set reason=null', 'delete from audit_logs', 'truncate audit_logs', 'delete from payments', 'update payment_allocations set amount=1', 'delete from receipts', 'update contract_versions set body=$$x$$', 'delete from price_history']) await assert.rejects(pool.query(q), /IMMUTABLE_RECORD/, q);
  const acts = new Set((await get(t.auditor, 'audit_logs?order=id.desc')).body.map((a: any) => a.action)); for (const a of ['price.changed', 'reservation.approve', 'payment.confirmed', 'refund.confirmed', 'contract.sale_finalized', 'staff.disabled', 'file.access_denied']) assert.ok((await get(t.auditor, `audit_logs?action=eq.${a}&limit=1`)).body.length, a); assert.ok(acts.size > 3);
});
test('GIS) الاستيراد: كشف الأخطاء كلها قبل الاعتماد، والاعتماد ذري', async () => {
  const sq = (x: number, y: number) => ({ type: 'Polygon', coordinates: [[[x, y], [x + 1e-4, y], [x + 1e-4, y + 1e-4], [x, y + 1e-4], [x, y]]] }), f = (number: string, geometry: unknown, p: object = {}) => ({ type: 'Feature', properties: { block: 'A', street: 'زقاق 5', number, area_sqm: '200', price_per_sqm: '500000', ...p }, geometry });
  const g104 = (await get(null, 'v_map_properties?number=eq.104')).body[0].geometry;
  const bad = [f('900', sq(0.01, 0.01)), f('900', sq(0.02, 0.02)), f('104', null), f('901', sq(0.01, 0.01)), f('902', g104), f('903', { type: 'Polygon', coordinates: [[[0.03, 0.03], [0.031, 0.031], [0.031, 0.03], [0.03, 0.031], [0.03, 0.03]]] }), f('904', sq(445000, 3700000)), f('905', null, { block: 'Z' }), f('906', null, { price_per_sqm: '12.5' })];
  const r = await rpc(t.ops, 'import_properties', { p_project: P, p_features: bad, p_commit: false }); assert.deepEqual(r.body.errors.map((e: any) => e.code), ['DUPLICATE_IN_FILE', 'ALREADY_EXISTS', 'GEOMETRY_OVERLAP', 'GEOMETRY_OVERLAP', 'GEOMETRY_INVALID', 'GEOMETRY_WRONG_CRS', 'BLOCK_NOT_FOUND', 'PRICE_INVALID']);
  err(await rpc(t.ops, 'import_properties', { p_project: P, p_features: bad, p_commit: true }), 'IMPORT_HAS_ERRORS'); assert.equal(await property('900'), undefined); err(await rpc(t.sales, 'import_properties', { p_project: P, p_features: bad, p_commit: false }), 'FORBIDDEN');
  assert.equal((await rpc(t.ops, 'import_properties', { p_project: P, p_features: [f('900', sq(0.01, 0.01)), f('901', sq(0.0101, 0.01))], p_commit: true })).body.imported, 2); assert.equal((await get(null, 'v_map_properties?number=eq.900')).body.length, 0, 'المستورد غير منشور حتى يعتمده مخول');
  err(await rpc(t.ops, 'set_property_geometry', { p_property: (await property('901')).id, p_geometry: g104 }), 'GEOMETRY_OVERLAP');
});
test('الدعم والتحليلات والخدمة', async () => {
  const u = await newCustomer(), o = await newCustomer(), k = (await rpc(u.token, 'create_ticket', { p_project: P, p_category: 'finance', p_subject: 'سؤال', p_body: 'متى القسط؟' })).body; err(await rpc(o.token, 'reply_ticket', { p_ticket: k, p_body: 'تطفل' }), 'NOT_FOUND');
  await rpc(t.support, 'reply_ticket', { p_ticket: k, p_body: 'ملاحظة داخلية', p_internal: true }); await rpc(t.support, 'reply_ticket', { p_ticket: k, p_body: 'أول الشهر' }); assert.deepEqual((await get(u.token, `ticket_messages?ticket_id=eq.${k}&order=created_at`)).body.map((m: any) => m.body), ['متى القسط؟', 'أول الشهر']);
  const id = (await property('104')).id, v = uuid(), n = async () => (await pool.query('select count(*)::int n from analytics_events where property_id=$1', [id])).rows[0].n, a = await n(); await rpc(null, 'track_property_view', { p_property: id, p_visitor: v }); await rpc(null, 'track_property_view', { p_property: id, p_visitor: v }); await rpc(t.gm, 'track_property_view', { p_property: id, p_visitor: uuid() }); assert.equal(await n(), a + 1);
  const inv = await call(t.gm, 'POST', '/functions/v1/staff-invite', { project_id: P, email: `x${Date.now()}@demo.test`, full_name: 'موظف جديد', role: 'sales' }); assert.equal(inv.status, 200); assert.equal((await call(t.ops, 'POST', '/functions/v1/staff-invite', { project_id: P, email: 'y@demo.test', full_name: 'موظف جديد', role: 'sales' })).status, 403);
  assert.equal((await fetch(`${BASE}/functions/v1/file-access`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } })).status, 204); assert.ok(SERVICE);
});
