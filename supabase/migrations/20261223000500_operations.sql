-- المرحلة 3/4: الأرشيف، المحتوى، الدعم، الحملات، التحليلات، المؤشرات
create table public.document_categories (key text primary key, name_ar text not null, customer_visible boolean not null default true);
insert into public.document_categories values ('contract_final','العقد النهائي',true),('contract_preliminary','العقد الأولي',true),('plan','المخطط الهندسي',true),('technical','وثيقة فنية',true),('invoice','فاتورة',true),('internal','وثيقة داخلية',false);
create table public.documents (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), category_key text not null references public.document_categories(key),
  title text not null check (char_length(title) between 2 and 200), property_id uuid references public.properties(id), contract_id uuid references public.contracts(id), customer_id uuid references public.profiles(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected','archived')), created_by uuid not null, approved_by uuid, approved_at timestamptz, created_at timestamptz not null default now()
);
create index documents_contract_idx on public.documents(contract_id); create index documents_customer_idx on public.documents(customer_id); create index documents_project_idx on public.documents(project_id, created_at desc);
create table public.document_versions (
  id uuid primary key default gen_random_uuid(), document_id uuid not null references public.documents(id) on delete restrict, version_no int not null,
  storage_path text not null unique, mime text not null, size_bytes bigint not null, uploaded_by uuid not null, created_at timestamptz not null default now(), unique (document_id, version_no)
);
create trigger document_versions_immutable before update or delete on public.document_versions for each row execute function app.block_mutation();
create table public.document_access_logs (
  id bigint generated always as identity primary key, project_id uuid, user_id uuid not null, kind text not null, object_id uuid not null, action text not null, allowed boolean not null, created_at timestamptz not null default now()
);
create index document_access_idx on public.document_access_logs(project_id, created_at desc);
create trigger document_access_immutable before update or delete on public.document_access_logs for each row execute function app.block_mutation();

create function app.has_final_document(p_contract uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.documents where contract_id = p_contract and category_key = 'contract_final' and status = 'approved') $$;

