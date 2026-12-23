'use client';
import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Resolver } from 'react-hook-form';
import { z } from 'zod';
import { label, latinDigits, type Tone } from '@alghadeer/shared';
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const variants = { primary: 'bg-navy text-white hover:bg-navy-soft', gold: 'bg-gold text-navy hover:brightness-105', ghost: 'bg-white border border-line hover:bg-soft', danger: 'bg-white border border-bad/40 text-bad hover:bg-bad-bg' };
export function Button({ variant = 'primary', className, small, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants; small?: boolean }) { return <button type="button" {...p} className={cx('inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors', small ? 'px-3 py-1.5 text-sm' : 'px-4 py-2.5', variants[variant], className)} />; }
const field = 'w-full rounded-lg border border-line bg-white px-3 py-2.5 placeholder:text-muted';
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(field, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(field, p.className)} />;
export const Card = ({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) => <section className={cx('rounded-xl border border-line bg-white p-5', className)}>{(title || action) && <header className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">{title}</h2>{action}</header>}{children}</section>;
const tones: Record<Tone, string> = { success: 'bg-ok-bg text-ok', warning: 'bg-warn-bg text-warn', danger: 'bg-bad-bg text-bad', neutral: 'bg-soft text-muted', info: 'bg-info-bg text-info' };
export function Badge({ map, value }: { map: Record<string, [string, Tone]>; value: string | null | undefined }) { const [t, tone] = label(map, value); return <span className={cx('inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold', tones[tone])}>{t}</span>; }
export const PageHead = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-bold">{title}</h1>{sub && <p className="mt-1 text-muted">{sub}</p>}</div><div className="flex flex-wrap gap-2">{children}</div></div>;
export const Rows = ({ items }: { items: [ReactNode, ReactNode][] }) => <dl className="divide-y divide-line">{items.map(([k, v], i) => <div key={i} className="flex justify-between gap-4 py-2.5"><dt className="text-muted">{k}</dt><dd className="n text-end font-semibold">{v}</dd></div>)}</dl>;
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-10 text-center text-muted">{children}</p>;
export const Skeleton = ({ h = 160 }: { h?: number }) => <div className="animate-pulse rounded-xl bg-soft" style={{ height: h }} aria-label="جارٍ التحميل" role="status" />;
export const ErrorBox = ({ message, retry }: { message: string; retry?: () => void }) => <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-bad-bg p-4 text-bad"><span>{message}</span>{retry && <Button small variant="ghost" onClick={retry}>إعادة المحاولة</Button>}</div>;
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const r = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = r.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={r} onClose={onClose} aria-label={title} className={cx('m-auto w-[calc(100%-2rem)] rounded-2xl p-0 text-navy', wide ? 'max-w-3xl' : 'max-w-lg')}>{open && <div className="p-6"><div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-bold">{title}</h2><button type="button" onClick={onClose} aria-label="إغلاق" className="grid size-9 place-items-center rounded-lg text-xl hover:bg-soft">×</button></div>{children}</div>}</dialog>;
}
export interface Field { name: string; label: string; type?: 'text' | 'number' | 'date' | 'datetime-local' | 'textarea' | 'select' | 'checkbox' | 'email' | 'file'; options?: [string, string][]; optional?: boolean; hint?: string; initial?: string | number | boolean; min?: number; rows?: number; accept?: string }
/** نموذج موحد: RHF + Zod، أخطاء عربية بجانب الحقل، وتعطيل الزر أثناء الإرسال */
export function Form({ fields, submit, onSubmit, danger, children }: { fields: Field[]; submit: string; onSubmit: (v: Record<string, any>) => Promise<unknown>; danger?: boolean; children?: ReactNode }) {
  const schema = z.object(Object.fromEntries(fields.map((f) => [f.name, f.type === 'checkbox' ? z.boolean() : f.type === 'file' ? z.any().refine((x) => f.optional || x?.length, 'اختر ملفاً') : f.type === 'number'
    ? z.any().transform((s, c) => { const t = latinDigits(String(s ?? '')).replace(/[,٬\s]/g, ''); if (!t && f.optional) return null; const n = Number(t); if (!t || !Number.isFinite(n) || n < (f.min ?? -Infinity)) { c.addIssue({ code: 'custom', message: 'اكتب رقماً صحيحاً' }); return z.NEVER; } return n; })
    : z.string().trim().refine((s) => f.optional || s.length > 0, 'هذا الحقل مطلوب')])));
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Record<string, any>>({ resolver: zodResolver(schema) as unknown as Resolver<Record<string, any>>, defaultValues: Object.fromEntries(fields.map((f) => [f.name, f.initial ?? (f.type === 'checkbox' ? false : f.type === 'file' ? undefined : '')])) });
  return <form className="grid gap-4" onSubmit={handleSubmit(async (v) => { await onSubmit(v); })} noValidate>
    {fields.map((f) => { const err = errors[f.name]?.message as string | undefined, id = `f-${f.name}`, a = { id, 'aria-invalid': !!err, 'aria-describedby': err ? `${id}-e` : undefined, ...register(f.name) };
      return <div key={f.name}>{f.type === 'checkbox' ? <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="size-5 accent-navy" {...a} />{f.label}</label> : <><label htmlFor={id} className="mb-1.5 block font-medium">{f.label}{f.optional && <span className="text-muted"> (اختياري)</span>}</label>
        {f.type === 'textarea' ? <textarea rows={f.rows ?? 3} className={field} {...a} /> : f.type === 'select' ? <select className={field} {...a}><option value="">اختر…</option>{f.options?.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select> : <input type={f.type === 'number' ? 'text' : f.type ?? 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined} accept={f.accept} dir={f.type === 'number' || f.type === 'email' ? 'ltr' : undefined} className={cx(field, (f.type === 'number' || f.type === 'email') && 'text-end')} {...a} />}</>}
        {f.hint && <p className="mt-1 text-sm text-muted">{f.hint}</p>}{err && <p id={`${id}-e`} className="mt-1 text-sm text-bad">{err}</p>}</div>; })}
    {children}<Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={isSubmitting}>{isSubmitting ? 'جارٍ التنفيذ…' : submit}</Button>
  </form>;
}
export const Logo = ({ light }: { light?: boolean }) => <div className="flex items-center gap-3"><svg viewBox="0 0 48 48" className="size-11 shrink-0" aria-hidden><rect width="48" height="48" rx="12" fill="#2A4A63" /><path d="M11 36h26M13 36V21l7-5v20M20 36V13l8 5v18M28 22l7 4v10" fill="none" stroke="#E0B469" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" /><path d="M23.500 8l2.600 3-2.600 3-2.600-3z" fill="#E0B469" /></svg><div><div className={cx('font-bold leading-tight', light ? 'text-white' : 'text-navy')}>مدينة الغدير</div><div className={cx('text-[11px]', light ? 'text-white/70' : 'text-muted')} dir="ltr">Al Ghadeer Digital City</div></div></div>;
