-- خدمات ما بعد البيع (1/3): الجداول والوصول والإعداد الافتراضي. إضافة فقط، ولا يُعدّل جدول قائم إلا قيد أنواع الإشعارات.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('finance','reservation','project','support','announcement','service'));

-- ===== الفئات وأنواع الأعطال =====
create table public.service_categories (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{2,40}$'), name_ar text not null check (char_length(name_ar) between 2 and 80), description_ar text not null default '', icon text not null default 'wrench',
  kind text not null default 'maintenance' check (kind in ('maintenance','service','permit','vehicle','complaint','emergency')),
  scope text not null default 'unit' check (scope in ('unit','common')),
  -- warranty: ضمان أو عرض تكلفة، free: على نفقة الإدارة، paid: مدفوعة دائماً بعرض تكلفة
  billing text not null default 'warranty' check (billing in ('warranty','free','paid')),
  response_hours int not null default 24 check (response_hours between 1 and 720), resolve_hours int not null default 120 check (resolve_hours between 1 and 4320),
  is_active boolean not null default true, sort int not null default 0, updated_at timestamptz not null default now(), unique (project_id, key)
);
create table public.service_issue_types (
  id uuid primary key default gen_random_uuid(), category_id uuid not null references public.service_categories(id) on delete cascade,
  name_ar text not null check (char_length(name_ar) between 2 and 80), is_active boolean not null default true, sort int not null default 0, unique (category_id, name_ar)
);

-- ===== السكان: المالك من العقد، وغيره يضيفه الموظف =====
create table public.property_residents (
  property_id uuid not null references public.properties(id) on delete restrict, user_id uuid not null references public.profiles(id) on delete cascade,
  relation text not null check (relation in ('family','tenant')), pays_utilities boolean not null default false, since date not null default current_date, is_active boolean not null default true,
  added_by uuid not null, created_at timestamptz not null default now(), primary key (property_id, user_id)
);
create index property_residents_user_idx on public.property_residents(user_id) where is_active;
create unique index one_utility_payer on public.property_residents(property_id) where is_active and pays_utilities;

-- ===== الضمان =====
create table public.warranty_policies (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), name text not null check (char_length(name) between 3 and 120), months int not null check (months between 1 and 240),
  terms text not null default '', is_active boolean not null default true, created_at timestamptz not null default now(), unique (project_id, name)
);
create table public.warranty_policy_items (
  policy_id uuid not null references public.warranty_policies(id) on delete cascade, issue_type_id uuid not null references public.service_issue_types(id) on delete cascade, covered boolean not null,
  months int check (months between 1 and 240), primary key (policy_id, issue_type_id)
);
-- نسخة ثابتة من الشروط يوم الاستلام: تعديل السياسة لاحقاً لا يغيّر ضماناً صدر
create table public.property_warranties (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('W'), project_id uuid not null references public.projects(id), property_id uuid not null references public.properties(id) on delete restrict,
  contract_id uuid references public.contracts(id), policy_id uuid references public.warranty_policies(id), policy_name text not null, handover_date date not null, starts_on date not null, ends_on date not null, terms text not null, coverage jsonb not null,
  document_id uuid references public.documents(id), status text not null default 'active' check (status in ('active','void')), void_reason text, created_by uuid not null, created_at timestamptz not null default now(), check (ends_on > starts_on)
);
create unique index one_active_warranty on public.property_warranties(property_id) where status = 'active';

-- ===== الفرق والفنيون =====
create table public.service_teams (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), name text not null check (char_length(name) between 2 and 80), phone text, is_external boolean not null default false, is_active boolean not null default true, created_at timestamptz not null default now(), unique (project_id, name)
);
create table public.service_team_categories (team_id uuid not null references public.service_teams(id) on delete cascade, category_id uuid not null references public.service_categories(id) on delete cascade, primary key (team_id, category_id));
create table public.service_technicians (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), team_id uuid references public.service_teams(id), user_id uuid references public.profiles(id),
  full_name text not null check (char_length(full_name) between 3 and 120), phone text, specialty text not null default '', is_active boolean not null default true, created_at timestamptz not null default now()
);
create unique index technician_user_idx on public.service_technicians(project_id, user_id) where user_id is not null;
create index technicians_team_idx on public.service_technicians(team_id);