create function public.save_document(p_project uuid, p_document uuid, p_category text, p_title text, p_path text, p_contract uuid default null, p_property uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d uuid := p_document; o record; cust uuid; prop uuid := p_property;
begin
  perform app.require_perm(p_project, 'documents.create');
  if p_path not like p_project::text || '/%' or p_path like '%..%' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  select metadata->>'mimetype' as mime, (metadata->>'size')::bigint as size into o from storage.objects where bucket_id = 'documents' and name = p_path;
  if not found then raise exception 'FILE_NOT_UPLOADED' using errcode='22023'; end if;
  if o.mime not in ('image/jpeg','image/png','image/webp','application/pdf') then raise exception 'FILE_TYPE_NOT_ALLOWED' using errcode='22023'; end if;
  if o.size > 25 * 1024 * 1024 then raise exception 'FILE_TOO_LARGE' using errcode='22023'; end if;
  if d is null then
    if p_contract is not null then select customer_id, property_id into cust, prop from public.contracts where id = p_contract and project_id = p_project; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; end if;
    if prop is not null and not exists (select 1 from public.properties where id = prop and project_id = p_project) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
    insert into public.documents(project_id, category_key, title, contract_id, property_id, customer_id, created_by) values (p_project, p_category, p_title, p_contract, prop, cust, auth.uid()) returning id into d;
  else
    update public.documents set status = 'pending', approved_by = null, approved_at = null where id = d and project_id = p_project;
    if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  end if;
  insert into public.document_versions(document_id, version_no, storage_path, mime, size_bytes, uploaded_by)
  values (d, coalesce((select max(version_no) from public.document_versions where document_id = d),0)+1, p_path, o.mime, o.size, auth.uid());
  perform app.audit(p_project, 'document.version_added', 'document', d::text, p_title);
  return d;
end $$;
create function public.decide_document(p_document uuid, p_status text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.documents; r text;
begin
  select * into d from public.documents where id = p_document for update;
  perform app.require_perm(d.project_id, 'documents.approve');
  if p_status not in ('approved','rejected','archived') then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  if p_status <> 'approved' then r := app.require_reason(p_reason); end if;
  update public.documents set status = p_status, approved_by = auth.uid(), approved_at = now() where id = d.id;
  perform app.audit(d.project_id, 'document.' || p_status, 'document', d.id::text, d.title, to_jsonb(d.status), null, r);
end $$;

-- البوابة الوحيدة لأي ملف خاص: تتحقق وتسجل، ثم توقّع Edge Function رابطاً قصير العمر.
-- تعيد allowed=false بدل رمي خطأ كي يبقى سجل المحاولة المرفوضة.
create function public.authorize_file_access(p_kind text, p_id uuid, p_action text default 'view') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); pj uuid; owner uuid; path text; bkt text; ok boolean := false; perm text;
begin
  if p_action not in ('view','download') then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  if p_kind = 'verification' then
    select q.project_id, q.customer_id, d.storage_path into pj, owner, path from public.verification_documents d join public.verification_requests q on q.id = d.request_id where d.id = p_id;
    bkt := 'verification'; perm := 'verification.read';
  elsif p_kind = 'proof' then
    select project_id, customer_id, proof_path into pj, owner, path from public.payments where id = p_id; bkt := 'verification'; perm := 'payments.read';
  elsif p_kind = 'document' then
    select d.project_id, case when c.customer_visible and d.status = 'approved' then d.customer_id end, v.storage_path into pj, owner, path
      from public.document_versions v join public.documents d on d.id = v.document_id join public.document_categories c on c.key = d.category_key where v.id = p_id;
    bkt := 'documents'; perm := 'documents.read';
  elsif p_kind = 'ticket' then
    select t.project_id, t.customer_id, a.storage_path into pj, owner, path from public.ticket_attachments a join public.ticket_messages m on m.id = a.message_id join public.support_tickets t on t.id = m.ticket_id where a.id = p_id;
    bkt := 'verification'; perm := 'tickets.read';
  else raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  ok := path is not null and (coalesce(owner = u, false) or app.has_perm(pj, perm));
  insert into public.document_access_logs(project_id, user_id, kind, object_id, action, allowed) values (pj, u, p_kind, p_id, p_action, ok);
  if not ok then
    if pj is not null then perform app.audit(pj, 'file.access_denied', p_kind, p_id::text, null, null, null, null, 'denied'); end if;
    return jsonb_build_object('allowed', false);
  end if;
  return jsonb_build_object('allowed', true, 'bucket', bkt, 'path', path);
end $$;

-- ===== المحتوى =====
create table public.project_updates (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), phase_id uuid references public.project_phases(id), block_id uuid references public.blocks(id), street_id uuid references public.streets(id),
  title text not null check (char_length(title) between 3 and 200), body text not null default '', media jsonb not null default '[]',
  status text not null default 'draft' check (status in ('draft','scheduled','published','archived')), publish_at timestamptz, is_demo boolean not null default false,
  created_by uuid, approved_by uuid, created_at timestamptz not null default now()
);
create index project_updates_idx on public.project_updates(project_id, status, publish_at desc);
create table public.progress_reports (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), phase_id uuid references public.project_phases(id), title text not null,
  percent numeric(5,2) not null check (percent between 0 and 100), measured_on date not null, is_official boolean not null default false, is_demo boolean not null default false, approved_by uuid, created_at timestamptz not null default now()
);
create table public.faq_items (id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), question text not null, answer text not null, sort int not null default 0, is_published boolean not null default true);

