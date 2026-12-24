-- Additive gate security. Existing visitor records are retained.
insert into public.permissions(key,resource,action,name_ar) values ('security.manage','security','manage','إدارة الأمن والبوابات') on conflict do nothing;
insert into public.role_permissions values ('general_manager','security.manage'),('operations_manager','security.manage') on conflict do nothing;
create table public.compound_gates (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), name text not null check(length(name) between 2 and 120), number text not null, kind text not null check(kind in ('main','secondary','service')), is_active boolean not null default true, latitude double precision check(latitude between -90 and 90), longitude double precision check(longitude between -180 and 180), unique(project_id,number)
);
create table public.security_guards (
 user_id uuid primary key references public.profiles(id), project_id uuid not null references public.projects(id), employee_number text not null, gate_id uuid not null references public.compound_gates(id), is_active boolean not null default true, notes text, photo_url text, shift_kind text not null default 'day', shift_start time not null, shift_end time not null, session_after timestamptz not null default '-infinity', unique(project_id,employee_number), check(shift_start<>shift_end)
);
create table public.guard_shifts (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), guard_id uuid not null references public.security_guards(user_id), gate_id uuid not null references public.compound_gates(id), start_at timestamptz not null default now(), end_at timestamptz, notes text
);
create unique index one_guard_shift on public.guard_shifts(guard_id) where end_at is null;
alter table public.visitor_passes add column gate_id uuid references public.compound_gates(id), add column visit_kind text not null default 'family' check(visit_kind in ('family','friends','delivery','maintenance','worker','driver','group','recurring')), add column visitor_phone text, add column max_entries int not null default 1 check(max_entries between 1 and 10), add column entry_count int not null default 0 check(entry_count>=0 and entry_count<=max_entries), add column secure_gate boolean not null default false, add column walkin_guard uuid references public.security_guards(user_id);
create table public.visitor_access_logs (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), pass_id uuid not null references public.visitor_passes(id), guard_id uuid not null references public.security_guards(user_id), gate_id uuid not null references public.compound_gates(id), direction text not null check(direction in ('in','out')), occurred_at timestamptz not null default now()
);
create index visitor_access_pass_idx on public.visitor_access_logs(pass_id,occurred_at desc,id);
create index visitor_access_project_idx on public.visitor_access_logs(project_id,occurred_at desc);
create table public.visitor_policies(project_id uuid primary key references public.projects(id), max_entries int not null default 1 check(max_entries between 1 and 10));
alter table public.compound_gates enable row level security;
alter table public.security_guards enable row level security;
alter table public.guard_shifts enable row level security;
alter table public.visitor_access_logs enable row level security;
alter table public.visitor_policies enable row level security;
-- Only the admin can read these tables directly. Guards receive deliberately limited RPC projections.
create policy gates_admin on public.compound_gates for select to authenticated using(app.has_perm(project_id,'security.manage'));
create policy guards_admin on public.security_guards for select to authenticated using(app.has_perm(project_id,'security.manage'));
create policy shifts_admin on public.guard_shifts for select to authenticated using(app.has_perm(project_id,'security.manage'));
create policy logs_admin on public.visitor_access_logs for select to authenticated using(app.has_perm(project_id,'security.manage'));
create policy policies_admin on public.visitor_policies for select to authenticated using(app.has_perm(project_id,'security.manage'));
revoke all on public.compound_gates,public.security_guards,public.guard_shifts,public.visitor_access_logs,public.visitor_policies from anon,authenticated;
grant select on public.compound_gates,public.security_guards,public.guard_shifts,public.visitor_access_logs,public.visitor_policies to authenticated;
create policy visitor_security_admin on public.visitor_passes for select to authenticated using(app.has_perm(project_id,'security.manage'));

create function app.block_guard_membership() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from auth.users where id=new.user_id and raw_app_meta_data->>'security_guard'='true') then raise exception 'GUARD_ACCOUNT_ONLY' using errcode='42501'; end if;
 return new;
