// يستضيف عامل MapLibre محلياً (CSP تمنع أي مصدر خارجي)
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const d = dirname(createRequire(import.meta.url).resolve('maplibre-gl/package.json')), root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const app of ['admin', 'mobile']) { const out = join(root, app, 'public/maplibre'); mkdirSync(out, { recursive: true }); for (const f of ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']) { rmSync(join(out, f), { force: true }); copyFileSync(join(d, 'dist', f), join(out, f)); } }