-- ===== الطلبات =====
create table public.service_requests (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('M'), project_id uuid not null references public.projects(id), property_id uuid not null references public.properties(id) on delete restrict,
  category_id uuid not null references public.service_categories(id) on delete restrict, issue_type_id uuid references public.service_issue_types(id) on delete restrict, kind text not null,
  requester_id uuid not null references public.profiles(id) on delete restrict, contact_name text not null, contact_phone text,
  location text not null default '' check (char_length(location) <= 200), description text not null check (char_length(description) between 5 and 4000),
  priority text not null default 'normal' check (priority in ('low','normal','high','emergency')), preferred_at timestamptz,
  stage text not null default 'received' check (stage in ('received','under_review','visit_scheduled','diagnosed','coverage_decided','team_assigned','in_progress','completed','awaiting_confirmation','closed','rejected','cancelled')),
  coverage text check (coverage in ('warranty','out_of_warranty','free')), coverage_note text, warranty_id uuid references public.property_warranties(id),
  diagnosis text, resolution text, team_id uuid references public.service_teams(id), technician_id uuid references public.service_technicians(id),
  first_response_at timestamptz, completed_at timestamptz, closed_at timestamptz, close_reason text, reopened_count int not null default 0,
  rating int check (rating between 1 and 5), rating_comment text check (char_length(rating_comment) <= 1000), rated_at timestamptz,
  idempotency_key uuid not null, is_demo boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (requester_id, idempotency_key)
);
create index service_requests_project_idx on public.service_requests(project_id, stage, created_at desc);
create index service_requests_property_idx on public.service_requests(property_id, created_at desc);
create index service_requests_requester_idx on public.service_requests(requester_id, created_at desc);
create index service_requests_technician_idx on public.service_requests(technician_id) where technician_id is not null;
create index service_requests_team_idx on public.service_requests(team_id) where team_id is not null;
create index service_requests_category_idx on public.service_requests(category_id);
create table public.service_events (
  id bigint generated always as identity primary key, request_id uuid not null references public.service_requests(id) on delete restrict, stage text not null, note text, is_internal boolean not null default false, actor_id uuid, created_at timestamptz not null default clock_timestamp()
);
create index service_events_idx on public.service_events(request_id, id);
create trigger service_events_immutable before update or delete on public.service_events for each row execute function app.block_mutation();
create table public.service_comments (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references public.service_requests(id) on delete restrict, author_id uuid not null references public.profiles(id), is_staff boolean not null, is_internal boolean not null default false,
  body text not null check (char_length(body) between 1 and 4000), created_at timestamptz not null default now()
);
create index service_comments_idx on public.service_comments(request_id, created_at);
create table public.service_attachments (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references public.service_requests(id) on delete restrict, phase text not null check (phase in ('report','inspection','before','after')),
  storage_path text not null unique, mime text not null, size_bytes bigint not null, uploaded_by uuid not null, created_at timestamptz not null default now()
);
create index service_attachments_idx on public.service_attachments(request_id);
create table public.service_visits (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references public.service_requests(id) on delete restrict, project_id uuid not null references public.projects(id), kind text not null check (kind in ('inspection','repair')),
  scheduled_at timestamptz not null, minutes int not null default 60 check (minutes between 15 and 600), technician_id uuid references public.service_technicians(id), status text not null default 'scheduled' check (status in ('scheduled','done','missed','cancelled')),
  report text, created_by uuid not null, created_at timestamptz not null default now(), finished_at timestamptz
);
create index service_visits_idx on public.service_visits(project_id, scheduled_at); create index service_visits_request_idx on public.service_visits(request_id); create index service_visits_technician_idx on public.service_visits(technician_id, scheduled_at) where status = 'scheduled';
-- تكاليف فعلية داخلية: لا يراها الساكن. ما يخصه هو عرض التكلفة، وأسماء القطع عبر service_parts_used
create table public.service_costs (
  id uuid primary key default gen_random_uuid(), request_id uuid not null references public.service_requests(id) on delete restrict, kind text not null check (kind in ('labor','part','other')), description text not null check (char_length(description) between 2 and 200),
  quantity numeric(10,2) not null default 1 check (quantity > 0), unit_cost bigint not null check (unit_cost >= 0), total bigint not null generated always as (round(quantity * unit_cost)::bigint) stored, created_by uuid not null, created_at timestamptz not null default now()
);
create index service_costs_idx on public.service_costs(request_id);
create table public.service_quotes (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('Q'), request_id uuid not null references public.service_requests(id) on delete restrict, project_id uuid not null references public.projects(id), customer_id uuid not null references public.profiles(id),
  labor bigint not null check (labor >= 0), parts bigint not null check (parts >= 0), amount bigint not null generated always as (labor + parts) stored check (amount > 0), currency char(3) not null, note text not null default '', valid_until date not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','superseded','expired')), decision_note text, decided_by uuid, decided_at timestamptz, created_by uuid not null, created_at timestamptz not null default now()
);
create index service_quotes_request_idx on public.service_quotes(request_id); create index service_quotes_customer_idx on public.service_quotes(customer_id);
create unique index one_live_quote on public.service_quotes(request_id) where status in ('pending','approved');

