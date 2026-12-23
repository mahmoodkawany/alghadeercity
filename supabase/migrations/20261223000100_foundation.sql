-- المرحلة 1: الأساس — المستخدمون والأدوار والصلاحيات والتدقيق والإعدادات
create schema if not exists extensions;
create extension if not exists postgis with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- دوال داخلية لا تُعرض عبر Data API
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to anon, authenticated, service_role;

-- لا شيء يُمنح تلقائياً: كل صلاحية تُذكر صراحة
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges revoke execute on functions from public;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  currency char(3) not null default 'IQD',
  timezone text not null default 'Asia/Baghdad',
  is_published boolean not null default false,
  is_demo boolean not null default false,
  -- false = مخطط محلي غير مرجع جغرافياً، فلا تُعرض خريطة أساس ولا تُدّعى إحداثيات رسمية
  is_georeferenced boolean not null default false,
  boundary extensions.geometry(MultiPolygon, 4326),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null default '' check (char_length(full_name) <= 120),
  phone text,
  email text,
  locale text not null default 'ar' check (locale in ('ar','en','ckb')),
  is_active boolean not null default true,
  terms_accepted_at timestamptz,
  terms_version text,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.roles (
  key text primary key,
  name_ar text not null,
  description_ar text not null default '',
  rank int not null default 0
);
create table public.permissions (
  key text primary key,
  resource text not null,
  action text not null,
  name_ar text not null
);
create table public.role_permissions (
  role_key text not null references public.roles(key) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_key, permission_key)
);
-- الدور دائماً ضمن نطاق مشروع محدد
create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  role_key text not null references public.roles(key),
  granted_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (user_id, project_id, role_key)
);
-- علاقة العميل بالمشروع والموظف المكلف به
create table public.customers (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  assigned_to uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index customers_user_idx on public.customers(user_id);
create index customers_assigned_idx on public.customers(assigned_to);

create table public.app_settings (
  project_id uuid not null references public.projects(id) on delete cascade,
  key text not null,
  value jsonb not null,
  is_public boolean not null default false,
  label_ar text not null default '',
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  primary key (project_id, key)
);
create table public.feature_flags (
  project_id uuid not null references public.projects(id) on delete cascade,
  key text not null,
  enabled boolean not null default false,
  label_ar text not null default '',
  primary key (project_id, key)
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  project_id uuid references public.projects(id),
  actor_id uuid,
  actor_label text,
  action text not null,
  target_type text not null,
  target_id text,
  target_label text,
  before jsonb,
  after jsonb,
  reason text,
  result text not null default 'success' check (result in ('success','denied','failed')),
  request_id text,
  created_at timestamptz not null default now()
);
create index audit_project_time_idx on public.audit_logs(project_id, created_at desc);
create index audit_target_idx on public.audit_logs(target_type, target_id);

create function app.block_mutation() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'IMMUTABLE_RECORD' using errcode = '42501'; end $$;
create trigger audit_immutable before update or delete on public.audit_logs
  for each row execute function app.block_mutation();
create trigger audit_no_truncate before truncate on public.audit_logs
  for each statement execute function app.block_mutation();

-- ===== دوال الصلاحيات =====
create function app.setting(p_project uuid, p_key text, p_default jsonb default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select value from public.app_settings where project_id = p_project and key = p_key), p_default)
$$;

