import test from 'node:test';
import assert from 'node:assert/strict';
import { iraqiPhone, parseAmount, isoDate, parseCsv, mergeImport, errorMessage, countdown, filterProperties, serviceTimeline } from '../src/index.ts';
test('الهاتف العراقي بكل صيغه', () => {
  for (const s of ['07701234567', '7701234567', '+964 770 123 4567', '009647701234567', '٠٧٧٠١٢٣٤٥٦٧']) assert.equal(iraqiPhone(s), '+9647701234567');
  for (const s of ['0770123', '+15551234567', '']) assert.equal(iraqiPhone(s), null);
});
test('المبلغ عدد صحيح فقط', () => { assert.equal(parseAmount('٢٬٠٠٠٬٠٠٠'), 2_000_000); assert.equal(parseAmount('2,000,000'), 2_000_000); for (const s of ['1.5', '-5', '0', 'abc']) assert.equal(parseAmount(s), null); });
test('التاريخ بتوقيت بغداد', () => { assert.equal(isoDate('2026-06-30T22:30:00Z'), '2026-07-01'); assert.equal(isoDate('2026-07-01'), '2026-07-01'); });
test('CSV ودمجه مع GeoJSON', () => {
  const csv = parseCsv('block,number,area_sqm,price_per_sqm,nearby\r\nA,900,"200","500000","مدرسة، ""حديقة"""\r\nA,901,150,1\r\n');
  assert.equal(csv.length, 2); assert.equal(csv[0]!.nearby, 'مدرسة، "حديقة"');
  const f = mergeImport({ features: [{ type: 'Feature', properties: { block: 'A', number: 900 }, geometry: { type: 'Polygon', coordinates: [] } }] }, csv);
  assert.equal(f.length, 2); assert.ok(f[0]!.geometry); assert.equal(f[1]!.geometry, null);
  assert.throws(() => mergeImport({ crs: { properties: { name: 'EPSG:32638' } }, features: [] }, null), /WRONG_CRS/);
});
test('رسائل الخطأ', () => { assert.match(errorMessage({ message: 'PROPERTY_NOT_AVAILABLE' }), /سبقك/); assert.match(errorMessage(new TypeError('Failed to fetch')), /اتصال/); assert.doesNotMatch(errorMessage({ message: 'relation x' }), /relation/); });
test('العداد', () => { assert.equal(countdown(29 * 60_000 + 42_000), '29:42'); assert.equal(countdown(-5), '00:00'); });
test('المرشح', () => { const p = { number: '104', status: 'available', street_name: 'زقاق 5', total_price: 100e6, area_sqm: 200 } as never; assert.equal(filterProperties([p], { q: '١٠٤' }).length, 1); assert.equal(filterProperties([p], { q: 'زقاق 5' }).length, 1); assert.equal(filterProperties([p], { maxPrice: 50e6 }).length, 0); });
test('الخط الزمني: ما حدث ثم المتبقي، والمغلق بلا مراحل قادمة', () => {
  const at = '2026-01-01T00:00:00Z', e = (stage: string) => ({ stage, note: null, created_at: at });
  const a = serviceTimeline('maintenance', 'coverage_decided', ['received', 'under_review', 'coverage_decided', 'quote_sent'].map(e)); assert.deepEqual(a.map((x) => x.state), ['done', 'done', 'done', 'current', 'next', 'next', 'next', 'next', 'next']); assert.equal(a[4]!.key, 'team_assigned');
  assert.ok(serviceTimeline('maintenance', 'cancelled', ['received', 'cancelled'].map(e)).every((x) => x.state === 'done')); assert.deepEqual(serviceTimeline('complaint', 'received', [e('received')]).map((x) => x.key).slice(1), ['under_review', 'completed', 'awaiting_confirmation', 'closed']);
});