-- ===== الزوار والمركبات =====
create table public.visitor_passes (
  id uuid primary key default gen_random_uuid(), code text not null unique, project_id uuid not null references public.projects(id), property_id uuid not null references public.properties(id), requester_id uuid not null references public.profiles(id),
  visitor_name text not null check (char_length(visitor_name) between 3 and 120), visitors int not null default 1 check (visitors between 1 and 50), plate text check (char_length(plate) <= 30), valid_from timestamptz not null, valid_to timestamptz not null, note text check (char_length(note) <= 500),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled','used')), decision_note text, decided_by uuid, used_at timestamptz, created_at timestamptz not null default now(), check (valid_to > valid_from and valid_to <= valid_from + interval '30 days')
);
create index visitor_passes_project_idx on public.visitor_passes(project_id, valid_from desc); create index visitor_passes_requester_idx on public.visitor_passes(requester_id);
create table public.resident_vehicles (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), property_id uuid not null references public.properties(id), owner_id uuid not null references public.profiles(id), plate text not null check (char_length(plate) between 3 and 30), description text not null default '' check (char_length(description) <= 120),
  parking_spot text check (char_length(parking_spot) <= 40), status text not null default 'pending' check (status in ('pending','approved','rejected','removed')), decision_note text, created_at timestamptz not null default now()
);
create unique index one_live_plate on public.resident_vehicles(project_id, plate) where status in ('pending','approved'); create index vehicles_owner_idx on public.resident_vehicles(owner_id);

