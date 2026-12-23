'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorMessage } from '@alghadeer/shared';
import { Button, ErrorBox, Input, Logo } from '@/components/ui';
import { supabase } from '@/lib/supabase';
export default function Login() {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), router = useRouter(), qc = useQueryClient();
  async function go(fd: FormData) {
    setBusy(true); setErr('');
    const { error } = await supabase.auth.signInWithPassword({ email: String(fd.get('email')).trim(), password: String(fd.get('password')) });
    if (error) { setErr(errorMessage(error)); setBusy(false); return; }
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel(); qc.clear();
    router.replace(data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2' ? '/mfa' : '/');
  }
  return <main className="grid min-h-screen place-items-center p-5"><form onSubmit={(e) => { e.preventDefault(); void go(new FormData(e.currentTarget)); }} className="grid w-full max-w-sm gap-4 rounded-2xl border border-line bg-white p-7"><Logo /><h1 className="mt-2 text-xl font-bold">دخول الموظفين</h1>{err && <ErrorBox message={err} />}
    <label className="grid gap-1.5 font-medium">البريد الإلكتروني<Input name="email" type="email" required autoComplete="username" dir="ltr" /></label>
    <label className="grid gap-1.5 font-medium">كلمة المرور<Input name="password" type="password" required autoComplete="current-password" dir="ltr" /></label>
    <Button type="submit" disabled={busy}>{busy ? 'جارٍ الدخول…' : 'تسجيل الدخول'}</Button></form></main>;
}
