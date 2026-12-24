-- الأمن والزوار والبوابات: الجداول والصلاحيات. الحارس لا يقرأ أي جدول مباشرة؛ كل ما يصله يمر بدوال guard_*.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('finance','reservation','project','support','announcement','service','security'));

create table public.compound_gates (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
  name text not null check (char_length(name) between 2 and 80), number int not null check (number between 1 and 999),
  kind text not null default 'main' check (kind in ('main','secondary','service')), is_open boolean not null default true,
  lng double precision check (lng between -180 and 180), lat double precision check (lat between -90 and 90),
  opens_at time, closes_at time, note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(), unique (project_id, number), check ((opens_at is null) = (closes_at is null))
);
create table public.security_guards (
  id uuid primary key references public.profiles(id) on delete restrict, project_id uuid not null references public.projects(id),
  full_name text not null check (char_length(full_name) between 3 and 120), phone text not null, employee_no text not null check (char_length(employee_no) between 1 and 30),
  photo_path text, shift_type text not null check (shift_type in ('morning','evening','night','custom')), shift_start time not null, shift_end time not null,
  is_active boolean not null default true, admin_notes text not null default '' check (char_length(admin_notes) <= 1000),
  sessions_revoked_at timestamptz, last_login_at timestamptz, created_by uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (project_id, employee_no)
);
create table public.guard_gate_assignments (
  id uuid primary key default gen_random_uuid(), guard_id uuid not null references public.security_guards(id), gate_id uuid not null references public.compound_gates(id),
  assigned_by uuid not null, from_at timestamptz not null default now(), to_at timestamptz
);
create unique index one_current_gate on public.guard_gate_assignments(guard_id) where to_at is null;
create index guard_assignments_gate_idx on public.guard_gate_assignments(gate_id) where to_at is null;
create table public.guard_shifts (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), guard_id uuid not null references public.security_guards(id), gate_id uuid not null references public.compound_gates(id),
  started_at timestamptz not null default now(), ended_at timestamptz, handover_note text check (char_length(handover_note) <= 1000), end_reason text check (end_reason in ('guard','auto','admin'))
);
create unique index one_open_shift on public.guard_shifts(guard_id) where ended_at is null;
create index guard_shifts_project_idx on public.guard_shifts(project_id, started_at desc);
create table public.visitor_policies (
  project_id uuid primary key references public.projects(id) on delete cascade,
  max_valid_hours int not null default 72 check (max_valid_hours between 1 and 720), max_recurring_days int not null default 30 check (max_recurring_days between 1 and 90),
  allow_multi_entry boolean not null default true, review_above_persons int not null default 10 check (review_above_persons between 1 and 50),
  review_all boolean not null default false, approval_minutes int not null default 10 check (approval_minutes between 2 and 120),
  enforce_shift_hours boolean not null default true, shift_grace_minutes int not null default 30 check (shift_grace_minutes between 0 and 180),
  max_passes_per_day int not null default 30 check (max_passes_per_day between 1 and 500),
  updated_by uuid, updated_at timestamptz not null default now()
);
create table public.visitor_profiles (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), phone text not null, full_name text not null,
  is_blocked boolean not null default false, block_reason text, last_visit_at timestamptz, visits int not null default 0, created_at timestamptz not null default now(), unique (project_id, phone)
);

-- التصاريح القائمة تبقى؛ تُضاف إليها خانات البوابة والنوع وعدد مرات الدخول
alter table public.visitor_passes drop constraint visitor_passes_visitor_name_check;
alter table public.visitor_passes add constraint visitor_passes_visitor_name_check check (char_length(visitor_name) between 2 and 120);
alter table public.visitor_passes
  add column visitor_phone text check (char_length(visitor_phone) <= 20),
  add column visit_type text not null default 'family' check (visit_type in ('family','friends','delivery','maintenance','domestic','driver','group','recurring')),
  add column gate_id uuid references public.compound_gates(id),
  add column max_uses int default 1 check (max_uses between 1 and 1000), -- null = غير محدود داخل المدة
  add column uses_count int not null default 0,
  add column visitor_id uuid references public.visitor_profiles(id),
  add column closed_notified_at timestamptz;
update public.visitor_passes set uses_count = 1 where status = 'used';
create index visitor_passes_live_idx on public.visitor_passes(project_id, valid_to) where status in ('pending','approved');

-- رمز QR العشوائي. لا يقرؤه إلا صاحب التصريح.
create table public.visitor_pass_tokens (
  pass_id uuid primary key references public.visitor_passes(id) on delete cascade, requester_id uuid not null references public.profiles(id),
  token text not null unique default encode(extensions.gen_random_bytes(16),'hex'), created_at timestamptz not null default now()
);
insert into public.visitor_pass_tokens(pass_id, requester_id) select id, requester_id from public.visitor_passes;

