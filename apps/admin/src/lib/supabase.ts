import { createBrowserClient } from '@supabase/ssr';
export const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data as T;
}
export async function callFunction<T>(name: string, body: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, authorization: `Bearer ${session?.access_token}` }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw j; return j as T;
}
/** يفتح ملفاً خاصاً عبر رابط موقّع مؤقت. النافذة تُفتح قبل الطلب كي لا يحجبها المتصفح. */
export async function openFile(kind: 'verification' | 'proof' | 'document' | 'service' | 'guard', id: string, action: 'view' | 'download' = 'view') {
  const w = window.open('', '_blank'); if (w) w.opener = null;
  try { const { url } = await callFunction<{ url: string }>('file-access', { kind, id, action }); if (w) w.location.href = url; else window.location.href = url; } catch (e) { w?.close(); throw e; }
}
