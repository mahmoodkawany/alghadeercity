import { HttpError, handler, json, need, rpc, service, userAuth } from '../_shared/http.ts';
export const securityGuard = handler(['POST'], async (req, env) => {
  const auth = userAuth(req);
  const b = await req.json();
  const access = await rpc<{projects:{id:string;permissions:string[]}[]}>(env,'my_access',{},auth);
  if (!access.projects.some(p=>p.id===b.project_id && p.permissions.includes('security.manage'))) throw new HttpError('FORBIDDEN',403);
  const data = await rpc<{guards:{user_id:string}[]}>(env,'security_admin_data',{p_project:b.project_id},auth);
  const existing = b.user_id && data.guards.some(g=>g.user_id===b.user_id);
  if (b.user_id && !existing) throw new HttpError('FORBIDDEN',403);
  const headers = {apikey:need(env,'SUPABASE_SERVICE_ROLE_KEY'),authorization:service(env),'content-type':'application/json'};
  const endpoint = need(env,'SUPABASE_URL')+'/auth/v1/admin/users';
  const password = b.password;
  if ((!existing || password) && (typeof password!=='string' || password.length<12 || password.length>128 || password!==b.confirm_password)) throw new HttpError('INVALID_PASSWORD');
  if (typeof b.phone!=='string' || !/^\+[1-9]\d{7,14}$/.test(b.phone) || typeof b.name!=='string' || b.name.trim().length<3 || !b.employee_number) throw new HttpError('INVALID_VALUE');
  let id = b.user_id;
  if (!existing) {
    const r = await fetch(endpoint,{method:'POST',headers,body:JSON.stringify({phone:b.phone,password,phone_confirm:true,user_metadata:{full_name:b.name},app_metadata:{security_guard:true}})});
    if (!r.ok) throw new HttpError('ACCOUNT_CREATE_FAILED',r.status);
    id = (await r.json()).id;
  }
  try {
    await rpc(env,'security_save_guard',{p_project:b.project_id,p_user:id,p_name:b.name,p_employee:b.employee_number,p_gate:b.gate_id,p_start:b.shift_start,p_end:b.shift_end,p_kind:b.shift_kind,p_active:b.is_active,p_notes:b.notes||null,p_photo:b.photo_url||null},auth);
    if (existing) {
      const r=await fetch(endpoint+'/'+id,{method:'PUT',headers,body:JSON.stringify({phone:b.phone,phone_confirm:true,...(password?{password}:{}),ban_duration:b.is_active?'none':'876000h'})});
      if (!r.ok) throw new HttpError('ACCOUNT_UPDATE_FAILED',r.status);
      if (password || !b.is_active) await rpc(env,'security_revoke_guard',{p_project:b.project_id,p_user:id},auth);
    } else if (!b.is_active) {
      await fetch(endpoint+'/'+id,{method:'PUT',headers,body:JSON.stringify({ban_duration:'876000h'})});
    }
    return json({user_id:id});
  } catch(e) {
    // A partially created account cannot enter the guard system without the assignment.
    if (!existing) await fetch(endpoint+'/'+id,{method:'PUT',headers,body:JSON.stringify({ban_duration:'876000h'})});
    throw e;
  }
});
