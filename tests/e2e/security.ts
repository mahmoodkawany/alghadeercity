// رحلة الأمن: إنشاء حارس من اللوحة -> دخوله بالهاتف وكلمة المرور -> تصريح من الساكن -> مسح ودخول وخروج -> زائر دون تصريح وموافقة -> تعطيل الحارس
// المتطلبات: tests/local/reset.sh ثم gateway (54321)، وnext start (3000)، وتصدير الويب في apps/mobile/dist-web و apps/security/dist-web
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { extname, join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.ttf': 'font/ttf', '.png': 'image/png' }, SHOT = '.local/shots'; mkdirSync(SHOT, { recursive: true });
const serve = (root: string, port: number) => { const s = http.createServer((q, r) => { let f = join(root, decodeURIComponent(new URL(q.url!, 'http://x').pathname)); if (!existsSync(f) || !extname(f)) f = join(root, 'index.html'); r.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }); r.end(readFileSync(f)); }); s.listen(port); return s; };
const servers = [serve('apps/mobile/dist-web', 8081), serve('apps/security/dist-web', 8082)], M = 'http://localhost:8081', G = 'http://localhost:8082', A = 'http://localhost:3000';
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), errs: string[] = [], pages = new Map<string, Page>();
const open = async (n: string, mobile: boolean) => { const c = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ar-IQ', timezoneId: 'Asia/Baghdad', hasTouch: true } : { viewport: { width: 1440, height: 950 }, timezoneId: 'Asia/Baghdad' }); const p = await c.newPage(); p.setDefaultTimeout(15000); p.on('dialog', (d) => void d.accept()); p.on('pageerror', (e) => errs.push(`${n}: ${e.message.slice(0, 200)}`)); p.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|realtime|status of 40[0-9]/.test(m.text())) errs.push(`${n} ${p.url()}: ${m.text().slice(0, 200)}`); }); pages.set(n, p); return p; };
const step = async (n: string, f: () => Promise<unknown>) => { try { await f(); console.log('✓', n); } catch (e) { console.error('✗', n, '\n', (e as Error).message.slice(0, 900)); for (const [k, p] of pages) await p.screenshot({ path: `${SHOT}/fail-${k}.png` }).catch(() => {}); console.error(errs.join('\n')); process.exit(1); } };
const btn = (p: Page, name: string | RegExp) => p.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true }).last();
const shot = (p: Page, n: string) => p.waitForTimeout(800).then(() => p.screenshot({ path: `${SHOT}/${n}.png` }));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PHONE = '07710000001', PASS = 'Guard-2026';

