import { HttpError, handler, json, need, rpc, service, userAuth } from '../_shared/http.ts';
import type { Env } from '../_shared/providers.ts';

// حسابات الحراس تُنشأ بمفتاح الخادم هنا فقط. كلمة المرور تُمرر إلى Supabase Auth ولا تُخزن ولا تُسجل.
const phoneOf = (p: unknown) => { const d = String(p ?? '').replace(/\D/g, '').replace(/^00/, '').replace(/^0/, '964'); if (!/^9647\d{9}$/.test(d)) throw new HttpError('INVALID_PHONE'); return `+${d}`; };
const passwordOf = (p: unknown) => { const s = String(p ?? ''); if (s.length < 8 || s.length > 72 || !/\d/.test(s) || !/\D/.test(s)) throw new HttpError('WEAK_PASSWORD'); return s; };
async function admin(env: Env, method: string, path: string, body?: unknown) {
  const r = await fetch(`${need(env, 'SUPABASE_URL')}/auth/v1/admin/users${path}`, { method, headers: { apikey: need(env, 'SUPABASE_SERVICE_ROLE_KEY'), authorization: service(env), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(), j = t ? JSON.parse(t) : {};
  if (!r.ok) throw new HttpError(r.status === 422 ? (/password/i.test(`${j.msg} ${j.error_code}`) ? 'WEAK_PASSWORD' : 'PHONE_EXISTS') : 'UNKNOWN', r.status);
  return j as { id: string };
}

export const guardAdmin = handler(['POST'], async (req, env) => {
  const auth = userAuth(req), b = await req.json();
  if (b.action === 'create') {
    const access = await rpc<{ projects: { id: string; permissions: string[] }[] }>(env, 'my_access', {}, auth);
    if (!access.projects.some((p) => p.id === b.project_id && p.permissions.includes('security.guards'))) throw new HttpError('FORBIDDEN', 403);
    const phone = phoneOf(b.phone), password = passwordOf(b.password), name = String(b.name ?? '').trim();
    if (name.length < 3) throw new HttpError('NAME_REQUIRED');
    const u = await admin(env, 'POST', '', { phone, password, phone_confirm: true, user_metadata: { full_name: name } });
    try {
      await rpc(env, 'register_guard', { p_project: b.project_id, p_user: u.id, p_name: name, p_employee_no: b.employee_no, p_gate: b.gate_id, p_shift_type: b.shift_type, p_start: b.start, p_end: b.end, p_active: b.active !== false, p_notes: b.notes ?? '', p_photo: b.photo ?? null }, auth);
    } catch (e) {
      await rpc(env, 'discard_new_guard_user', { p_project: b.project_id, p_user: u.id }, auth); await admin(env, 'DELETE', `/${u.id}`); throw e;
    }
    return json({ guard_id: u.id });
  }
  if (b.action === 'reset_password' || b.action === 'change_phone') {
    const id = await rpc<string>(env, 'check_guard_credentials_change', { p_guard: b.guard_id }, auth);
    await admin(env, 'PUT', `/${id}`, b.action === 'reset_password' ? { password: passwordOf(b.password) } : { phone: phoneOf(b.phone), phone_confirm: true });
    await rpc(env, 'guard_credentials_changed', { p_guard: id }, auth);
    return json({ ok: true });
  }
  throw new HttpError('INVALID_VALUE');
});
