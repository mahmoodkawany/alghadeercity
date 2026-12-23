'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { docTypeLabel, methodLabel } from '@alghadeer/shared';
import { useAction, useApp } from '@/components/app';
import { Button, Card, Dialog, Form, PageHead, Skeleton, type Field } from '@/components/ui';
import { rpc, supabase } from '@/lib/supabase';
interface S { key: string; value: unknown; label_ar: string }
const groups: [string, string][] = [['reservation.', 'الحجز'], ['verification.', 'المستمسكات'], ['contract.', 'العقود'], ['finance.', 'الضوابط المالية'], ['payments.', 'قنوات الدفع'], ['reminders.', 'التذكيرات'], ['contact.', 'التواصل'], ['security.', 'الأمان'], ['legal.', 'القانوني']];
const show = (s: S) => (typeof s.value === 'boolean' ? (s.value ? 'مفعّل' : 'معطّل') : Array.isArray(s.value) ? s.value.map((x) => methodLabel[x] ?? docTypeLabel[x] ?? x).join('، ') || 'لا شيء' : String(s.value) || 'غير محدد');
export default function Settings() {
  const { project } = useApp(), run = useAction(), [ed, setEd] = useState<S | null>(null), q = useQuery({ queryKey: ['settings', project.id], queryFn: async () => ((await supabase.from('app_settings').select('*').eq('project_id', project.id).order('key')).data ?? []) as S[] });
  const choices: [string, string][] = ed && Array.isArray(ed.value) ? (ed.key.startsWith('payments') ? ['sandbox', 'zaincash', 'mastercard'].map((k) => [k, methodLabel[k]!]) : Object.entries(docTypeLabel)) : [];
  if (!q.data) return <Skeleton h={400} />;
  const fields = (s: S): Field[] => [...(Array.isArray(s.value) ? choices.map(([k, t]): Field => ({ name: `o_${k}`, label: t, type: 'checkbox', initial: (s.value as string[]).includes(k) })) : typeof s.value === 'boolean' ? [{ name: 'v', label: s.label_ar, type: 'checkbox' as const, initial: s.value }] : typeof s.value === 'number' ? [{ name: 'v', label: s.label_ar, type: 'number' as const, min: 0, initial: s.value }] : [{ name: 'v', label: s.label_ar, initial: String(s.value), optional: true }]), { name: 'reason', label: 'سبب التغيير' }];
  return <><PageHead title="إعدادات المشروع" sub={`${project.name}. العملة ${project.currency}، التوقيت Asia/Baghdad.`} /><div className="grid gap-5 lg:grid-cols-2">{groups.map(([p, t]) => { const l = q.data.filter((s) => s.key.startsWith(p)); return l.length > 0 && <Card key={p} title={t}><ul className="divide-y divide-line">{l.map((s) => <li key={s.key} className="flex items-center gap-3 py-2.5"><span className="grow">{s.label_ar}<b className="block">{show(s)}</b></span><Button small variant="ghost" onClick={() => setEd(s)}>تغيير</Button></li>)}</ul></Card>; })}</div>
    <Dialog open={!!ed} onClose={() => setEd(null)} title={ed?.label_ar ?? ''}>{ed && <Form fields={fields(ed)} submit="حفظ الإعداد" onSubmit={async (v) => { const val = Array.isArray(ed.value) ? choices.map(([k]) => k).filter((k) => v[`o_${k}`]) : v.v; if (await run(() => rpc('update_setting', { p_project: project.id, p_key: ed.key, p_value: val, p_reason: v.reason }), 'حُفظ الإعداد')) setEd(null); }} />}</Dialog></>;
}
