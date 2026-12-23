import { errorMessage, num } from '@alghadeer/shared';
import { PrintButton } from '@/components/print';
import { Logo } from '@/components/ui';
import { loadReport, type ReportData } from '@/lib/reports';
export default async function P({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  let r: ReportData; try { r = await loadReport(new URLSearchParams(await searchParams)); } catch (e) { return <main className="p-10">{errorMessage(e)}</main>; }
  const f = (v: string | number, k: number) => (r.columns[k]!.numeric && v !== '' ? num(Number(v)) : v);
  return <main className="mx-auto max-w-6xl bg-white p-8 text-sm print:p-0"><PrintButton /><header className="mb-5 flex items-center justify-between border-b-2 border-navy pb-4"><Logo /><div className="text-end"><h1 className="text-xl font-bold">{r.title}</h1><p>{r.range}. العملة {r.currency}.{r.isDemo && ' بيانات تجريبية.'}</p></div></header><table className="w-full"><thead><tr className="bg-navy text-white">{r.columns.map((c) => <th key={c.label} className="p-1.5 text-start">{c.label}</th>)}</tr></thead><tbody>{r.rows.map((x, i) => <tr key={i} className="break-inside-avoid border-b border-line">{x.map((v, k) => <td key={k} className="n p-1.5">{f(v, k)}</td>)}</tr>)}<tr className="border-t-2 border-navy font-bold">{r.totals.map((v, k) => <td key={k} className="n p-1.5">{f(v, k)}</td>)}</tr></tbody></table></main>;
}
