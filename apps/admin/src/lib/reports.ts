import { contractStatus, dateAr, dateTimeAr, installmentStatus, label, methodLabel, paymentStatus, type Contract, type Installment, type Payment } from '@alghadeer/shared';
import { serverClient } from './server';
type Cell = string | number;
export interface ReportData { title: string; columns: { label: string; width: number; numeric?: boolean }[]; rows: Cell[][]; totals: Cell[]; currency: string; project: string; range: string; isDemo: boolean }
const cols = (...c: [string, number, 1?][]) => c.map(([l, width, n]) => ({ label: l, width, numeric: !!n }));
/** المصدر نفسه لملف Excel ولصفحة الطباعة، فيتطابق المجموع حتماً. الاستعلام بجلسة المستخدم، وRLS تطبق. */
export async function loadReport(q: URLSearchParams): Promise<ReportData> {
  const sb = await serverClient(), project = q.get('project') ?? '', report = q.get('report') ?? '', from = q.get('from') ?? '', to = q.get('to') ?? '', method = q.get('method'), day = /^\d{4}-\d{2}-\d{2}$/;
  if (!/^[0-9a-f-]{36}$/.test(project) || !['payments', 'contracts', 'overdue', 'upcoming', 'refunds'].includes(report) || (report !== 'overdue' && !(day.test(from) && day.test(to)))) throw new Error('INVALID_VALUE');
  const log = await sb.rpc('log_export', { p_project: project, p_report: report, p_filters: { from, to, method } }); if (log.error) throw log.error;
  const pj = await sb.from('projects').select('*').eq('id', project).single(); if (pj.error) throw pj.error;
  const a = `${from}T00:00:00+03:00`, b = `${to}T23:59:59.999+03:00`;
  async function all<T>(build: (i: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> { const out: T[] = []; for (let i = 0; ; i += 1000) { const { data, error } = await build(i); if (error) throw error; out.push(...(data as T[])); if ((data as T[]).length < 1000) return out; } }
  const make = (title: string, columns: ReportData['columns'], rows: Cell[][]): ReportData => ({ title, columns, rows, totals: columns.map((c, i) => (i === 0 ? 'المجموع' : c.numeric ? rows.reduce((s, r) => s + Number(r[i]), 0) : '')), currency: pj.data.currency, project: pj.data.name, isDemo: pj.data.is_demo, range: report === 'overdue' ? `حتى ${dateAr(new Date())}` : `من ${dateAr(from)} إلى ${dateAr(to)}` });
  if (report === 'payments') {
    const d = await all<Payment>((i) => { let x = sb.from('v_payments').select('*').eq('project_id', project).in('status', ['confirmed', 'refunded']).gte('confirmed_at', a).lte('confirmed_at', b); if (method) x = x.eq('method', method); return x.order('confirmed_at').order('id').range(i, i + 999); });
    return make('تقرير الدفعات والتحصيل', cols(['العملية', 16], ['الوصل', 17], ['التأكيد', 24], ['العميل', 20], ['القطعة', 9], ['العقد', 16], ['الطريقة', 16], ['المرجع', 16], ['الحالة', 11], ['المبلغ', 15, 1], ['المسترد', 13, 1], ['الصافي', 15, 1]), d.map((p) => [p.code, p.receipt_number ?? '', dateTimeAr(p.confirmed_at), p.customer_name ?? '', p.property_number, p.contract_code ?? '', methodLabel[p.method] ?? p.method, p.external_ref ?? p.provider_ref ?? '', label(paymentStatus, p.status)[0], p.amount, p.refunded, p.net_amount]));
  }
  if (report === 'contracts') {
    const d = await all<Contract>((i) => sb.from('v_contracts').select('*').eq('project_id', project).in('status', ['active', 'completed']).gte('activated_at', a).lte('activated_at', b).order('activated_at').order('id').range(i, i + 999));
    return make('تقرير المبيعات والعقود', cols(['العقد', 16], ['النفاذ', 18], ['العميل', 20], ['القطعة', 9], ['القطاع', 8], ['الحالة', 14], ['القيمة', 16, 1], ['الإعفاء', 13, 1], ['المدفوع', 15, 1], ['المتبقي', 15, 1], ['المتأخر', 15, 1]), d.map((c) => [c.code, dateAr(c.activated_at), c.customer_name ?? '', c.property_number, c.block_name, label(contractStatus, c.status)[0], c.total_amount, c.waived, c.paid, c.balance, c.overdue]));
  }
  if (report === 'refunds') {
    const d = await all<{ code: string; payment_id: string; amount: number; reason: string; confirmed_at: string }>((i) => sb.from('refunds').select('*').eq('status', 'confirmed').gte('confirmed_at', a).lte('confirmed_at', b).order('confirmed_at').order('id').range(i, i + 999));
    const by = new Map((d.length ? await all<Payment>((i) => sb.from('v_payments').select('*').eq('project_id', project).gt('refunded', 0).order('id').range(i, i + 999)) : []).map((p) => [p.id, p]));
    return make('تقرير الاستردادات', cols(['الاسترداد', 17], ['التاريخ', 24], ['الدفعة', 16], ['العميل', 20], ['العقد', 16], ['السبب', 30], ['المبلغ', 15, 1]), d.filter((r) => by.has(r.payment_id)).map((r) => { const p = by.get(r.payment_id)!; return [r.code, dateTimeAr(r.confirmed_at), p.code, p.customer_name ?? '', p.contract_code ?? '', r.reason, r.amount]; }));
  }
  const over = report === 'overdue', d = await all<Installment>((i) => { let x = sb.from('v_installments').select('*').eq('project_id', project).gt('balance', 0); x = over ? x.eq('status', 'overdue') : x.in('status', ['upcoming', 'due', 'partial']).gte('due_date', from).lte('due_date', to); return x.order('due_date').order('id').range(i, i + 999); });
  const by = new Map((await all<Contract>((i) => sb.from('v_contracts').select('*').eq('project_id', project).eq('status', 'active').order('id').range(i, i + 999))).map((c) => [c.id, c]));
  return make(over ? 'تقرير الأقساط المتأخرة' : 'تقرير الأقساط المقبلة', cols(['العقد', 16], ['العميل', 20], ['القطعة', 9], ['القسط', 8], ['الاستحقاق', 18], ['الحالة', 14], ['المبلغ', 15, 1], ['المدفوع', 15, 1], ['الرصيد', 15, 1]), d.filter((x) => by.has(x.contract_id)).map((x) => { const c = by.get(x.contract_id)!; return [x.contract_code, c.customer_name ?? '', c.property_number, x.seq, dateAr(x.due_date), label(installmentStatus, x.status)[0], x.amount, x.paid, x.balance]; }));
}
