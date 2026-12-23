import { HttpError, handler, json, need, rpc, service, userAuth } from '../_shared/http.ts';
export const staffInvite = handler(['POST'], async (req, env) => {
  const auth = userAuth(req); const { project_id, email, full_name, role, reason } = await req.json();
  const access = await rpc<{ projects: { id: string; permissions: string[] }[] }>(env, 'my_access', {}, auth);
  if (!access.projects.some((p) => p.id === project_id && p.permissions.includes('staff.manage'))) throw new HttpError('FORBIDDEN', 403);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? '') || String(full_name ?? '').trim().length < 3) throw new HttpError('INVALID_VALUE');
  const r = await fetch(`${need(env, 'SUPABASE_URL')}/auth/v1/invite`, { method: 'POST', headers: { apikey: need(env, 'SUPABASE_SERVICE_ROLE_KEY'), authorization: service(env), 'content-type': 'application/json' }, body: JSON.stringify({ email, data: { full_name } }) });
  const u = await r.json(); if (!r.ok) throw new HttpError(r.status === 422 ? 'ALREADY_EXISTS' : 'UNKNOWN', r.status);
  await rpc(env, 'set_staff_role', { p_project: project_id, p_user: u.id, p_role: role, p_grant: true, p_reason: reason ?? 'دعوة موظف جديد' }, auth);
  return json({ user_id: u.id });
});
