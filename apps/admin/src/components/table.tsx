'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { errorMessage } from '@alghadeer/shared';
import { supabase } from '@/lib/supabase';
import { useApp } from './app';
import { Button, Empty, ErrorBox, Input, Select, Skeleton } from './ui';
export interface Col<T> { key: string; label: string; cell?: (r: T) => ReactNode; sort?: boolean }
export interface TableFilter { key: string; label: string; options: [string, string][] }
/** جدول بحث وفرز وتصفح على الخادم: يعمل بالكفاءة نفسها مع عشرات آلاف الصفوف */
export function ServerTable<T extends object>({ view, columns, search, searchLabel, filters = [], where = {}, order, onRow, rowKey = 'id', empty = 'لا توجد نتائج.', size = 15, scoped = true, dateKey }: { dateKey?: string; view: string; columns: Col<T>[]; search?: string[]; searchLabel?: string; filters?: TableFilter[]; where?: Record<string, string | string[]>; order: string; onRow?: (r: T) => void; rowKey?: string; empty?: string; size?: number; scoped?: boolean }) {
  const { project } = useApp(), [term, setTerm] = useState(''), [q, setQ] = useState(''), [page, setPage] = useState(0), [f, setF] = useState<Record<string, string>>({}), [range, setRange] = useState<[string, string]>(['', '']), [sort, setSort] = useState<{ key: string; asc: boolean }>({ key: order.replace(/^-/, ''), asc: !order.startsWith('-') });
  useEffect(() => { const t = setTimeout(() => { setQ(term.trim().replace(/[,()"*%\\]/g, ' ')); setPage(0); }, 300); return () => clearTimeout(t); }, [term]);
  const wk = JSON.stringify(where);
  const r = useQuery({ queryKey: ['table', view, project.id, q, page, f, range, sort, wk], placeholderData: keepPreviousData, queryFn: async () => {
    let b = supabase.from(view).select('*', { count: 'exact' }); if (scoped) b = b.eq('project_id', project.id);
    for (const [k, v] of Object.entries(JSON.parse(wk) as Record<string, string | string[]>)) b = Array.isArray(v) ? b.in(k, v) : v.startsWith('>') ? b.gt(k, v.slice(1)) : b.eq(k, v);
    for (const [k, v] of Object.entries(f)) if (v) b = b.eq(k, v);
    if (dateKey && range[0]) b = b.gte(dateKey, `${range[0]}T00:00:00+03:00`); if (dateKey && range[1]) b = b.lte(dateKey, `${range[1]}T23:59:59.999+03:00`);
    if (q && search) b = b.or(search.map((s) => `${s}.ilike.*${q}*`).join(','));
    const { data, error, count } = await b.order(sort.key, { ascending: sort.asc }).range(page * size, page * size + size - 1); if (error) throw error; return { rows: data as T[], count: count ?? 0 }; } });
  const defs = useMemo<ColumnDef<T>[]>(() => columns.map((c) => ({ id: c.key, header: c.label, accessorFn: (x) => (x as Record<string, unknown>)[c.key], cell: (i) => (c.cell ? c.cell(i.row.original) : ((i.getValue() as ReactNode) ?? '—')) })), [columns]);
  // eslint-disable-next-line react-hooks/incompatible-library
  const t = useReactTable({ data: r.data?.rows ?? [], columns: defs, getCoreRowModel: getCoreRowModel(), manualPagination: true, manualSorting: true, getRowId: (x) => String((x as Record<string, unknown>)[rowKey]) });
  const pages = Math.max(1, Math.ceil((r.data?.count ?? 0) / size));
  return <div>
    {(search || filters.length > 0 || dateKey) && <div className="mb-4 flex flex-wrap gap-2">{search && <Input type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder={searchLabel} aria-label={searchLabel} className="max-w-72" />}{filters.map((x) => <Select key={x.key} aria-label={x.label} value={f[x.key] ?? ''} onChange={(e) => { setF({ ...f, [x.key]: e.target.value }); setPage(0); }} className="!w-auto"><option value="">{x.label}: الكل</option>{x.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>)}{dateKey && (['من تاريخ', 'إلى تاريخ'] as const).map((l, i) => <label key={l} className="flex items-center gap-2 text-muted">{l}<Input type="date" value={range[i]} onChange={(e) => { setRange(i ? [range[0], e.target.value] : [e.target.value, range[1]]); setPage(0); }} className="!w-auto" /></label>)}</div>}
    {r.error ? <ErrorBox message={errorMessage(r.error)} retry={() => r.refetch()} /> : r.isLoading ? <Skeleton h={260} /> : r.data!.rows.length === 0 ? <Empty>{empty}</Empty> : <div className="overflow-x-auto"><table className="w-full text-start">
      <thead><tr className="bg-soft">{t.getHeaderGroups()[0]!.headers.map((h) => { const c = columns.find((x) => x.key === h.id)!, on = sort.key === h.id; return <th key={h.id} scope="col" aria-sort={on ? (sort.asc ? 'ascending' : 'descending') : undefined} className="whitespace-nowrap px-3 py-2.5 text-start font-medium text-muted first:rounded-s-lg last:rounded-e-lg">{c.sort ? <button type="button" onClick={() => { setSort({ key: h.id, asc: on ? !sort.asc : true }); setPage(0); }} className="font-medium hover:text-navy">{c.label}{on ? (sort.asc ? ' ▲' : ' ▼') : ''}</button> : c.label}</th>; })}</tr></thead>
      <tbody className="divide-y divide-line">{t.getRowModel().rows.map((row) => <tr key={row.id} className={onRow ? 'hover:bg-bg' : ''}>{row.getVisibleCells().map((c, i) => <td key={c.id} className="n px-3 py-3">{i === 0 && onRow ? <button type="button" onClick={() => onRow(row.original)} className="font-semibold underline decoration-line underline-offset-4 hover:decoration-navy">{flexRender(c.column.columnDef.cell, c.getContext())}</button> : flexRender(c.column.columnDef.cell, c.getContext())}</td>)}</tr>)}</tbody></table></div>}
    {r.data && r.data.count > size && <div className="mt-4 flex items-center justify-between text-muted"><span className="n">{r.data.count} نتيجة، صفحة {page + 1} من {pages}</span><div className="flex gap-2"><Button small variant="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>السابق</Button><Button small variant="ghost" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>التالي</Button></div></div>}
  </div>;
}