end $$;
create trigger guard_not_customer before insert or update on public.customers for each row execute function app.block_guard_membership();
create trigger guard_not_staff before insert or update on public.user_roles for each row execute function app.block_guard_membership();
create trigger guard_not_resident before insert or update on public.property_residents for each row execute function app.block_guard_membership();
create function app.sync_guard_phone() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.raw_app_meta_data->>'security_guard'='true' then update public.profiles set phone=new.phone where id=new.id; end if;
 return new;
end $$;
create trigger sync_guard_phone after update of phone on auth.users for each row execute function app.sync_guard_phone();
create function public.security_save_gate(p_project uuid,p_id uuid,p_name text,p_number text,p_kind text,p_active boolean,p_lat double precision default null,p_lng double precision default null) returns uuid language plpgsql security definer set search_path='' as $$
declare v uuid;
begin
 perform app.require_perm(p_project,'security.manage');
 if p_id is null then insert into public.compound_gates(project_id,name,number,kind,is_active,latitude,longitude) values(p_project,btrim(p_name),btrim(p_number),p_kind,p_active,p_lat,p_lng) returning id into v;
 else update public.compound_gates set name=btrim(p_name),number=btrim(p_number),kind=p_kind,is_active=p_active,latitude=p_lat,longitude=p_lng where id=p_id and project_id=p_project returning id into v; end if;
 if v is null then raise exception 'NOT_FOUND'; end if;
 perform app.audit(p_project,'security.gate.save','gate',v::text,p_name); return v;
end $$;
create function public.security_save_guard(p_project uuid,p_user uuid,p_name text,p_employee text,p_gate uuid,p_start time,p_end time,p_kind text,p_active boolean,p_notes text default null,p_photo text default null) returns void language plpgsql security definer set search_path='' as $$
begin
 perform app.require_perm(p_project,'security.manage');
 if not exists(select 1 from public.compound_gates where id=p_gate and project_id=p_project) then raise exception 'INVALID_GATE'; end if;
 if exists(select 1 from public.user_roles where user_id=p_user) or exists(select 1 from public.customers where user_id=p_user) or exists(select 1 from public.property_residents where user_id=p_user) or exists(select 1 from public.contracts where customer_id=p_user) then raise exception 'ACCOUNT_NOT_DEDICATED'; end if;
 if exists(select 1 from public.security_guards where user_id=p_user and project_id<>p_project) then raise exception 'FORBIDDEN'; end if;
 -- New accounts must be provisioned by the trusted auth service with the guard app metadata flag.
 if not exists(select 1 from auth.users where id=p_user and raw_app_meta_data->>'security_guard'='true') then raise exception 'ACCOUNT_NOT_DEDICATED'; end if;
 insert into public.security_guards(user_id,project_id,employee_number,gate_id,shift_start,shift_end,shift_kind,is_active,notes,photo_url)
 values(p_user,p_project,p_employee,p_gate,p_start,p_end,p_kind,p_active,p_notes,p_photo)
 on conflict(user_id) do update set employee_number=excluded.employee_number,gate_id=excluded.gate_id,shift_start=excluded.shift_start,shift_end=excluded.shift_end,shift_kind=excluded.shift_kind,is_active=excluded.is_active,notes=excluded.notes,photo_url=excluded.photo_url,session_after=case when not excluded.is_active then now() else security_guards.session_after end;
 update public.profiles set full_name=p_name,is_active=p_active where id=p_user;
 update public.guard_shifts set end_at=now() where guard_id=p_user and end_at is null and (gate_id<>p_gate or not p_active);
 perform app.audit(p_project,'security.guard.save','guard',p_user::text,p_name);
 perform app.notify(p_user,p_project,'service','تحديث حساب الحراسة','تم تحديث تكليفك أو حالة حسابك','/');