create table public.visitor_approval_requests (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('W'), project_id uuid not null references public.projects(id),
  gate_id uuid not null references public.compound_gates(id), guard_id uuid not null references public.security_guards(id), property_id uuid not null references public.properties(id),
  visitor_name text not null check (char_length(visitor_name) between 2 and 120), visitor_phone text check (char_length(visitor_phone) <= 20),
  visitors int not null default 1 check (visitors between 1 and 50), plate text check (char_length(plate) <= 30), reason text not null check (char_length(reason) between 2 and 300),
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired','used','cancelled')),
  expires_at timestamptz not null, decided_by uuid, decided_at timestamptz, decision_note text, created_at timestamptz not null default now()
);
create index approvals_property_idx on public.visitor_approval_requests(property_id, created_at desc);
create index approvals_gate_idx on public.visitor_approval_requests(gate_id, created_at desc);
create index approvals_pending_idx on public.visitor_approval_requests(expires_at) where status = 'pending';

-- سجل الدخول والخروج والرفض. لا يُعدل ولا يُحذف.
create table public.visitor_access_logs (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), gate_id uuid not null references public.compound_gates(id),
  guard_id uuid references public.security_guards(id), shift_id uuid references public.guard_shifts(id),
  direction text not null check (direction in ('in','out','denied')), pass_id uuid references public.visitor_passes(id), approval_id uuid references public.visitor_approval_requests(id),
  property_id uuid references public.properties(id), entry_id uuid references public.visitor_access_logs(id),
  visitor_name text not null default '', visitors int not null default 1, plate text, visit_type text, deny_reason text, at timestamptz not null default now(),
  check ((direction = 'out') = (entry_id is not null)), check ((direction = 'denied') = (deny_reason is not null))
);
create unique index one_exit_per_entry on public.visitor_access_logs(entry_id) where direction = 'out';
create unique index one_entry_per_approval on public.visitor_access_logs(approval_id) where direction = 'in';
create index access_logs_project_idx on public.visitor_access_logs(project_id, at desc);
create index access_logs_property_idx on public.visitor_access_logs(property_id, at desc);
create index access_logs_pass_idx on public.visitor_access_logs(pass_id) where pass_id is not null;
create index access_logs_gate_idx on public.visitor_access_logs(gate_id, at desc);
create trigger access_logs_immutable before update or delete on public.visitor_access_logs for each row execute function app.block_mutation();
create trigger access_logs_no_truncate before truncate on public.visitor_access_logs for each statement execute function app.block_mutation();

create table public.visitor_vehicles (
  project_id uuid not null references public.projects(id), plate text not null, last_visitor text not null default '', property_id uuid references public.properties(id),
  visits int not null default 1, first_seen timestamptz not null default now(), last_seen timestamptz not null default now(), primary key (project_id, plate)
);
create table public.security_incidents (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), gate_id uuid references public.compound_gates(id), guard_id uuid references public.security_guards(id),
  kind text not null check (kind in ('suspicious','dispute','damage','emergency','other')), note text not null check (char_length(note) between 3 and 1000),
  status text not null default 'open' check (status in ('open','resolved')), resolution text, resolved_by uuid, resolved_at timestamptz, created_at timestamptz not null default now()
);
create table public.security_notifications (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), gate_id uuid references public.compound_gates(id),
  title text not null check (char_length(title) between 3 and 100), body text not null check (char_length(body) between 3 and 500), recipients int not null default 0,
  created_by uuid not null, created_at timestamptz not null default now()
);

alter table public.property_residents add column can_invite boolean not null default true;

-- ===== الصلاحيات =====
insert into public.permissions(key, resource, action, name_ar) select k, split_part(k,'.',1), split_part(k,'.',2), n from (values
  ('security.read','عرض سجلات الأمن والزوار'),('security.manage','إدارة البوابات والتصاريح وتعليمات الأمن'),('security.guards','إنشاء حسابات الحراس وإدارتها'),('security.reports','تقارير الأمن وتصديرها')) v(k,n);
insert into public.roles(key, name_ar, description_ar, rank) values ('security_manager','مدير الأمن','الحراس والبوابات وتصاريح الزوار',55);
insert into public.role_permissions select r, p from (values
  ('general_manager', array['security.read','security.manage','security.guards','security.reports']),
  ('security_manager', array['dashboard.read','properties.read','security.read','security.manage','security.guards','security.reports']),
  ('operations_manager', array['security.read','security.manage','security.reports']), ('auditor', array['security.read','security.reports'])) x(r, ps), unnest(ps) p on conflict do nothing;