-- ===== العدادات والفواتير =====
create table public.utility_meters (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), property_id uuid not null references public.properties(id) on delete restrict, kind text not null check (kind in ('electricity','water')), number text not null check (char_length(number) between 2 and 40),
  initial_reading numeric(14,2) not null default 0 check (initial_reading >= 0), is_active boolean not null default true, created_at timestamptz not null default now(), unique (project_id, kind, number)
);
create unique index one_active_meter on public.utility_meters(property_id, kind) where is_active;
create table public.utility_tariffs (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), kind text not null check (kind in ('electricity','water')), unit_price numeric(12,2) not null check (unit_price >= 0), fixed_fee bigint not null default 0 check (fixed_fee >= 0), effective_from date not null, created_by uuid, unique (project_id, kind, effective_from)
);
create table public.utility_readings (
  id uuid primary key default gen_random_uuid(), meter_id uuid not null references public.utility_meters(id) on delete restrict, period date not null check (extract(day from period) = 1), previous numeric(14,2) not null, current numeric(14,2) not null, consumption numeric(14,2) not null generated always as (current - previous) stored,
  read_on date not null, created_by uuid not null, created_at timestamptz not null default now(), unique (meter_id, period), check (current >= previous)
);
create table public.utility_bills (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('U'), project_id uuid not null references public.projects(id), property_id uuid not null references public.properties(id), meter_id uuid not null references public.utility_meters(id), reading_id uuid not null references public.utility_readings(id), customer_id uuid not null references public.profiles(id),
  period date not null, unit_price numeric(12,2) not null, fixed_fee bigint not null, amount bigint not null check (amount >= 0), currency char(3) not null, due_date date not null, voided_at timestamptz, void_reason text, created_by uuid not null, created_at timestamptz not null default now()
);
create unique index one_live_bill on public.utility_bills(reading_id) where voided_at is null; create index utility_bills_property_idx on public.utility_bills(property_id, period desc); create index utility_bills_customer_idx on public.utility_bills(customer_id);
create table public.service_payments (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('SP'), project_id uuid not null references public.projects(id), customer_id uuid not null references public.profiles(id), quote_id uuid references public.service_quotes(id), bill_id uuid references public.utility_bills(id),
  amount bigint not null check (amount > 0), currency char(3) not null, method text not null check (method in ('cash','check','bank_transfer')), external_ref text, note text, status text not null default 'pending' check (status in ('pending','confirmed','rejected')), decision_note text,
  created_by uuid not null, decided_by uuid, decided_at timestamptz, idempotency_key uuid not null unique, created_at timestamptz not null default now(), check (num_nonnulls(quote_id, bill_id) = 1)
);
create index service_payments_quote_idx on public.service_payments(quote_id) where quote_id is not null; create index service_payments_bill_idx on public.service_payments(bill_id) where bill_id is not null; create index service_payments_project_idx on public.service_payments(project_id, created_at desc);
create table public.maintenance_notices (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), category_id uuid references public.service_categories(id), block_id uuid references public.blocks(id), title text not null check (char_length(title) between 3 and 120), body text not null default '' check (char_length(body) <= 1000),
  starts_at timestamptz not null, ends_at timestamptz not null, status text not null default 'published' check (status in ('published','cancelled')), recipients int not null default 0, created_by uuid not null, created_at timestamptz not null default now(), check (ends_at > starts_at)
);
create index maintenance_notices_idx on public.maintenance_notices(project_id, ends_at desc);

-- ===== الصلاحيات =====
insert into public.permissions(key, resource, action, name_ar) select k, split_part(k,'.',1), split_part(k,'.',2), n from (values
 ('services.read','عرض طلبات الخدمة'),('services.manage','إدارة طلبات الخدمة والمواعيد'),('services.execute','تنفيذ المهام المكلّف بها (فني)'),('services.quote','تحديد تكلفة الإصلاح'),('services.catalog','إدارة الخدمات والفرق'),('services.reports','تقارير الخدمات وتصديرها'),
 ('warranty.manage','إدارة الضمان والسكان'),('utilities.read','عرض العدادات والفواتير'),('utilities.manage','إدارة العدادات والفواتير')) v(k,n);
insert into public.roles(key, name_ar, description_ar, rank) values ('services_manager','مدير خدمات ما بعد البيع','الصيانة والضمان والعدادات وخدمة السكان',55),('technician','فني صيانة','المهام المكلّف بها هو أو فريقه فقط',15);
insert into public.role_permissions select r, p from (values
 ('general_manager', array['services.read','services.manage','services.execute','services.quote','services.catalog','services.reports','warranty.manage','utilities.read','utilities.manage']),
 ('operations_manager', array['services.read','services.manage','services.quote','services.catalog','services.reports','warranty.manage','utilities.read','utilities.manage']),
 ('services_manager', array['dashboard.read','properties.read','customers.read','services.read','services.manage','services.quote','services.catalog','services.reports','warranty.manage','utilities.read','utilities.manage','tickets.read','tickets.manage']),
 ('support', array['services.read','services.manage']), ('accountant', array['services.read','services.reports','utilities.read','utilities.manage']), ('auditor', array['services.read','services.reports','utilities.read']), ('technician', array['services.execute'])) x(r, ps), unnest(ps) p on conflict do nothing;

