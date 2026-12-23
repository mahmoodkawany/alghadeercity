import { HttpError, handler, json, need, rpc, service, userAuth } from '../_shared/http.ts';
export const fileAccess = handler(['POST'], async (req, env) => {
  const { kind, id, action = 'view' } = await req.json();
  const a = await rpc<{ allowed: boolean; bucket?: string; path?: string }>(env, 'authorize_file_access', { p_kind: kind, p_id: id, p_action: action }, userAuth(req));
  if (!a.allowed) throw new HttpError('FORBIDDEN', 403);
  const r = await fetch(`${need(env, 'SUPABASE_URL')}/storage/v1/object/sign/${a.bucket}/${a.path!.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { apikey: need(env, 'SUPABASE_ANON_KEY'), authorization: service(env), 'content-type': 'application/json' }, body: JSON.stringify({ expiresIn: 60 }) });
  if (!r.ok) throw new HttpError('NOT_FOUND', 404);
  const { signedURL } = await r.json();
  const pub = env('PUBLIC_SUPABASE_URL') ?? need(env, 'SUPABASE_URL');
  return json({ url: `${pub}/storage/v1${signedURL}${action === 'download' ? '&download=' : ''}`, expires_in: 60 });
});
