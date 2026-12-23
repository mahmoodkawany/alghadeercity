import ExcelJS from 'exceljs';
import { errorCode, errorMessage } from '@alghadeer/shared';
import { loadReport } from '@/lib/reports';
// نص يبدأ بـ = أو + أو - أو @ قد يُنفذ كصيغة في Excel، فيُحفظ نصاً صريحاً
const safe = (v: string | number) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  try {
    const r = await loadReport(q), wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('التقرير', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 4 }] });
    ws.columns = r.columns.map((c) => ({ width: c.width }));
    ws.addRow([`${r.project} — ${r.title}`]).font = { bold: true, size: 15, color: { argb: 'FF102D49' } };
    ws.addRow([`${r.range}. العملة ${r.currency}.${r.isDemo ? ' بيانات تجريبية.' : ''}`]); ws.addRow([]);
    ws.addRow(r.columns.map((c) => c.label)).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102D49' } }; });
    r.rows.forEach((x) => ws.addRow(x.map(safe)));
    const t = ws.addRow(r.totals.map((v, i) => { const l = ws.getColumn(i + 1).letter; return r.columns[i]!.numeric && r.rows.length ? { formula: `SUM(${l}5:${l}${4 + r.rows.length})`, result: Number(v) } : v; })); t.font = { bold: true }; t.eachCell((c) => { c.border = { top: { style: 'medium' } }; });
    r.columns.forEach((c, i) => { if (c.numeric) ws.getColumn(i + 1).numFmt = '#,##0'; });
    return new Response((await wb.xlsx.writeBuffer()) as unknown as BodyInit, { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="alghadeer-${q.get('report')}-${q.get('to') || 'now'}.xlsx"`, 'cache-control': 'no-store' } });
  } catch (e) { return new Response(errorMessage(e), { status: errorCode(e) === 'FORBIDDEN' ? 403 : 400, headers: { 'content-type': 'text/plain; charset=utf-8' } }); }
}