create function app.setup_security(p_project uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.visitor_policies(project_id) values (p_project) on conflict do nothing;
  insert into public.app_settings(project_id, key, value, is_public, label_ar) values
    (p_project, 'contact.security', '""', true, 'هاتف إدارة الأمن (يظهر للحراس عند نسيان كلمة المرور)'),
    (p_project, 'security.offline_instructions', '"لا تُدخل الزائر قبل التحقق من الخادم. اتصل بإدارة المجمع واتبع إجراءها المعتمد."', true, 'تعليمات الحارس عند انقطاع الاتصال') on conflict do nothing;
end $$;
select app.setup_security(id) from public.projects;
create function app.on_project_security() returns trigger language plpgsql security definer set search_path = '' as $$ begin perform app.setup_security(new.id); return new; end $$;
create trigger projects_security after insert on public.projects for each row execute function app.on_project_security();
-- حلت سياسة الزوار محل خيار «الموافقة التلقائية»
delete from public.app_settings where key = 'services.visitor_auto_approve';

-- حساب الحارس للبوابة فقط: لا حجز ولا سكن ولا دور إداري
create function app.reject_guard_account() returns trigger language plpgsql security definer set search_path = '' as $$
declare u uuid := coalesce(to_jsonb(new)->>'customer_id', to_jsonb(new)->>'user_id')::uuid;
begin if exists (select 1 from public.security_guards where id = u) then raise exception 'GUARD_ACCOUNT' using errcode='42501'; end if; return new; end $$;
create trigger reservations_no_guard before insert on public.reservations for each row execute function app.reject_guard_account();
create trigger customers_no_guard before insert on public.customers for each row execute function app.reject_guard_account();
create trigger residents_no_guard before insert or update on public.property_residents for each row execute function app.reject_guard_account();
create trigger roles_no_guard before insert on public.user_roles for each row execute function app.reject_guard_account();

-- من يحق له دعوة زوار إلى العقار: المالك، أو ساكن مصرح له
create function app.can_invite(p_property uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.contracts where property_id = p_property and customer_id = p_user and status in ('active','completed'))
      or exists (select 1 from public.property_residents where property_id = p_property and user_id = p_user and is_active and can_invite) $$;
create function app.my_invite_properties() returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id),'{}') from unnest(app.my_properties()) id where app.can_invite(id, (select auth.uid())) $$;
grant execute on function app.my_invite_properties() to authenticated;

do $$ declare t text; begin
  foreach t in array array['compound_gates','security_guards','guard_gate_assignments','guard_shifts','visitor_policies','visitor_profiles','visitor_pass_tokens','visitor_approval_requests','visitor_access_logs','visitor_vehicles','security_incidents','security_notifications'] loop
    execute format('alter table public.%I enable row level security', t); execute format('revoke all on public.%I from anon, authenticated', t); execute format('grant select on public.%I to authenticated, service_role', t);
  end loop; end $$;
create policy compound_gates_read on public.compound_gates for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]) or exists (select 1 from public.properties p where p.id = any((select app.my_properties())::uuid[]) and p.project_id = compound_gates.project_id));
create policy security_guards_read on public.security_guards for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]));
create policy guard_assignments_read on public.guard_gate_assignments for select to authenticated using (exists (select 1 from public.security_guards g where g.id = guard_id));
create policy guard_shifts_read on public.guard_shifts for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]));
create policy visitor_policies_read on public.visitor_policies for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]) or exists (select 1 from public.properties p where p.id = any((select app.my_properties())::uuid[]) and p.project_id = visitor_policies.project_id));
create policy visitor_profiles_read on public.visitor_profiles for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]));
create policy visitor_pass_tokens_own on public.visitor_pass_tokens for select to authenticated using (requester_id = (select auth.uid()));
create policy approvals_read on public.visitor_approval_requests for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]) or property_id = any((select app.my_invite_properties())::uuid[]));
create policy access_logs_read on public.visitor_access_logs for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[])
  or (direction <> 'denied' and exists (select 1 from public.visitor_passes v where v.id = pass_id and v.requester_id = (select auth.uid())))
  or (direction <> 'denied' and property_id = any((select app.my_owned_properties())::uuid[]) and at >= app.my_since(property_id)));
create policy visitor_vehicles_read on public.visitor_vehicles for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]));
create policy security_incidents_read on public.security_incidents for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]));
create policy security_notifications_read on public.security_notifications for select to authenticated using (project_id = any((select app.projects_with('security.read'))::uuid[]));
drop policy visitor_passes_read on public.visitor_passes;
create policy visitor_passes_read on public.visitor_passes for select to authenticated using (requester_id = (select auth.uid()) or property_id = any((select app.my_owned_properties())::uuid[]) or project_id = any((select app.projects_with('services.read'))::uuid[]) or project_id = any((select app.projects_with('security.read'))::uuid[]));

-- صور الحراس: حاوية خاصة، يرفعها من يدير الحراس إلى مجلده
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('guards','guards',false,5242880,array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy guards_upload on storage.objects for insert to authenticated with check (bucket_id = 'guards' and split_part(name,'/',1) = (select auth.uid())::text and cardinality((select app.projects_with('security.guards'))) > 0);

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.visitor_passes, public.visitor_approval_requests, public.visitor_access_logs;
  end if;
end $$;