-- ===== دوال الوصول =====
create function app.my_owned_properties() returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(property_id),'{}') from public.contracts where customer_id = (select auth.uid()) and status in ('active','completed') $$;
create function app.my_properties() returns uuid[] language sql stable security definer set search_path = '' as $$
  select app.my_owned_properties() || coalesce((select array_agg(property_id) from public.property_residents where user_id = (select auth.uid()) and is_active),'{}') $$;
create function app.is_resident(p_property uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.contracts where property_id = p_property and customer_id = p_user and status in ('active','completed')) or exists (select 1 from public.property_residents where property_id = p_property and user_id = p_user and is_active) $$;
-- بداية علاقة المستخدم الحالي بالعقار: لا يرى فواتير من سكنه قبله
create function app.my_since(p_property uuid) returns date language sql stable security definer set search_path = '' as $$
  select min(d) from (
    select least(c.activated_at::date, (select w.handover_date from public.property_warranties w where w.contract_id = c.id and w.status = 'active')) d from public.contracts c where c.property_id = p_property and c.customer_id = (select auth.uid()) and c.status in ('active','completed')
    union all select since from public.property_residents where property_id = p_property and user_id = (select auth.uid()) and is_active) x $$;
create function app.my_technicians() returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id),'{}') from public.service_technicians where user_id = (select auth.uid()) and is_active and project_id = any(app.projects_with('services.execute')) $$;
create function app.my_service_teams() returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct team_id),'{}') from public.service_technicians where user_id = (select auth.uid()) and is_active and team_id is not null and project_id = any(app.projects_with('services.execute')) $$;
-- خدمة أُوقفت لاحقاً يبقى اسمها ظاهراً لمن له طلب سابق فيها
create function app.my_service_categories() returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct category_id),'{}') from public.service_requests where requester_id = (select auth.uid()) or property_id = any(app.my_owned_properties()) $$;
create function app.services_enabled(p_project uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from public.feature_flags where project_id = p_project and key = 'resident_services'), false) $$;
-- دور المستخدم الحالي في طلب بعينه: staff (إدارة)، technician، resident، أو null
create function app.request_role(r public.service_requests) returns text language sql stable security definer set search_path = '' as $$
  select case when app.has_perm(r.project_id,'services.read') then 'staff'
    when r.technician_id = any(app.my_technicians()) or r.team_id = any(app.my_service_teams()) then 'technician'
    when r.requester_id = auth.uid() or (r.kind in ('maintenance','emergency') and r.property_id = any(app.my_owned_properties())) then 'resident' end $$;
create function app.charge_paid(p_quote uuid, p_bill uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount),0)::bigint from public.service_payments where status = 'confirmed' and (quote_id = p_quote or bill_id = p_bill) $$;

grant execute on function app.my_owned_properties(), app.my_properties(), app.my_since(uuid), app.my_technicians(), app.my_service_teams(), app.charge_paid(uuid,uuid) to authenticated;
grant execute on function app.my_service_categories() to anon, authenticated;

-- ===== RLS =====
do $$ declare t text; begin
  foreach t in array array['service_categories','service_issue_types','property_residents','warranty_policies','warranty_policy_items','property_warranties','service_teams','service_team_categories','service_technicians','service_requests','service_events','service_comments','service_attachments','service_visits','service_costs','service_quotes','visitor_passes','resident_vehicles','utility_meters','utility_tariffs','utility_readings','utility_bills','service_payments','maintenance_notices'] loop
    execute format('alter table public.%I enable row level security', t); execute format('revoke all on public.%I from anon, authenticated', t); execute format('grant select on public.%I to authenticated, service_role', t);
  end loop; end $$;
grant select on public.service_categories, public.service_issue_types to anon;
create policy service_categories_read on public.service_categories for select to anon, authenticated using ((is_active and project_id = any((select app.published_projects())::uuid[])) or project_id = any((select app.projects_with('services.read'))::uuid[]) or project_id = any((select app.projects_with('services.execute'))::uuid[])
  or id = any((select app.my_service_categories())::uuid[]));
