const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const num = (v: number | null | undefined) => (v == null ? '—' : nf.format(v));
export const currencyName = (c = 'IQD') => (c === 'IQD' ? 'د.ع' : c);
export const money = (v: number | null | undefined, c = 'IQD') => (v == null ? '—' : `${nf.format(v)} ${currencyName(c)}`);
const TZ = 'Asia/Baghdad';
const months = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
/** YYYY-MM-DD في بغداد. تاريخ بلا وقت يبقى كما هو كي لا ينزاح يوماً. */
export function isoDate(v: string | Date = new Date()): string {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(v));
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
export function dateAr(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const [y, m, d] = isoDate(v).split('-');
  return `${Number(d)} ${months[Number(m) - 1]} ${y}`;
}
export const monthAr = (v: string) => months[Number(v.slice(5, 7)) - 1]!;
export function timeAr(v: string | Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(v));
}
export const dateTimeAr = (v: string | null | undefined) => (v ? `${dateAr(v)} · ${timeAr(v)}` : '—');
/** يقبل الأرقام العربية والفواصل، ويرفض الكسور: الدينار عدد صحيح */
export function parseAmount(s: string): number | null {
  const t = latinDigits(s).replace(/[,٬\s]/g, '');
  if (!/^\d{1,15}$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}
export const latinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
/** يحوّل أي صيغة لهاتف عراقي إلى E.164، أو null */
export function iraqiPhone(s: string): string | null {
  const t = latinDigits(s).replace(/[\s\-()]/g, '').replace(/^(\+|00)/, '').replace(/^964/, '').replace(/^0/, '');
  return /^7\d{9}$/.test(t) ? `+964${t}` : null;
}
export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
}
export function uuid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const b = c!.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 15) | 64; b[8] = (b[8]! & 63) | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
