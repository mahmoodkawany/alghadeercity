'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { errorMessage, latinDigits } from '@alghadeer/shared';
import { useToast } from '@/components/app';
import { Button, Card, Input, PageHead } from '@/components/ui';
import { supabase } from '@/lib/supabase';
export default function Mfa() {
  const toast = useToast(), qc = useQueryClient(), router = useRouter(), [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null), [code, setCode] = useState('');
  const q = useQuery({ queryKey: ['mfa'], queryFn: async () => { const [f, a] = await Promise.all([supabase.auth.mfa.listFactors(), supabase.auth.mfa.getAuthenticatorAssuranceLevel()]); if (f.error) throw f.error; return { factor: f.data.totp[0], level: a.data?.currentLevel }; } });
  const start = async () => { const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `alghadeer-${Date.now()}` }); if (error) return toast(errorMessage(error), true); setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret }); };
  const verify = async () => { const factorId = enroll?.id ?? q.data?.factor?.id; if (!factorId) return; const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: latinDigits(code) }); if (error) return toast('الرمز غير صحيح.', true); toast('تم التحقق.'); setEnroll(null); await qc.invalidateQueries(); router.push('/'); };
  const need = enroll || (q.data?.factor && q.data.level !== 'aal2');
  return <div className="max-w-lg"><PageHead title="أمان الحساب" sub="التحقق الثنائي عبر تطبيق مصادقة على هاتفك." /><Card>{enroll && <div className="mb-4 text-center">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={enroll.qr} alt="رمز QR لإضافة الحساب" className="mx-auto size-48" /><p className="mt-2">أو أدخل المفتاح: <code dir="ltr">{enroll.secret}</code></p></div>}
    {need ? <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void verify(); }}><label className="grid gap-1.5 font-medium">الرمز المكون من 6 أرقام<Input inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} /></label><Button type="submit">تحقق</Button></form> : q.data?.factor ? <p className="font-semibold text-ok">التحقق الثنائي مفعّل على هذا الحساب.</p> : <Button onClick={start}>تفعيل التحقق الثنائي</Button>}</Card></div>;
}