create policy service_issue_types_read on public.service_issue_types for select to anon, authenticated using (exists (select 1 from public.service_categories c where c.id = category_id));
create policy properties_resident on public.properties for select to authenticated using (id = any((select app.my_properties())::uuid[]));
create policy property_residents_read on public.property_residents for select to authenticated using (user_id = (select auth.uid()) or property_id = any((select app.my_owned_properties())::uuid[]) or exists (select 1 from public.properties p where p.id = property_id and p.project_id = any((select app.projects_with('warranty.manage'))::uuid[])));
create policy warranty_policies_read on public.warranty_policies for select to authenticated using (project_id = any((select app.projects_with('services.read'))::uuid[]));
create policy warranty_policy_items_read on public.warranty_policy_items for select to authenticated using (exists (select 1 from public.warranty_policies p where p.id = policy_id));
create policy property_warranties_read on public.property_warranties for select to authenticated using (project_id = any((select app.projects_with('services.read'))::uuid[]) or (status = 'active' and property_id = any((select app.my_owned_properties())::uuid[])));
create policy service_teams_read on public.service_teams for select to authenticated using (project_id = any((select app.projects_with('services.read'))::uuid[]) or id = any((select app.my_service_teams())::uuid[]));
create policy service_team_categories_read on public.service_team_categories for select to authenticated using (exists (select 1 from public.service_teams t where t.id = team_id));
create policy service_technicians_read on public.service_technicians for select to authenticated using (project_id = any((select app.projects_with('services.read'))::uuid[]) or user_id = (select auth.uid()) or team_id = any((select app.my_service_teams())::uuid[]));
create policy service_requests_read on public.service_requests for select to authenticated using (requester_id = (select auth.uid()) or project_id = any((select app.projects_with('services.read'))::uuid[])
  or (kind in ('maintenance','emergency') and property_id = any((select app.my_owned_properties())::uuid[])) or technician_id = any((select app.my_technicians())::uuid[]) or team_id = any((select app.my_service_teams())::uuid[]));
create policy service_events_read on public.service_events for select to authenticated using (exists (select 1 from public.service_requests r where r.id = request_id and (not is_internal or r.project_id = any((select app.projects_with('services.read'))::uuid[]) or r.project_id = any((select app.projects_with('services.execute'))::uuid[]))));
create policy service_comments_read on public.service_comments for select to authenticated using (exists (select 1 from public.service_requests r where r.id = request_id and (not is_internal or r.project_id = any((select app.projects_with('services.read'))::uuid[]) or r.project_id = any((select app.projects_with('services.execute'))::uuid[]))));
create policy service_attachments_read on public.service_attachments for select to authenticated using (exists (select 1 from public.service_requests r where r.id = request_id));
create policy service_visits_read on public.service_visits for select to authenticated using (exists (select 1 from public.service_requests r where r.id = request_id));
create policy service_costs_read on public.service_costs for select to authenticated using (exists (select 1 from public.service_requests r where r.id = request_id and (r.project_id = any((select app.projects_with('services.read'))::uuid[]) or r.project_id = any((select app.projects_with('services.execute'))::uuid[]))));
create policy service_quotes_read on public.service_quotes for select to authenticated using (customer_id = (select auth.uid()) or project_id = any((select app.projects_with('services.read'))::uuid[]) or exists (select 1 from public.service_requests r where r.id = request_id and r.property_id = any((select app.my_owned_properties())::uuid[]) and r.kind in ('maintenance','emergency')));
create policy visitor_passes_read on public.visitor_passes for select to authenticated using (requester_id = (select auth.uid()) or project_id = any((select app.projects_with('services.read'))::uuid[]));
create policy resident_vehicles_read on public.resident_vehicles for select to authenticated using (owner_id = (select auth.uid()) or project_id = any((select app.projects_with('services.read'))::uuid[]));
create policy utility_meters_read on public.utility_meters for select to authenticated using (project_id = any((select app.projects_with('utilities.read'))::uuid[]) or (is_active and property_id = any((select app.my_properties())::uuid[])));
create policy utility_tariffs_read on public.utility_tariffs for select to authenticated using (project_id = any((select app.projects_with('utilities.read'))::uuid[]));
create policy utility_readings_read on public.utility_readings for select to authenticated using (exists (select 1 from public.utility_meters m where m.id = meter_id and (m.project_id = any((select app.projects_with('utilities.read'))::uuid[]) or period >= date_trunc('month', app.my_since(m.property_id))::date)));
create policy utility_bills_read on public.utility_bills for select to authenticated using (customer_id = (select auth.uid()) or project_id = any((select app.projects_with('utilities.read'))::uuid[]) or (property_id = any((select app.my_properties())::uuid[]) and period >= date_trunc('month', app.my_since(property_id))::date));
create policy service_payments_read on public.service_payments for select to authenticated using (customer_id = (select auth.uid()) or project_id = any((select app.projects_with('payments.read'))::uuid[]) or (bill_id is not null and project_id = any((select app.projects_with('utilities.read'))::uuid[])) or (quote_id is not null and project_id = any((select app.projects_with('services.quote'))::uuid[])));
create policy maintenance_notices_read on public.maintenance_notices for select to authenticated using (project_id = any((select app.projects_with('services.read'))::uuid[]) or (status = 'published' and exists (select 1 from public.properties p where p.id = any((select app.my_properties())::uuid[]) and p.project_id = maintenance_notices.project_id and (maintenance_notices.block_id is null or p.block_id = maintenance_notices.block_id))));