end $$;
create function public.security_revoke_guard(p_project uuid,p_user uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform app.require_perm(p_project,'security.manage');
 update public.security_guards set session_after=clock_timestamp() where user_id=p_user and project_id=p_project;
 if not found then raise exception 'NOT_FOUND'; end if;
 -- Revoke all existing refresh tokens / sessions. Existing JWTs are invalidated by guard_context.
 delete from auth.sessions where user_id=p_user;
 perform app.audit(p_project,'security.guard.revoke','guard',p_user::text);
end $$;
create function app.guard_access(p_on_shift boolean default true) returns public.security_guards language plpgsql security definer set search_path='' as $$
declare g public.security_guards; t time := (now() at time zone 'Asia/Baghdad')::time;
begin
 select * into g from public.security_guards where user_id=app.require_user() and is_active;
 if not found or not exists(select 1 from auth.sessions where id::text=auth.jwt()->>'session_id' and user_id=g.user_id) or to_timestamp(coalesce((auth.jwt()->>'iat')::bigint,0))<date_trunc('second',g.session_after) then raise exception 'GUARD_DISABLED' using errcode='42501'; end if;
 if p_on_shift and (not exists(select 1 from public.compound_gates where id=g.gate_id and project_id=g.project_id and is_active) or not ((g.shift_start<g.shift_end and t>=g.shift_start and t<g.shift_end) or (g.shift_start>g.shift_end and (t>=g.shift_start or t<g.shift_end)))) then raise exception 'OUTSIDE_SHIFT' using errcode='42501'; end if;
 return g;
end $$;
create function public.security_guard_context() returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.security_guards:=app.guard_access(false); a boolean; result jsonb;
begin
 begin perform app.guard_access(true); a:=true; exception when insufficient_privilege then a:=false; end;
 select jsonb_build_object('id',g.user_id,'project_id',g.project_id,'name',p.full_name,'phone',p.phone,'photo_url',g.photo_url,'employee_number',g.employee_number,'gate',c.name,'gate_id',c.id,'shift_start',g.shift_start,'shift_end',g.shift_end,'shift_kind',g.shift_kind,'on_shift',a,'today_in',(select count(*) from public.visitor_access_logs where gate_id=g.gate_id and direction='in' and occurred_at>=date_trunc('day',now() at time zone 'Asia/Baghdad') at time zone 'Asia/Baghdad'),'today_out',(select count(*) from public.visitor_access_logs where gate_id=g.gate_id and direction='out' and occurred_at>=date_trunc('day',now() at time zone 'Asia/Baghdad') at time zone 'Asia/Baghdad'),'shift_id',(select id from public.guard_shifts where guard_id=g.user_id and end_at is null)) into result from public.profiles p join public.compound_gates c on c.id=g.gate_id where p.id=g.user_id;
 return result;
end $$;
create function public.security_shift(p_start boolean,p_notes text default null) returns void language plpgsql security definer set search_path='' as $$
declare g public.security_guards:=app.guard_access(p_start);
begin
 if p_start then insert into public.guard_shifts(project_id,guard_id,gate_id) values(g.project_id,g.user_id,g.gate_id) on conflict do nothing;
 else update public.guard_shifts set end_at=now(),notes=left(p_notes,500) where guard_id=g.user_id and end_at is null; end if;
end $$;
create function public.security_resident_gates(p_property uuid) returns table(id uuid,name text) language plpgsql security definer set search_path='' as $$
begin
 if not app.is_resident(p_property,app.require_user()) then raise exception 'NOT_RESIDENT'; end if;
 return query select c.id,c.name from public.compound_gates c join public.properties p on p.project_id=c.project_id where p.id=p_property and c.is_active order by c.name;
end $$;
create or replace function public.request_visitor_pass(p_property uuid, p_name text, p_visitors int, p_plate text, p_from timestamptz, p_to timestamptz, p_note text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); pr public.properties; v uuid; auto boolean; cd text;
begin
  select * into pr from public.properties where id = p_property; if not found or not app.is_resident(p_property, u) then raise exception 'NOT_RESIDENT' using errcode='42501'; end if;
  if not app.services_enabled(pr.project_id) or not exists (select 1 from public.service_categories where project_id = pr.project_id and kind = 'permit' and is_active) then raise exception 'SERVICE_DISABLED' using errcode='22023'; end if;
  if p_to <= p_from or p_to < now() or p_from < now() - interval '1 hour' or p_to > p_from + interval '30 days' or p_from > now() + interval '60 days' then raise exception 'INVALID_DATE' using errcode='22023'; end if;
  perform 1 from public.profiles where id = u for update; if (select count(*) from public.visitor_passes where requester_id = u and created_at > now() - interval '1 hour') >= 20 then raise exception 'RATE_LIMITED' using errcode='22023'; end if;
  auto := app.setting(pr.project_id,'services.visitor_auto_approve','false') = 'true';
  -- رمز عشوائي لا تسلسلي: يُقرأ عند البوابة، فلا يجوز تخمينه
  loop cd := upper(encode(extensions.gen_random_bytes(32),'hex')); exit when not exists (select 1 from public.visitor_passes where code = cd); end loop;
  insert into public.visitor_passes(code, project_id, property_id, requester_id, visitor_name, visitors, plate, valid_from, valid_to, note, status, secure_gate) values (cd, pr.project_id, pr.id, u, btrim(p_name), p_visitors, nullif(btrim(coalesce(p_plate,'')),''), p_from, p_to, nullif(btrim(coalesce(p_note,'')),''), case when auto then 'approved' else 'pending' end, exists(select 1 from public.compound_gates where project_id=pr.project_id and is_active)) returning id into v;
  return v;
end $$;
create function public.security_request_pass(p_property uuid,p_name text,p_visitors int,p_plate text,p_from timestamptz,p_to timestamptz,p_note text,p_gate uuid,p_kind text,p_entries int,p_phone text) returns uuid language plpgsql security definer set search_path='' as $$
declare v uuid; pr uuid;
begin
 v:=public.request_visitor_pass(p_property,p_name,p_visitors,p_plate,p_from,p_to,p_note);
 select project_id into pr from public.visitor_passes where id=v;
 if p_gate is not null and not exists(select 1 from public.compound_gates where id=p_gate and project_id=pr and is_active) then raise exception 'INVALID_GATE'; end if;
 if p_entries<1 or p_entries>coalesce((select max_entries from public.visitor_policies where project_id=pr),1) then raise exception 'INVALID_ENTRIES'; end if;
 update public.visitor_passes set code=upper(encode(extensions.gen_random_bytes(32),'hex')),secure_gate=true,gate_id=p_gate,visit_kind=p_kind,max_entries=p_entries,visitor_phone=left(p_phone,30) where id=v;
 return v;
end $$;
create function app.pass_inside(p_pass uuid) returns boolean language sql stable security definer set search_path='' as $$
select coalesce((select direction='in' from public.visitor_access_logs where pass_id=p_pass order by occurred_at desc,id desc limit 1),false)
$$;
-- All decisions are rechecked under row lock at confirmation; a scan alone never admits.
create function public.security_scan(p_code text,p_direction text,p_confirm boolean default false,p_pass uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.security_guards:=app.guard_access(true); v public.visitor_passes; reason text; inside boolean; result jsonb;
begin
 if p_direction not in ('in','out') then raise exception 'INVALID_DIRECTION'; end if;
 if not exists(select 1 from public.guard_shifts where guard_id=g.user_id and gate_id=g.gate_id and end_at is null and start_at>=now()-interval '24 hours') then raise exception 'SHIFT_REQUIRED'; end if;
 select * into v from public.visitor_passes where project_id=g.project_id and ((p_pass is null and code=upper(btrim(p_code))) or (id=p_pass and walkin_guard is not null and gate_id=g.gate_id)) for update;
 if not found then reason:='NOT_FOUND';
 else
  inside:=app.pass_inside(v.id);
  if p_direction='out' then if not inside then reason:='NOT_INSIDE'; end if;
  elsif v.gate_id is not null and v.gate_id<>g.gate_id then reason:='WRONG_GATE';
  elsif v.status='pending' then reason:='PENDING';
  elsif v.status<>'approved' then reason:='INVALID_STATUS';
  elsif now() not between v.valid_from and v.valid_to then reason:='EXPIRED_OR_EARLY';
  elsif inside then reason:='ALREADY_INSIDE';
  elsif v.entry_count>=v.max_entries then reason:='LIMIT_REACHED'; end if;
 end if;
 if reason is not null then
  perform app.audit(g.project_id,'security.scan.denied','visitor_pass',coalesce(v.id::text,'unknown'),null,null,null,reason,'denied');
  return jsonb_build_object('allowed',false,'reason',reason);
 end if;
 if p_confirm then
  insert into public.visitor_access_logs(project_id,pass_id,guard_id,gate_id,direction) values(g.project_id,v.id,g.user_id,g.gate_id,p_direction);
  if p_direction='in' then update public.visitor_passes set entry_count=entry_count+1,used_at=now() where id=v.id; end if;
  perform app.notify(v.requester_id,v.project_id,'service',case when p_direction='in' then 'دخول زائرك' else 'خروج زائرك' end,v.visitor_name,'/visitors');
 end if;
 perform app.audit(g.project_id,case when p_confirm then 'security.'||p_direction else 'security.scan' end,'visitor_pass',v.id::text);
 select jsonb_build_object('allowed',true,'confirmed',p_confirm,'pass_id',v.id,'visitor_name',v.visitor_name,'visitors',v.visitors,'plate',v.plate,'visit_kind',v.visit_kind,'valid_to',v.valid_to,'property',p.number,'block',b.name,'street',s.name) into result from public.properties p left join public.blocks b on b.id=p.block_id left join public.streets s on s.id=p.street_id where p.id=v.property_id;
 return result;
end $$;
-- Block the legacy one-step consumption endpoint from circumventing gate control.
create or replace function public.use_visitor_pass(p_project uuid,p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.visitor_passes; ok boolean;
begin
 perform app.require_perm(p_project,'services.manage');
 select * into v from public.visitor_passes where project_id=p_project and code=upper(btrim(p_code)) for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if v.secure_gate or v.entry_count>0 then raise exception 'USE_SECURITY_APP'; end if;
 ok:=v.status='approved' and now() between v.valid_from and v.valid_to;
 if ok then update public.visitor_passes set status='used',used_at=now() where id=v.id; perform app.notify(v.requester_id,v.project_id,'service','وصل زائرك',v.visitor_name,'/visitors'); end if;
 return jsonb_build_object('allowed',ok,'status',v.status,'visitor_name',v.visitor_name,'visitors',v.visitors,'plate',v.plate,'valid_from',v.valid_from,'valid_to',v.valid_to,'property',(select number from public.properties where id=v.property_id));
end $$;
create function public.security_walkin(p_number text,p_name text,p_count int,p_plate text,p_note text) returns uuid language plpgsql security definer set search_path='' as $$
declare g public.security_guards:=app.guard_access(true); pid uuid; resident uuid; v uuid;
begin
 if not exists(select 1 from public.guard_shifts where guard_id=g.user_id and gate_id=g.gate_id and end_at is null and start_at>=now()-interval '24 hours') then raise exception 'SHIFT_REQUIRED'; end if;
 if (select count(*) from public.properties where project_id=g.project_id and number=btrim(p_number) and archived_at is null)<>1 then raise exception 'UNIT_NOT_UNIQUE'; end if;
 select id into pid from public.properties where project_id=g.project_id and number=btrim(p_number) and archived_at is null;
 select x.uid into resident from (select customer_id uid,0 priority from public.contracts where property_id=pid union all select user_id,1 from public.property_residents where property_id=pid and is_active) x join public.profiles p on p.id=x.uid where p.is_active and app.is_resident(pid,x.uid) order by x.priority,x.uid limit 1;
 if resident is null then raise exception 'NO_RESIDENT'; end if;
 if (select count(*) from public.visitor_passes where walkin_guard=g.user_id and created_at>now()-interval '1 hour')>=60 then raise exception 'RATE_LIMITED'; end if;
 insert into public.visitor_passes(project_id,property_id,requester_id,code,visitor_name,visitors,plate,note,valid_from,valid_to,status,secure_gate,gate_id,walkin_guard) values(g.project_id,pid,resident,upper(encode(extensions.gen_random_bytes(32),'hex')),btrim(p_name),p_count,nullif(p_plate,''),left(p_note,500),now(),now()+interval '2 hours','pending',true,g.gate_id,g.user_id) returning id into v;
 perform app.notify(resident,g.project_id,'service','زائر ينتظر الموافقة',p_name,'/visitors');
 perform app.audit(g.project_id,'security.walkin','visitor_pass',v::text); return v;
end $$;
create function public.security_resident_decide(p_pass uuid,p_approve boolean) returns void language plpgsql security definer set search_path='' as $$
declare v public.visitor_passes; u uuid:=app.require_user();
begin
 select * into v from public.visitor_passes where id=p_pass for update;
 if not found or v.requester_id<>u or not app.is_resident(v.property_id,u) or v.walkin_guard is null or v.status<>'pending' or now()>v.valid_to then raise exception 'FORBIDDEN'; end if;
 update public.visitor_passes set status=case when p_approve then 'approved' else 'rejected' end,decided_by=u where id=v.id;
 perform app.notify(v.walkin_guard,v.project_id,'service',case when p_approve then 'وافق الساكن' else 'رفض الساكن' end,v.visitor_name,'/');
 perform app.audit(v.project_id,'security.resident.decision','visitor_pass',v.id::text,null,null,jsonb_build_object('approved',p_approve));
end $$;
-- Prevent staff's older approval RPC from bypassing resident-required walk-ins.
create or replace function public.decide_visitor_pass(p_pass uuid,p_approve boolean,p_note text default null) returns void language plpgsql security definer set search_path='' as $$
declare v public.visitor_passes; n text;
begin
 select * into v from public.visitor_passes where id=p_pass for update;
 perform app.require_perm(v.project_id,'services.manage');
 if v.status<>'pending' or (v.walkin_guard is not null and p_approve) then raise exception 'INVALID_TRANSITION'; end if;
 if not p_approve then n:=app.require_reason(p_note); end if;
 update public.visitor_passes set status=case when p_approve then 'approved' else 'rejected' end,decision_note=n,decided_by=auth.uid() where id=v.id;
 perform app.notify(v.requester_id,v.project_id,'service',case when p_approve then 'وافقت الإدارة على تصريح الزائر' else 'رُفض تصريح الزائر' end,v.visitor_name,'/visitors');
 perform app.audit(v.project_id,'visitor.decision','visitor_pass',v.id::text);
end $$;
create function public.security_guard_activity() returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.security_guards:=app.guard_access(false);
begin
 return jsonb_build_object('logs',coalesce((select jsonb_agg(to_jsonb(x)) from (select l.id,l.direction,l.occurred_at,p.number as property,v.visitor_name,v.id as pass_id from public.visitor_access_logs l join public.visitor_passes v on v.id=l.pass_id join public.properties p on p.id=v.property_id where l.guard_id=g.user_id order by l.occurred_at desc limit 100)x),'[]'::jsonb),'requests',coalesce((select jsonb_agg(to_jsonb(x)) from (select id,visitor_name,status,valid_to from public.visitor_passes where gate_id=g.gate_id and walkin_guard is not null and valid_to>now()-interval '1 hour' order by created_at desc limit 100)x),'[]'::jsonb),'shifts',coalesce((select jsonb_agg(to_jsonb(x)) from (select start_at,end_at,notes from public.guard_shifts where guard_id=g.user_id order by start_at desc limit 30)x),'[]'::jsonb));
end $$;
create function public.security_my_passes() returns setof jsonb language sql stable security definer set search_path='' as $$
select to_jsonb(v)||jsonb_build_object('property_number',p.number,'block_name',b.name,'street_name',s.name,'gate_name',g.name,'inside',app.pass_inside(v.id),'state',case when v.status in ('pending','approved') and now()>v.valid_to then 'expired' else v.status end) from public.visitor_passes v join public.properties p on p.id=v.property_id left join public.blocks b on b.id=p.block_id left join public.streets s on s.id=p.street_id left join public.compound_gates g on g.id=v.gate_id where v.requester_id=app.require_user() order by v.created_at desc limit 100
$$;
create function public.security_admin_data(p_project uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform app.require_perm(p_project,'security.manage');
 return jsonb_build_object('gates',coalesce((select jsonb_agg(to_jsonb(g)) from public.compound_gates g where project_id=p_project),'[]'::jsonb),'guards',coalesce((select jsonb_agg(to_jsonb(g)||jsonb_build_object('name',p.full_name,'phone',p.phone)) from public.security_guards g join public.profiles p on p.id=g.user_id where g.project_id=p_project),'[]'::jsonb),'passes',coalesce((select jsonb_agg(to_jsonb(x)) from (select v.id,v.visitor_name,v.status,v.plate,v.visitors,p.number as property,v.valid_from,v.valid_to,app.pass_inside(v.id) as inside from public.visitor_passes v join public.properties p on p.id=v.property_id where v.project_id=p_project order by created_at desc limit 200)x),'[]'::jsonb),'logs',coalesce((select jsonb_agg(to_jsonb(x)) from (select l.*,v.visitor_name,g.name as gate_name from public.visitor_access_logs l join public.visitor_passes v on v.id=l.pass_id join public.compound_gates g on g.id=l.gate_id where l.project_id=p_project order by occurred_at desc limit 200)x),'[]'::jsonb),'inside',(select count(*) from public.visitor_passes v where v.project_id=p_project and app.pass_inside(v.id)),'today_in',(select count(*) from public.visitor_access_logs where project_id=p_project and direction='in' and occurred_at>=date_trunc('day',now() at time zone 'Asia/Baghdad') at time zone 'Asia/Baghdad'),'today_out',(select count(*) from public.visitor_access_logs where project_id=p_project and direction='out' and occurred_at>=date_trunc('day',now() at time zone 'Asia/Baghdad') at time zone 'Asia/Baghdad'),'max_entries',coalesce((select max_entries from public.visitor_policies where project_id=p_project),1));
end $$;
create function public.security_set_policy(p_project uuid,p_entries int) returns void language plpgsql security definer set search_path='' as $$
begin perform app.require_perm(p_project,'security.manage'); insert into public.visitor_policies values(p_project,p_entries) on conflict(project_id) do update set max_entries=excluded.max_entries; end $$;
-- RPC execution is explicit; no anonymous access.
do $$ declare r record; begin
 for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='public' and p.proname like 'security_%') or (n.nspname='app' and p.proname in ('guard_access','pass_inside','block_guard_membership','sync_guard_phone')) loop
 execute format('revoke all on function %s from public, anon, authenticated',r.sig);
 if r.sig::text like 'security_%' or r.sig::text like 'public.security_%' then execute format('grant execute on function %s to authenticated',r.sig); end if;
 end loop;
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then alter publication supabase_realtime add table public.visitor_passes,public.visitor_access_logs,public.security_guards,public.compound_gates; end if;
end $$;
