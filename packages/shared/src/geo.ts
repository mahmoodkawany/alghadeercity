import type { Geometry, MapProperty } from './types.ts';
import { latinDigits } from './format.ts';
export type Bounds = [[number, number], [number, number]];
export function boundsOf(geoms: (Geometry | null | undefined)[]): Bounds | null {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const walk = (x: unknown): void => {
    if (!Array.isArray(x)) return;
    if (typeof x[0] === 'number') { a = Math.min(a, x[0]); b = Math.min(b, x[1] as number); c = Math.max(c, x[0]); d = Math.max(d, x[1] as number); } else x.forEach(walk);
  };
  geoms.forEach((g) => g && walk(g.coordinates));
  return a === Infinity ? null : [[a, b], [c, d]];
}
export interface Filters { status?: string; type?: string; block?: string; minPrice?: number; maxPrice?: number; minArea?: number; maxArea?: number; corner?: boolean; q?: string }
/** المرشح نفسه يغذي الخريطة والقائمة، فتبقيان متزامنتين */
export function filterProperties(list: MapProperty[], f: Filters): MapProperty[] {
  const q = latinDigits(f.q ?? '').trim().replace(/^(قطعة|القطعة)\s*/, '');
  return list.filter((p) =>
    (!f.status || p.status === f.status) && (!f.type || p.type_key === f.type) && (!f.block || p.block_id === f.block) && (!f.corner || p.is_corner) &&
    (f.minPrice == null || p.total_price >= f.minPrice) && (f.maxPrice == null || p.total_price <= f.maxPrice) && (f.minArea == null || p.area_sqm >= f.minArea) && (f.maxArea == null || p.area_sqm <= f.maxArea) &&
    (!q || p.number.startsWith(q) || (p.street_name ?? '') === q || (/^زقاق/.test(q) && (p.street_name ?? '').startsWith(q))));
}
/** نتيجة البحث المباشر: كل القطع التي تحمل الرقم نفسه بالضبط (قد يتكرر بين القطاعات) */
export const exactMatches = (list: MapProperty[], q: string) => list.filter((p) => p.number === latinDigits(q).trim());
export interface ImportFeature { type: 'Feature'; properties: Record<string, string | number | boolean | null>; geometry: Geometry | null }
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]]; let cur = '', quoted = false;
  const t = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (quoted) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else quoted = false; } else cur += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { rows.at(-1)!.push(cur); cur = ''; }
    else if (ch === '\n') { rows.at(-1)!.push(cur.replace(/\r$/, '')); cur = ''; rows.push([]); }
    else cur += ch;
  }
  rows.at(-1)!.push(cur.replace(/\r$/, ''));
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return (body ?? []).map((r) => Object.fromEntries((head ?? []).map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}
/** يدمج جدول CSV مع مضلعات GeoJSON على (block, number) */
export function mergeImport(geojson: { features?: ImportFeature[]; crs?: { properties?: { name?: string } } } | null, csv: Record<string, string>[] | null): ImportFeature[] {
  const crs = geojson?.crs?.properties?.name;
  if (crs && !/CRS84|EPSG:+4326/i.test(crs)) throw new Error('GEOMETRY_WRONG_CRS');
  const key = (p: Record<string, unknown>) => `${p.block ?? ''}|${p.number ?? ''}`;
  const str = (p: Record<string, unknown>) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, typeof v === 'boolean' ? v : latinDigits(String(v))]));
  const feats = (geojson?.features ?? []).map((f) => ({ type: 'Feature' as const, properties: str(f.properties ?? {}), geometry: f.geometry }));
  if (!csv) return feats;
  const byKey = new Map(feats.map((f) => [key(f.properties), f]));
  const out = csv.map((row) => { const p = str(row); const g = byKey.get(key(p)); byKey.delete(key(p)); return { type: 'Feature' as const, properties: { ...(g?.properties ?? {}), ...p }, geometry: g?.geometry ?? null }; });
  return [...out, ...byKey.values()];
}