const admin = await open('gm', false), guard = await open('guard', true), res = await open('customer', true);
await step('المدير ينشئ حساب حارس بصورة وكلمة مرور مؤكدة', async () => {
  await admin.goto(`${A}/login`); await admin.fill('[name=email]', 'gm@demo.alghadeer.test'); await admin.fill('[name=password]', 'Demo-12345!'); await admin.click('button[type=submit]'); await admin.getByRole('navigation').first().waitFor();
  await admin.goto(`${A}/security/guards`); await btn(admin, 'إنشاء حساب حارس').click(); const d = admin.getByRole('dialog');
  await d.getByLabel('رقم الهاتف').fill(PHONE); await d.getByLabel('كلمة المرور', { exact: true }).fill(PASS); await d.getByLabel('تأكيد كلمة المرور').fill('Other-2026'); await d.getByLabel('الاسم الكامل').fill('حسن كاظم'); await d.getByLabel(/الصورة الشخصية/).setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png }); await d.getByLabel('الرقم الوظيفي').fill('G-101'); await d.getByLabel('نوع المناوبة').selectOption('custom'); await d.getByLabel('بداية المناوبة').fill('00:00'); await d.getByLabel('نهاية المناوبة').fill('23:59'); await d.getByLabel('البوابة المخصصة').selectOption({ index: 1 });
  await btn(admin, 'إنشاء الحساب').click(); await d.getByText('كلمتا المرور غير متطابقتين.').waitFor(); await d.getByLabel('تأكيد كلمة المرور').fill(PASS); await btn(admin, 'إنشاء الحساب').click();
  await admin.getByText('أُنشئ حساب الحارس').waitFor(); await admin.getByRole('cell', { name: 'حسن كاظم' }).waitFor(); await shot(admin, 's-guards');
});
await step('الحارس لا يرى تسجيلاً ذاتياً، وكلمة المرور الخاطئة تُرفض', async () => {
  await guard.goto(`${G}/login`); await guard.getByText('Al Ghadeer Security').waitFor(); assert.equal(await guard.getByRole('button', { name: /إنشاء حساب/ }).count(), 0);
  await guard.getByLabel('رقم الهاتف').fill(PHONE); await guard.getByLabel('كلمة المرور', { exact: true }).fill('wrong-pass1'); await btn(guard, 'تسجيل الدخول').click(); await guard.getByText('رقم الهاتف أو كلمة المرور غير صحيحة.').waitFor(); await shot(guard, 's-login');
});
await step('الدخول بالهاتف وكلمة المرور ثم بدء المناوبة', async () => {
  await guard.getByLabel('كلمة المرور', { exact: true }).fill(PASS); await btn(guard, 'تسجيل الدخول').click(); await guard.getByText('حسن كاظم').waitFor(); await btn(guard, 'ابدأ المناوبة').click(); await guard.getByText(/في المناوبة منذ/).waitFor(); await shot(guard, 's-home');
});
let code = '', token = '';
await step('الساكن ينشئ تصريحاً من «زواري» وتظهر البطاقة بالرمز', async () => {
  await res.goto(`${M}/login`); await res.getByLabel('رقم الهاتف').fill('07700000001'); await btn(res, 'إرسال رمز التحقق').click(); await res.getByLabel('رمز التحقق').fill('123456'); await btn(res, /تأكيد|دخول/).click(); await res.getByRole('button', { name: 'زواري' }).click();
  await btn(res, 'تصريح زيارة جديد').click(); await res.getByLabel('اسم الزائر').fill('علي جاسم'); await res.getByLabel(/رقم هاتف الزائر/).fill('07801234567'); await res.getByLabel('رقم السيارة (اختياري)').fill('ب 4455'); await btn(res, 'من الآن').click(); await btn(res, '4 ساعات').click(); await btn(res, 'إصدار التصريح').click();
  await res.getByRole('img', { name: 'رمز QR للتصريح' }).waitFor(); await shot(res, 's-card');
});
await step('الرابط العام يعرض البطاقة دون حساب ودون بيانات الساكن', async () => {
  const pg = await import('pg'), db = new pg.default.Client({ host: '127.0.0.1', user: 'postgres', password: 'postgres', database: 'alghadeer' }); await db.connect(); ({ token, code } = (await db.query("select t.token, v.code from public.visitor_pass_tokens t join public.visitor_passes v on v.id=t.pass_id where v.visitor_name='علي جاسم'")).rows[0]); await res.getByText(code).first().waitFor(); await db.end();
  const anon = await open('visitor', true); await anon.goto(`${A}/pass/${token}`); await anon.getByText('علي جاسم').waitFor(); await anon.getByRole('img', { name: 'رمز QR للتصريح' }).waitFor(); assert.ok(!(await anon.content()).includes('07801234567')); await shot(anon, 's-public');
});
await step('الحارس يتحقق من الرمز فيظهر أخضر، ويؤكد الدخول', async () => {
  await btn(guard, 'مسح QR').click(); await guard.getByLabel('أو اكتب رقم التصريح').fill(`AGP1:${token}`); await btn(guard, 'تحقق').click(); await guard.getByText('تصريح صالح').waitFor(); await guard.getByText('علي جاسم').waitFor(); await shot(guard, 's-green'); await btn(guard, 'تأكيد الدخول').click(); await guard.getByText('سُجل الدخول').waitFor();
});
await step('إعادة المسح لا تكرر الدخول: تعرض الخروج، ثم يُسجل الخروج', async () => {
  await btn(guard, 'مسح رمز آخر').click(); await guard.getByLabel('أو اكتب رقم التصريح').fill(code); await btn(guard, 'تحقق').click(); await guard.getByText('داخل المجمع: سجّل خروجه').waitFor(); await btn(guard, 'تأكيد الخروج').click(); await guard.getByText('سُجل الخروج').waitFor();
  await btn(guard, 'مسح رمز آخر').click(); await guard.getByLabel('أو اكتب رقم التصريح').fill(code); await btn(guard, 'تحقق').click(); await guard.getByText('مرفوض', { exact: true }).waitFor(); await shot(guard, 's-red'); await btn(guard, 'الرئيسية').click();
});
await step('زائر دون تصريح: لا دخول قبل موافقة الساكن', async () => {
  const pg = await import('pg'), db = new pg.default.Client({ host: '127.0.0.1', user: 'postgres', password: 'postgres', database: 'alghadeer' }); await db.connect(); const num = (await db.query('select p.number from public.visitor_passes v join public.properties p on p.id=v.property_id where v.code=$1', [code])).rows[0].number; await db.end();
  await btn(guard, 'تسجيل زائر دون تصريح').click(); await guard.getByLabel('رقم المنزل').fill(num); await guard.getByRole('button', { name: new RegExp(`^${num}،`) }).first().click(); await guard.getByLabel('اسم الزائر').fill('كرار عباس'); await guard.getByLabel('سبب الزيارة').fill('توصيل أثاث'); await btn(guard, 'إرسال الطلب للساكن').click(); await guard.getByText('بانتظار الساكن').waitFor(); assert.equal(await guard.getByRole('button', { name: 'تأكيد الدخول' }).count(), 0);
  await res.goto(`${M}/visitors`); await res.getByText(/زائر عند البوابة ينتظر ردك/).click(); await res.getByText('كرار عباس').waitFor(); await shot(res, 's-approve'); await btn(res, 'أوافق على دخوله').click();
  await guard.getByText('وافق الساكن').waitFor(); await shot(guard, 's-approved'); await btn(guard, 'تأكيد الدخول').click(); await guard.getByText('دخل', { exact: true }).waitFor();
});
await step('السجل والحساب في تطبيق الحراس، ولوحة الأمن تحسب العمليات', async () => {
  await guard.goto(`${G}/log`); await guard.getByText('علي جاسم').first().waitFor(); await guard.getByText('كرار عباس').waitFor(); await shot(guard, 's-log');
  await guard.goto(`${G}/account`); await guard.getByText('G-101').waitFor(); await guard.getByRole('img', { name: 'صورة الحارس' }).waitFor();
  for (const [path, text] of [['/security', 'داخل المجمع الآن'], ['/security/gates', 'مواقع البوابات على خريطة المجمع'], ['/security/passes', 'علي جاسم'], ['/security/log', 'كرار عباس'], ['/security/visitors', 'ب 4455'], ['/security/shifts', 'مفتوحة'], ['/security/houses', 'المنازل'], ['/security/operations', 'تسجيل دخول'], ['/security/reports', 'أنواع الزيارة'], ['/security/policy', 'سياسة الزيارات']] as const) { await admin.goto(`${A}${path}`); await admin.getByText(text).first().waitFor(); await shot(admin, `s-admin${path.replaceAll('/', '-')}`); }
  const x = await admin.request.get(`${A}/api/export?project=00000000-0000-4000-8000-000000000001&report=sec_log&from=2026-01-01&to=2027-12-31`); assert.equal(x.status(), 200); assert.ok((await x.body()).length > 3000);
});
await step('تعطيل الحارس من اللوحة يخرجه من التطبيق ويمنع دخوله', async () => {
  await admin.goto(`${A}/security/guards`); await admin.getByRole('cell', { name: 'حسن كاظم' }).click(); await btn(admin, 'تعطيل الحساب').click(); await admin.getByRole('dialog').getByLabel('السبب').fill('انتهاء التكليف'); await btn(admin, 'تعطيل الحساب').click(); await admin.getByText('عُطل الحساب').waitFor();
  await guard.goto(`${G}/`); await guard.getByText('Al Ghadeer Security').waitFor(); await shot(guard, 's-disabled');
});
console.log(errs.length ? `أخطاء المتصفح:\n${[...new Set(errs)].join('\n')}` : 'لا أخطاء في المتصفح'); await b.close(); servers.forEach((s) => s.close()); process.exit(errs.length ? 1 : 0);