create function public.save_project_update(p_project uuid, p_id uuid, p_title text, p_body text, p_status text, p_publish_at timestamptz default null, p_street uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; at timestamptz := case when p_status = 'published' then coalesce(p_publish_at, now()) else p_publish_at end;
begin
  perform app.require_perm(p_project, 'content.manage');
  if p_status = 'scheduled' and (at is null or at <= now()) then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  if v is null then insert into public.project_updates(project_id, title, body, status, publish_at, street_id, created_by, approved_by) values (p_project, p_title, p_body, p_status, at, p_street, auth.uid(), auth.uid()) returning id into v;
  else update public.project_updates set title = p_title, body = p_body, status = p_status, publish_at = at, street_id = p_street, approved_by = auth.uid() where id = v and project_id = p_project;
    if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; end if;
  perform app.audit(p_project, 'content.' || p_status, 'project_update', v::text, p_title);
  return v;
end $$;
create function public.save_progress(p_project uuid, p_phase uuid, p_title text, p_percent numeric, p_date date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform app.require_perm(p_project, 'content.manage');
  insert into public.progress_reports(project_id, phase_id, title, percent, measured_on, is_official, approved_by) values (p_project, p_phase, p_title, p_percent, p_date, true, auth.uid()) returning id into v;
  perform app.audit(p_project, 'progress.recorded', 'progress_report', v::text, p_title, null, to_jsonb(p_percent));
  return v;
end $$;

-- ===== الدعم =====
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('S'), project_id uuid not null references public.projects(id), customer_id uuid not null references public.profiles(id),
  category text not null check (category in ('reservation','finance','documents','account','other')), subject text not null check (char_length(subject) between 3 and 200),
  status text not null default 'open' check (status in ('open','in_progress','waiting_customer','closed')), priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  assigned_to uuid references public.profiles(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index tickets_customer_idx on public.support_tickets(customer_id); create index tickets_project_idx on public.support_tickets(project_id, status, updated_at desc);
create table public.ticket_messages (
  id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.support_tickets(id), author_id uuid not null references public.profiles(id), is_staff boolean not null, is_internal boolean not null default false,
  body text not null check (char_length(body) between 1 and 4000), created_at timestamptz not null default now()
);
create index ticket_messages_idx on public.ticket_messages(ticket_id, created_at);
create table public.ticket_attachments (id uuid primary key default gen_random_uuid(), message_id uuid not null references public.ticket_messages(id), storage_path text not null unique, mime text not null, size_bytes bigint not null);

create function public.create_ticket(p_project uuid, p_category text, p_subject text, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); v uuid;
begin
  if not exists (select 1 from public.customers where project_id = p_project and user_id = u) then raise exception 'PROFILE_INCOMPLETE' using errcode='22023'; end if;
  if (select count(*) from public.support_tickets where customer_id = u and created_at > now() - interval '1 hour') >= 10 then raise exception 'RATE_LIMITED' using errcode='22023'; end if;
  insert into public.support_tickets(project_id, customer_id, category, subject) values (p_project, u, p_category, btrim(p_subject)) returning id into v;
  insert into public.ticket_messages(ticket_id, author_id, is_staff, body) values (v, u, false, p_body);
  return v;
end $$;
create function public.reply_ticket(p_ticket uuid, p_body text, p_internal boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); t public.support_tickets; v uuid; staff boolean;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  staff := t.customer_id <> u;
  if staff and not app.has_perm(t.project_id, 'tickets.manage') then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if t.status = 'closed' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  insert into public.ticket_messages(ticket_id, author_id, is_staff, is_internal, body) values (t.id, u, staff, staff and p_internal, btrim(p_body)) returning id into v;
  if not (staff and p_internal) then
    update public.support_tickets set status = case when staff then 'waiting_customer' else 'open' end, updated_at = now() where id = t.id;
    if staff then perform app.notify(t.customer_id, t.project_id, 'support', 'رد على التذكرة ' || t.code, left(p_body, 120), '/ticket/' || t.id); end if;
  end if;
  return v;
end $$;
create function public.attach_ticket_file(p_message uuid, p_path text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); o record; v uuid;
begin
  if not exists (select 1 from public.ticket_messages where id = p_message and author_id = u) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if p_path not like u::text || '/tickets/%' or p_path like '%..%' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  select metadata->>'mimetype' as mime, (metadata->>'size')::bigint as size into o from storage.objects where bucket_id = 'verification' and name = p_path;
  if not found then raise exception 'FILE_NOT_UPLOADED' using errcode='22023'; end if;
  insert into public.ticket_attachments(message_id, storage_path, mime, size_bytes) values (p_message, p_path, o.mime, o.size) returning id into v;
  return v;
end $$;
create function public.update_ticket(p_ticket uuid, p_status text, p_priority text, p_assigned uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.support_tickets;
begin
  select * into t from public.support_tickets where id = p_ticket for update;
  perform app.require_perm(t.project_id, 'tickets.manage');
  if p_assigned is not null and not exists (select 1 from public.user_roles where user_id = p_assigned and project_id = t.project_id) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  update public.support_tickets set status = p_status, priority = p_priority, assigned_to = p_assigned, updated_at = now() where id = t.id;
  perform app.audit(t.project_id, 'ticket.updated', 'ticket', t.id::text, t.code, jsonb_build_object('status', t.status), jsonb_build_object('status', p_status, 'priority', p_priority));
end $$;

-- ===== الإشعارات والحملات =====
create table public.device_tokens (token text primary key, user_id uuid not null references public.profiles(id) on delete cascade, platform text not null check (platform in ('ios','android')), is_valid boolean not null default true, updated_at timestamptz not null default now());
create index device_tokens_user_idx on public.device_tokens(user_id) where is_valid;
create table public.notification_deliveries (id bigint generated always as identity primary key, notification_id uuid not null references public.notifications(id) on delete cascade, token text not null, status text not null check (status in ('ok','error')), error text, ticket_id text, created_at timestamptz not null default now());
create index deliveries_notification_idx on public.notification_deliveries(notification_id);
create table public.notification_campaigns (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), title text not null check (char_length(title) between 3 and 100), body text not null check (char_length(body) between 3 and 500),
  audience jsonb not null, status text not null default 'scheduled' check (status in ('scheduled','sending','sent','canceled')), scheduled_at timestamptz not null default now(), recipients int, created_by uuid not null, created_at timestamptz not null default now(), dispatched_at timestamptz
);
alter table public.notifications add constraint notifications_campaign_fk foreign key (campaign_id) references public.notification_campaigns(id);
create unique index one_campaign_notification_per_user on public.notifications(campaign_id, user_id) where campaign_id is not null;

create function public.register_device(p_token text, p_platform text) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  if p_token !~ '^Expo(nent)?PushToken\[.+\]$' then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  insert into public.device_tokens(token, user_id, platform) values (p_token, u, p_platform) on conflict (token) do update set user_id = excluded.user_id, is_valid = true, updated_at = now();
end $$;
create function public.unregister_device(p_token text) returns void language sql security definer set search_path = '' as $$ delete from public.device_tokens where token = p_token and user_id = auth.uid() $$;
create function public.mark_notifications_read(p_ids uuid[] default null) returns void language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids)) $$;

create function app.campaign_audience(p_project uuid, p_audience jsonb) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select c.user_id from public.customers c join public.profiles p on p.id = c.user_id and p.is_active
  where c.project_id = p_project and case p_audience->>'type'
    when 'all' then true
    when 'owners' then exists (select 1 from public.contracts k where k.customer_id = c.user_id and k.project_id = p_project and k.status in ('active','completed'))
    when 'block' then exists (select 1 from public.contracts k join public.properties q on q.id = k.property_id where k.customer_id = c.user_id and k.status <> 'cancelled' and q.block_id = (p_audience->>'block_id')::uuid)
    when 'overdue' then exists (select 1 from public.contracts k join public.installments i on i.contract_id = k.id where k.customer_id = c.user_id and k.project_id = p_project and k.status = 'active' and not i.voided and i.due_date < app.today(p_project)
        and i.amount - i.waived_amount > coalesce((select sum(a.amount) from public.payment_allocations a where a.installment_id = i.id),0))
    when 'users' then c.user_id in (select x::uuid from jsonb_array_elements_text(p_audience->'user_ids') x)
    else false end
$$;
create function public.preview_campaign(p_project uuid, p_audience jsonb) returns int language plpgsql stable security definer set search_path = '' as $$
begin perform app.require_perm(p_project, 'notifications.send'); return (select count(*) from app.campaign_audience(p_project, p_audience)); end $$;

create function app.dispatch_campaign(p_campaign uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare c public.notification_campaigns; n int;
begin
  select * into c from public.notification_campaigns where id = p_campaign and status = 'scheduled' for update skip locked;
  if not found then return 0; end if;
  with ins as (insert into public.notifications(user_id, project_id, kind, title, body, campaign_id, deep_link)
      select u, c.project_id, 'announcement', c.title, c.body, c.id, '/notifications' from app.campaign_audience(c.project_id, c.audience) u on conflict do nothing returning id),
    j as (insert into public.notification_jobs(notification_id) select id from ins returning 1)
  select count(*) into n from j;
  update public.notification_campaigns set status = 'sending', recipients = n, dispatched_at = now() where id = c.id;
  return n;
end $$;
create function public.create_campaign(p_project uuid, p_title text, p_body text, p_audience jsonb, p_expected int, p_scheduled_at timestamptz default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid; n int;
begin
  perform app.require_perm(p_project, 'notifications.send');
  select count(*) into n from app.campaign_audience(p_project, p_audience);
  if n = 0 then raise exception 'NO_TARGETS' using errcode='22023'; end if;
  if n <> p_expected then raise exception 'STALE_VERSION' using errcode='40001'; end if;
  insert into public.notification_campaigns(project_id, title, body, audience, scheduled_at, created_by) values (p_project, p_title, p_body, p_audience, coalesce(p_scheduled_at, now()), auth.uid()) returning id into v;
  perform app.audit(p_project, 'campaign.created', 'campaign', v::text, p_title, null, jsonb_build_object('recipients', n, 'audience', p_audience));
  if coalesce(p_scheduled_at, now()) <= now() then perform app.dispatch_campaign(v); end if;
  return v;
end $$;
create function public.cancel_campaign(p_campaign uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.notification_campaigns;
begin
  select * into c from public.notification_campaigns where id = p_campaign for update;
  perform app.require_perm(c.project_id, 'notifications.send');
  if c.status <> 'scheduled' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.notification_campaigns set status = 'canceled' where id = c.id;
  perform app.audit(c.project_id, 'campaign.canceled', 'campaign', c.id::text, c.title);
end $$;

-- العامل الخلفي (service_role): يأخذ دفعة ولا يأخذها عامل آخر، مع استرجاع العالق وإعادة المحاولة التصاعدية
create function public.claim_notification_jobs(p_limit int default 500) returns table (notification_id uuid, title text, body text, deep_link text, tokens text[])
language plpgsql security definer set search_path = '' as $$
begin
  return query with c as (select j.notification_id as nid from public.notification_jobs j
      where (j.status = 'queued' and j.next_attempt_at <= now()) or (j.status = 'processing' and j.locked_at < now() - interval '5 minutes')
      order by j.next_attempt_at limit least(p_limit, 1000) for update skip locked),
    u as (update public.notification_jobs j set status = 'processing', locked_at = now(), attempts = j.attempts + 1 from c where j.notification_id = c.nid returning j.notification_id as nid)
  select n.id, n.title, n.body, n.deep_link, coalesce(array(select d.token from public.device_tokens d where d.user_id = n.user_id and d.is_valid), '{}') from u join public.notifications n on n.id = u.nid;
end $$;
-- p_results: [{notification_id, status: sent|no_device|retry, error?, deliveries: [{token,status,error,ticket_id}]}]
create function public.complete_notification_jobs(p_results jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.notification_jobs j set
    status = case when x->>'status' = 'retry' then case when j.attempts >= 5 then 'failed' else 'queued' end else x->>'status' end,
    next_attempt_at = case when x->>'status' = 'retry' then now() + make_interval(secs => 30 * (2 ^ j.attempts)::int) else j.next_attempt_at end,
    locked_at = null, last_error = x->>'error'
  from jsonb_array_elements(p_results) x where j.notification_id = (x->>'notification_id')::uuid and j.status = 'processing';
  insert into public.notification_deliveries(notification_id, token, status, error, ticket_id)
    select (x->>'notification_id')::uuid, d->>'token', d->>'status', d->>'error', d->>'ticket_id' from jsonb_array_elements(p_results) x, jsonb_array_elements(coalesce(x->'deliveries','[]')) d;
  update public.device_tokens t set is_valid = false from jsonb_array_elements(p_results) x, jsonb_array_elements(coalesce(x->'deliveries','[]')) d where d->>'error' = 'DeviceNotRegistered' and t.token = d->>'token';
  update public.notification_campaigns c set status = 'sent' where c.status = 'sending' and not exists (select 1 from public.notifications n join public.notification_jobs j on j.notification_id = n.id where n.campaign_id = c.id and j.status in ('queued','processing'));
end $$;

-- تذكيرات الأقساط. المفتاح الفريد يمنع التكرار مهما أُعيد التشغيل.
create function app.run_installment_reminders(p_on date default null) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare i record; n int := 0; d int; every int; k text; t text;
begin
  for i in select x.id, x.seq, x.due_date, x.amount - x.waived_amount - coalesce((select sum(a.amount) from public.payment_allocations a where a.installment_id = x.id),0) as bal, c.customer_id, c.project_id, c.code, c.currency, coalesce(p_on, app.today(c.project_id)) as today
    from public.installments x join public.contracts c on c.id = x.contract_id where c.status = 'active' and not x.voided loop
    continue when i.bal <= 0;
    d := app.setting(i.project_id, 'reminders.days_before', '3')::text::int; every := greatest(app.setting(i.project_id, 'reminders.overdue_every_days', '7')::text::int, 1);
    if i.due_date - i.today = d then k := 'before'; t := 'تذكير: قسط يستحق خلال ' || d || ' أيام';
    elsif i.due_date = i.today then k := 'due'; t := 'قسطك مستحق اليوم';
    elsif i.today > i.due_date and (i.today - i.due_date) % every = 0 then k := 'overdue:' || (i.today - i.due_date); t := 'قسط متأخر';
    else continue; end if;
    if app.notify(i.customer_id, i.project_id, 'finance', t, 'القسط ' || i.seq || ' من العقد ' || i.code || ': ' || to_char(i.bal,'FM999,999,999,999') || ' ' || i.currency || '، الاستحقاق ' || to_char(i.due_date,'YYYY-MM-DD'), '/payments', 'inst:' || i.id || ':' || k) then n := n + 1; end if;
  end loop;
  return n;
end $$;
create function public.send_overdue_reminder(p_project uuid, p_contracts uuid[], p_message text) returns int
language plpgsql security definer set search_path = '' as $$
declare c record; n int := 0;
begin
  perform app.require_perm(p_project, 'payments.remind');
  if char_length(btrim(coalesce(p_message,''))) not between 5 and 500 then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  for c in select k.id, k.customer_id, k.code from public.contracts k where k.project_id = p_project and k.id = any(p_contracts) and k.status = 'active' and exists (
      select 1 from public.installments i where i.contract_id = k.id and not i.voided and i.due_date < app.today(p_project) and i.amount - i.waived_amount > coalesce((select sum(a.amount) from public.payment_allocations a where a.installment_id = i.id),0)) loop
    -- مرة واحدة يومياً لكل عقد
    if app.notify(c.customer_id, p_project, 'finance', 'تنبيه بقسط متأخر — ' || c.code, btrim(p_message), '/payments', 'manual:' || c.id || ':' || app.today(p_project)) then n := n + 1; end if;
  end loop;
  perform app.audit(p_project, 'payment.reminder_sent', 'project', p_project::text, n || ' عميل', null, jsonb_build_object('contracts', to_jsonb(p_contracts)), p_message);
  return n;
end $$;

-- مهام مجدولة
create function app.run_minutely() returns void language plpgsql security definer set search_path = '' as $$
declare b record;
begin
  perform app.expire_reservations();
  for b in select id from public.notification_campaigns where status = 'scheduled' and scheduled_at <= now() loop perform app.dispatch_campaign(b.id); end loop;
  for b in select id from public.price_change_batches where status = 'scheduled' and effective_at <= now() order by effective_at loop
    begin perform app.apply_price_batch(b.id); exception when others then update public.price_change_batches set status = 'canceled' where id = b.id; end; end loop;
  update public.project_updates set status = 'published' where status = 'scheduled' and publish_at <= now();
  update public.payments set status = 'canceled', fail_reason = 'timeout', updated_at = now() where status = 'initiated' and created_at < now() - interval '1 hour';
end $$;

-- ===== التحليلات: لا موقع ولا هوية؛ حدث واحد لكل زائر/عقار/يوم =====
create table public.analytics_events (
  id bigint generated always as identity primary key, project_id uuid not null references public.projects(id), kind text not null check (kind in ('property_view','search')), property_id uuid references public.properties(id),
  visitor_hash text not null, day date not null default (now() at time zone 'Asia/Baghdad')::date, unique nulls not distinct (project_id, kind, property_id, visitor_hash, day)
);
create index analytics_day_idx on public.analytics_events(project_id, day);
create function public.track_property_view(p_property uuid, p_visitor text) returns void
language plpgsql security definer set search_path = '' as $$
declare pj uuid;
begin
  if p_visitor !~ '^[0-9a-f-]{16,64}$' then return; end if;
  select project_id into pj from public.properties where id = p_property and is_published and archived_at is null;
  if pj is null or auth.uid() in (select user_id from public.user_roles where project_id = pj) then return; end if;
  insert into public.analytics_events(project_id, kind, property_id, visitor_hash) values (pj, 'property_view', p_property, encode(extensions.digest(p_visitor,'sha256'),'hex')) on conflict do nothing;
end $$;

create function public.get_demand(p_project uuid, p_from date, p_to date, p_level text default 'street') returns table (area_id uuid, area_name text, block_name text, views bigint, reservations bigint, contracts bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_perm(p_project, 'analytics.read');
  return query
    with v as (select e.property_id, count(*) n from public.analytics_events e where e.project_id = p_project and e.kind = 'property_view' and e.day between p_from and p_to group by 1),
    r as (select x.property_id, count(*) n from public.reservations x where x.project_id = p_project and (x.created_at at time zone 'Asia/Baghdad')::date between p_from and p_to group by 1),
    c as (select x.property_id, count(*) n from public.contracts x where x.project_id = p_project and x.status <> 'cancelled' and (x.created_at at time zone 'Asia/Baghdad')::date between p_from and p_to group by 1)
    select case when p_level = 'block' then b.id else s.id end, case when p_level = 'block' then b.name else s.name end, b.name, coalesce(sum(v.n),0)::bigint, coalesce(sum(r.n),0)::bigint, coalesce(sum(c.n),0)::bigint
    from public.properties p join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id left join v on v.property_id = p.id left join r on r.property_id = p.id left join c on c.property_id = p.id
    where p.project_id = p_project and p.archived_at is null group by 1, 2, 3 order by 4 desc, 5 desc;
end $$;

-- ===== مركز القيادة: كل رقم من الاستعلام =====
create function public.get_dashboard(p_project uuid, p_from date, p_to date, p_block uuid default null, p_street uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := app.today(p_project); fin boolean; j jsonb; span int := p_to - p_from + 1; tz text;
begin
  perform app.require_perm(p_project, 'dashboard.read');
  if p_to < p_from or span > 1100 then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  fin := app.has_perm(p_project, 'dashboard.finance'); select timezone into tz from public.projects where id = p_project;
  with pr as (select * from public.properties where project_id = p_project and archived_at is null and (p_block is null or block_id = p_block) and (p_street is null or street_id = p_street))
  select jsonb_build_object('inventory', jsonb_build_object('total', count(*), 'sellable', count(*) filter (where status <> 'blocked'), 'sold', count(*) filter (where status='sold'), 'available', count(*) filter (where status='available'), 'reserved', count(*) filter (where status='reserved'), 'blocked', count(*) filter (where status='blocked'),
     'sold_ratio', case when count(*) filter (where status <> 'blocked') = 0 then 0 else round(100.0 * count(*) filter (where status='sold') / count(*) filter (where status <> 'blocked'), 1) end),
     'pending_reviews', (select count(*) from public.reservations r join pr on pr.id = r.property_id where r.status = 'under_review'), 'as_of', now(), 'finance_visible', fin) into j from pr;
  if not fin then return j; end if;
  return j || (
    with pr as (select id from public.properties where project_id = p_project and (p_block is null or block_id = p_block) and (p_street is null or street_id = p_street)),
    mv as ( -- حركة النقد: مؤكد (+) واسترداد مؤكد (-)
      select p.amount as amt, (p.confirmed_at at time zone tz)::date as d from public.payments p join public.reservations r on r.id = p.reservation_id join pr on pr.id = r.property_id where p.status in ('confirmed','refunded')
      union all select -f.amount, (f.confirmed_at at time zone tz)::date from public.refunds f join public.payments p on p.id = f.payment_id join public.reservations r on r.id = p.reservation_id join pr on pr.id = r.property_id where f.status = 'confirmed'),
    bal as (select i.due_date, i.amount - i.waived_amount - coalesce((select sum(a.amount) from public.payment_allocations a where a.installment_id = i.id),0) as b, i.amount - i.waived_amount as net
      from public.installments i join public.contracts c on c.id = i.contract_id join pr on pr.id = c.property_id where c.status in ('active','completed') and not i.voided)
    select jsonb_build_object(
      'net_collected_total', coalesce((select sum(amt) from mv),0), 'net_collected_period', coalesce((select sum(amt) from mv where d between p_from and p_to),0), 'net_collected_previous', coalesce((select sum(amt) from mv where d between p_from - span and p_from - 1),0),
      'net_collected_today', coalesce((select sum(amt) from mv where d = t),0), 'net_collected_month', coalesce((select sum(amt) from mv where d >= date_trunc('month', t)::date and d <= t),0),
      'contract_value', coalesce((select sum(c.total_amount) from public.contracts c join pr on pr.id = c.property_id where c.status in ('active','completed')),0),
      'outstanding', coalesce((select sum(b) from bal),0), 'overdue', coalesce((select sum(b) from bal where due_date < t and b > 0),0), 'overdue_count', (select count(*) from bal where due_date < t and b > 0),
      'due_this_month', coalesce((select sum(b) from bal where due_date between date_trunc('month', t)::date and (date_trunc('month', t) + interval '1 month - 1 day')::date),0),
      'series', coalesce((select jsonb_agg(jsonb_build_object('bucket', m::date, 'amount', coalesce((select sum(amt) from mv where date_trunc('month', d) = m),0)) order by m) from generate_series(date_trunc('month', p_from::timestamp), date_trunc('month', p_to::timestamp), interval '1 month') m),'[]'))) ;
end $$;

-- كل تصدير يُسجل، والتسجيل نفسه هو فحص الصلاحية
create function public.log_export(p_project uuid, p_report text, p_filters jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm(p_project, 'payments.export');
  perform app.audit(p_project, 'report.exported', 'report', p_report, p_report, null, p_filters);
end $$;
