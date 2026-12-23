// يفتح كل صفحات اللوحة ويلتقط صوراً ويجمع أخطاء المتصفح. الاستعمال: node tests/e2e/shots.ts
import { chromium } from 'playwright-core';
const exe = process.env.CHROME ?? '/usr/bin/google-chrome', b = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 950 } }), errs: string[] = [];
p.on('console', (m) => { if (m.type() === 'error' && !/realtime|WebSocket/.test(m.text())) errs.push(`${p.url()}: ${m.text().slice(0, 250)}`); }); p.on('pageerror', (e) => errs.push(`${p.url()}: ${e.message.slice(0, 250)}`));
await p.goto('http://localhost:3000/'); await p.fill('[name=email]', 'gm@demo.alghadeer.test'); await p.fill('[name=password]', 'Demo-12345!'); await p.click('button[type=submit]'); await p.waitForURL('http://localhost:3000/');
for (const x of process.argv[2]?.split(',') ?? ['', 'properties', 'reservations', 'customers', 'contracts', 'finance', 'documents', 'analytics', 'content', 'communications', 'tickets', 'staff', 'audit', 'settings']) { await p.goto(`http://localhost:3000/${x}`); await p.waitForTimeout(2200); await p.screenshot({ path: `.local/shots/${x || 'home'}.png` }); }
console.log(errs.length ? [...new Set(errs)].join('\n') : 'لا أخطاء في المتصفح'); await b.close();