-- الإعدادات العامة لمشروع غير منشور لا تظهر إلا لموظفيه (تشديد: كل مشروع جديد صار يحمل إعدادات افتراضية)
drop policy settings_read on public.app_settings;
create policy settings_read on public.app_settings for select to anon, authenticated using ((is_public and (project_id = any((select app.published_projects())::uuid[]) or project_id = any((select app.projects_with('properties.read'))::uuid[]))) or project_id = any((select app.projects_with('settings.manage'))::uuid[]));

-- ===== التخزين: حاوية خاصة للصور والفيديو =====
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values ('services','services',false,52428800,array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm','application/pdf']) on conflict (id) do nothing;
create policy services_upload on storage.objects for insert to authenticated with check (bucket_id = 'services' and split_part(name,'/',1) = (select auth.uid())::text);

-- ===== إعداد افتراضي لكل مشروع: الخدمات العشرون وأعطالها. كلها قابلة للتعديل من اللوحة =====
create function app.setup_services(p_project uuid) returns void language plpgsql security definer set search_path = '' as $$
declare x record; c uuid; n text; i int;
begin
  insert into public.app_settings(project_id, key, value, is_public, label_ar) select p_project, k, v::jsonb, p, l from (values
    ('services.auto_close_days','7',true,'إغلاق الطلب تلقائياً إن لم يؤكد الساكن (يوم)'),('services.quote_valid_days','7',false,'صلاحية عرض تكلفة الإصلاح (يوم)'),('services.max_per_hour','10',false,'أقصى طلبات خدمة للساكن في الساعة'),
    ('services.visitor_auto_approve','false',false,'الموافقة التلقائية على تصاريح الزوار'),('utilities.due_days','14',false,'مهلة تسديد فاتورة الخدمات (يوم)'),('contact.emergency','""',true,'هاتف طوارئ المجمع')) s(k,v,p,l) on conflict do nothing;
  for x in select * from (values
    (1,'electricity','صيانة الكهرباء','zap','maintenance','unit','warranty',24,72,'انقطاع الكهرباء|تماس أو شرارة|عطل مفتاح أو مقبس|عطل لوحة التوزيع|عطل إنارة داخلية'),
    (2,'plumbing','صيانة المياه والسباكة','droplets','maintenance','unit','warranty',24,72,'تسرب مياه|انقطاع المياه|ضعف الضغط|عطل حنفية أو خلاط|عطل السخان'),
    (3,'sewage','الصرف الصحي','waves','maintenance','unit','warranty',12,48,'انسداد|طفح|رائحة كريهة|تسرب من أنابيب الصرف'),
    (4,'hvac','صيانة التكييف والتبريد','snowflake','maintenance','unit','warranty',24,96,'لا يبرّد|تسرب ماء|صوت غير طبيعي|لا يعمل'),
    (5,'doors_windows','صيانة الأبواب والنوافذ','door-open','maintenance','unit','warranty',48,168,'عطل قفل|صعوبة فتح أو إغلاق|كسر زجاج|تسرب هواء أو ماء'),
    (6,'elevators','صيانة المصاعد','arrow-up-down','maintenance','common','free',4,48,'متوقف|شخص عالق|صوت أو اهتزاز|عطل أبواب المصعد'),
    (7,'cracks_moisture','معالجة التشققات والرطوبة','brick-wall','maintenance','unit','warranty',48,240,'تشقق جدار|تشقق سقف|رطوبة|تقشر الطلاء|هبوط أرضية'),
    (8,'infrastructure','صيانة البنية التحتية','construction','maintenance','common','free',24,168,'شبكة المياه الرئيسية|شبكة الكهرباء الرئيسية|شبكة الصرف الرئيسية|غطاء منهول'),
    (9,'roads','صيانة الشوارع والأرصفة','route','maintenance','common','free',48,336,'حفرة|هبوط في الشارع|رصيف مكسور|تجمع مياه'),
    (10,'street_lighting','الإنارة الخارجية','lamp','maintenance','common','free',24,96,'عمود لا يعمل|إنارة متقطعة|عمود متضرر'),
    (11,'gardens','صيانة الحدائق والمساحات الخضراء','trees','maintenance','common','free',48,168,'سقي|تقليم|شجرة مائلة أو ساقطة|ألعاب أطفال متضررة'),
    (12,'cleaning','النظافة وجمع النفايات','trash-2','service','common','free',12,48,'نفايات لم تُجمع|حاوية ممتلئة أو متضررة|أنقاض بناء|تنظيف شارع'),
    (13,'pest_control','مكافحة الحشرات','bug','service','unit','paid',48,120,'صراصير|نمل|قوارض|بعوض|أخرى'),
    (14,'telecom','خدمات الإنترنت والاتصالات','wifi','service','unit','paid',24,96,'انقطاع الإنترنت|بطء الإنترنت|تمديد جديد|عطل هاتف'),
    (15,'generators','صيانة المولدات الكهربائية','fuel','maintenance','common','free',4,48,'المولد متوقف|تذبذب الفولتية|ضوضاء أو دخان'),
    (16,'security','الأمن والحراسة','shield','service','common','free',2,24,'حركة مشبوهة|إزعاج|كاميرا أو بوابة لا تعمل|طلب دورية'),
    (17,'visitor_passes','تصاريح دخول الزوار','id-card','permit','unit','free',12,24,''),
    (18,'vehicles','إدارة المواقف والمركبات','car','vehicle','unit','free',24,72,''),
    (19,'complaints','الشكاوى والمقترحات','message-square','complaint','common','free',24,120,'شكوى|مقترح'),
    (20,'emergency','البلاغات الطارئة','siren','emergency','common','free',1,12,'حريق|تماس كهربائي خطر|غرق أو تسرب كبير|رائحة غاز|شخص عالق في المصعد|حالة أخرى')) v(sort,key,name_ar,icon,kind,scope,billing,rh,sh,issues) loop
    insert into public.service_categories(project_id, key, name_ar, icon, kind, scope, billing, response_hours, resolve_hours, sort) values (p_project, x.key, x.name_ar, x.icon, x.kind, x.scope, x.billing, x.rh, x.sh, x.sort) on conflict (project_id, key) do nothing returning id into c;
    if c is not null and x.issues <> '' then i := 0; foreach n in array string_to_array(x.issues,'|') loop i := i + 1; insert into public.service_issue_types(category_id, name_ar, sort) values (c, n, i); end loop; end if; c := null;
  end loop;
end $$;
create function app.on_project_created() returns trigger language plpgsql security definer set search_path = '' as $$ begin perform app.setup_services(new.id); return new; end $$;
create trigger on_project_created after insert on public.projects for each row execute function app.on_project_created();
select app.setup_services(id) from public.projects;
insert into public.feature_flags(project_id, key, enabled, label_ar) select id, 'resident_services', true, 'خدمات السكان والصيانة' from public.projects on conflict (project_id, key) do update set enabled = true;
do $$ begin if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then alter publication supabase_realtime add table public.service_requests; end if; end $$;