-- المشاريع التي يملك فيها المستخدم الحالي صلاحية معينة. تُستعمل داخل RLS كاستعلام يُنفّذ مرة واحدة.
create function app.projects_with(p_perm text) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct ur.project_id), '{}')
  from public.user_roles ur
  join public.role_permissions rp on rp.role_key = ur.role_key and rp.permission_key = p_perm
  join public.profiles p on p.id = ur.user_id and p.is_active
  where ur.user_id = (select auth.uid())
    and (coalesce(app.setting(ur.project_id, 'security.require_staff_mfa'), 'false') <> 'true'
         or coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2')
$$;
create function app.has_perm(p_project uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_project = any(app.projects_with(p_perm))
$$;
create function app.require_perm(p_project uuid, p_perm text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED' using errcode = '28000'; end if;
  if p_project is null or not app.has_perm(p_project, p_perm) then
    raise exception 'FORBIDDEN' using errcode = '42501', detail = p_perm; end if;
end $$;
create function app.require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'NOT_AUTHENTICATED' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = v and is_active) then
    raise exception 'ACCOUNT_DISABLED' using errcode = '42501'; end if;
  return v;
end $$;
create function app.require_reason(p text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or char_length(btrim(p)) < 3 then raise exception 'REASON_REQUIRED' using errcode = '22023'; end if;
  return btrim(p);
end $$;

create function app.can_read_customer(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.customers c where c.user_id = p_user and (
      c.project_id = any(app.projects_with('customers.read'))
      or (c.assigned_to = auth.uid() and c.project_id = any(app.projects_with('customers.read_assigned')))))
  or exists (
    select 1 from public.user_roles ur where ur.user_id = p_user and (
      ur.project_id = any(app.projects_with('staff.manage')) or ur.project_id = any(app.projects_with('audit.read'))))
$$;

create function app.audit(p_project uuid, p_action text, p_type text, p_id text, p_label text default null,
  p_before jsonb default null, p_after jsonb default null, p_reason text default null, p_result text default 'success')
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.audit_logs(project_id, actor_id, actor_label, action, target_type, target_id, target_label, before, after, reason, result, request_id)
  values (p_project, auth.uid(), coalesce((select nullif(full_name,'') from public.profiles where id = auth.uid()), 'النظام'),
    p_action, p_type, p_id, p_label, p_before, p_after, p_reason, p_result,
    nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-request-id')
$$;

create table app.counters (scope text primary key, value bigint not null);
create function app.next_code(p_prefix text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v bigint; y text := to_char(now() at time zone 'Asia/Baghdad','YYYY');
begin
  insert into app.counters as c values (p_prefix || y, 1) on conflict (scope) do update set value = c.value + 1 returning value into v;
  return p_prefix || '-' || y || '-' || lpad(v::text, 5, '0');
end $$;

-- إنشاء ملف المستخدم عند التسجيل. لا يُقرأ أي دور من بيانات العميل (user_metadata).
create function app.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, full_name, phone, email)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120), new.phone, new.email)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.on_auth_user_created();

-- ===== RPC: الحساب =====
create function public.complete_profile(p_full_name text, p_email text, p_terms_version text, p_project uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_user();
begin
  if char_length(btrim(coalesce(p_full_name,''))) < 3 then raise exception 'NAME_REQUIRED' using errcode='22023'; end if;
  if coalesce(p_terms_version,'') = '' then raise exception 'TERMS_REQUIRED' using errcode='22023'; end if;
  if not exists (select 1 from public.projects where id = p_project and is_published) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  update public.profiles set full_name = btrim(p_full_name), email = nullif(btrim(coalesce(p_email,'')),''),
    terms_accepted_at = now(), terms_version = p_terms_version, updated_at = now() where id = v;
  insert into public.customers(project_id, user_id) values (p_project, v) on conflict do nothing;
end $$;

create function public.request_account_deletion() returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := app.require_user();
begin
  update public.profiles set deletion_requested_at = coalesce(deletion_requested_at, now()) where id = v;
  perform app.audit(null, 'account.deletion_requested', 'profile', v::text);
end $$;

create function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'full_name', (select full_name from public.profiles where id = auth.uid()),
    'projects', coalesce((select jsonb_agg(x) from (
      select p.id, p.name, p.slug, p.currency, p.is_demo, p.is_georeferenced,
        array_agg(distinct ur.role_key) as roles,
        array(select distinct rp.permission_key from public.user_roles u2 join public.role_permissions rp on rp.role_key = u2.role_key
              where u2.user_id = auth.uid() and u2.project_id = p.id and app.has_perm(p.id, rp.permission_key)) as permissions,
        coalesce(app.setting(p.id,'security.require_staff_mfa'),'false') = 'true' as mfa_required
      from public.user_roles ur join public.projects p on p.id = ur.project_id
      join public.profiles me on me.id = ur.user_id and me.is_active
      where ur.user_id = auth.uid() group by p.id) x), '[]'))
$$;

-- ===== RPC: الموظفون =====
create function public.set_staff_role(p_project uuid, p_user uuid, p_role text, p_grant boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare my_rank int; target_rank int; r text := app.require_reason(p_reason);
begin
  perform app.require_perm(p_project, 'staff.manage');
  if p_user = auth.uid() then raise exception 'CANNOT_CHANGE_OWN_ROLE' using errcode='42501'; end if;
  select max(ro.rank) into my_rank from public.user_roles ur join public.roles ro on ro.key = ur.role_key where ur.user_id = auth.uid() and ur.project_id = p_project;
  select rank into target_rank from public.roles where key = p_role;
  if target_rank is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if target_rank > my_rank then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if p_grant then
    insert into public.user_roles(user_id, project_id, role_key, granted_by) values (p_user, p_project, p_role, auth.uid()) on conflict do nothing;
  else
    delete from public.user_roles where user_id = p_user and project_id = p_project and role_key = p_role;
  end if;
  perform app.audit(p_project, case when p_grant then 'staff.role_granted' else 'staff.role_revoked' end, 'profile', p_user::text,
    (select full_name from public.profiles where id = p_user), null, jsonb_build_object('role', p_role), r);
end $$;

create function public.set_staff_active(p_project uuid, p_user uuid, p_active boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r text := app.require_reason(p_reason);
begin
  perform app.require_perm(p_project, 'staff.manage');
  if p_user = auth.uid() then raise exception 'CANNOT_CHANGE_OWN_ROLE' using errcode='42501'; end if;
  if not exists (select 1 from public.user_roles where user_id = p_user and project_id = p_project) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  -- لا يجوز لمدير مشروع تعطيل من يعمل أيضاً في مشروع آخر لا يديره
  if exists (select 1 from public.user_roles ur where ur.user_id = p_user and not app.has_perm(ur.project_id, 'staff.manage')) then
    raise exception 'FORBIDDEN' using errcode='42501'; end if;
  update public.profiles set is_active = p_active, updated_at = now() where id = p_user;
  perform app.audit(p_project, case when p_active then 'staff.enabled' else 'staff.disabled' end, 'profile', p_user::text,
    (select full_name from public.profiles where id = p_user), null, null, r);
end $$;

create function public.set_role_permission(p_project uuid, p_role text, p_permission text, p_grant boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r text := app.require_reason(p_reason);
begin
  perform app.require_perm(p_project, 'roles.manage');
  -- تعريف الدور مشترك بين المشاريع، فلا يغيّره من لا يدير الأدوار فيها جميعاً
  if exists (select 1 from public.projects p where not app.has_perm(p.id, 'roles.manage')) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  -- حماية من الإقفال الذاتي ومن رفع صلاحيات دور المدير عبر الواجهة
  if p_role = 'general_manager' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if p_grant and not app.has_perm(p_project, p_permission) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if p_grant then insert into public.role_permissions values (p_role, p_permission) on conflict do nothing;
  else delete from public.role_permissions where role_key = p_role and permission_key = p_permission; end if;
  perform app.audit(p_project, case when p_grant then 'role.permission_granted' else 'role.permission_revoked' end, 'role', p_role, p_role, null, jsonb_build_object('permission', p_permission), r);
end $$;

create function public.update_setting(p_project uuid, p_key text, p_value jsonb, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare old jsonb; r text := app.require_reason(p_reason);
begin
  perform app.require_perm(p_project, 'settings.manage');
  select value into old from public.app_settings where project_id = p_project and key = p_key for update;
  if old is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if jsonb_typeof(old) <> jsonb_typeof(p_value) then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  if jsonb_typeof(p_value) = 'number' and (p_value::text)::numeric < 0 then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  update public.app_settings set value = p_value, updated_by = auth.uid(), updated_at = now() where project_id = p_project and key = p_key;
  perform app.audit(p_project, 'setting.updated', 'setting', p_key, p_key, old, p_value, r);
end $$;

create function public.assign_customer(p_project uuid, p_customer uuid, p_staff uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm(p_project, 'customers.assign');
  if p_staff is not null and not exists (select 1 from public.user_roles where user_id = p_staff and project_id = p_project) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  update public.customers set assigned_to = p_staff where project_id = p_project and user_id = p_customer;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.audit(p_project, 'customer.assigned', 'profile', p_customer::text, null, null, jsonb_build_object('staff', p_staff));
end $$;
