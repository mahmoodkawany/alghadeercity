-- المرحلة 2/3: الحجز الذري والمستمسكات
create type public.reservation_status as enum ('temporary','under_review','needs_changes','approved','rejected','expired','cancelled','contracted');

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default app.next_code('R'),
  project_id uuid not null references public.projects(id),
  property_id uuid not null references public.properties(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  status public.reservation_status not null default 'temporary',
  source text not null default 'app' check (source in ('app','manual')),
  expires_at timestamptz,
  price_per_sqm_snapshot bigint not null, price_snapshot bigint not null check (price_snapshot > 0),
  currency char(3) not null,
  terms_version text,
  created_by uuid not null references public.profiles(id),
  assigned_to uuid references public.profiles(id),
  idempotency_key uuid not null,
  extended_count int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (created_by, idempotency_key)
);
-- الضمان النهائي ضد الحجز المزدوج: على مستوى قاعدة البيانات وليس التطبيق
create unique index one_active_reservation_per_property on public.reservations(property_id)
  where status in ('temporary','under_review','needs_changes','approved','contracted');
create index reservations_customer_idx on public.reservations(customer_id, created_at desc);
create index reservations_project_idx on public.reservations(project_id, status, created_at desc);
create index reservations_expiry_idx on public.reservations(expires_at) where status in ('temporary','needs_changes','approved');

create table public.reservation_events (
  id bigint generated always as identity primary key,
  reservation_id uuid not null references public.reservations(id) on delete restrict,
  event text not null, from_status public.reservation_status, to_status public.reservation_status,
  note text, actor_id uuid, created_at timestamptz not null default now()
);
create index reservation_events_idx on public.reservation_events(reservation_id, created_at);
create trigger reservation_events_immutable before update or delete on public.reservation_events for each row execute function app.block_mutation();

create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null unique references public.reservations(id) on delete restrict,
  project_id uuid not null references public.projects(id),
  customer_id uuid not null references public.profiles(id),
  customer_note text check (char_length(customer_note) <= 1000),
  submitted_at timestamptz, decided_at timestamptz, created_at timestamptz not null default now()
);
create table public.verification_documents (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.verification_requests(id) on delete restrict,
  doc_type text not null check (doc_type in ('national_id_front','national_id_back','residence_card','other')),
  storage_path text not null unique, mime text not null, size_bytes bigint not null,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','superseded')),
  reject_reason text, reviewed_by uuid references public.profiles(id), reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index one_current_doc_per_type on public.verification_documents(request_id, doc_type) where status <> 'superseded' and doc_type <> 'other';
create table public.verification_reviews (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.verification_requests(id), document_id uuid references public.verification_documents(id),
  decision text not null, reason text, reviewer_id uuid not null, created_at timestamptz not null default now()
);

-- ===== الإشعارات (outbox): تُكتب داخل المعاملة نفسها وتُرسل بعد commit =====
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id),
  kind text not null check (kind in ('finance','reservation','project','support','announcement')),
  title text not null, body text not null, deep_link text,
  dedupe_key text unique, campaign_id uuid, read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);
create index notifications_campaign_idx on public.notifications(campaign_id) where campaign_id is not null;
create table public.notification_jobs (
  notification_id uuid primary key references public.notifications(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','processing','sent','no_device','failed')),
  attempts int not null default 0, next_attempt_at timestamptz not null default now(), locked_at timestamptz, last_error text
);
create index notification_jobs_due_idx on public.notification_jobs(next_attempt_at) where status in ('queued','processing');

create function app.notify(p_user uuid, p_project uuid, p_kind text, p_title text, p_body text, p_link text default null, p_dedupe text default null) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare v uuid;
begin
  insert into public.notifications(user_id, project_id, kind, title, body, deep_link, dedupe_key)
  values (p_user, p_project, p_kind, p_title, p_body, p_link, p_dedupe) on conflict (dedupe_key) do nothing returning id into v;
  if v is null then return false; end if;
  insert into public.notification_jobs(notification_id) values (v);
  return true;
end $$;

-- ===== الحجز =====
create function app.reservation_transition(p_res uuid, p_to public.reservation_status, p_event text, p_note text, p_expires timestamptz default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare r public.reservations;
begin
  select * into r from public.reservations where id = p_res for update;
  if r.status <> p_to and not ((r.status, p_to) in (
    ('temporary','under_review'),('temporary','expired'),('temporary','cancelled'),('temporary','rejected'),
    ('under_review','approved'),('under_review','needs_changes'),('under_review','rejected'),('under_review','cancelled'),
    ('needs_changes','under_review'),('needs_changes','expired'),('needs_changes','cancelled'),('needs_changes','rejected'),
    ('approved','contracted'),('approved','cancelled'),('approved','expired'),('contracted','cancelled'))) then
    raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.reservations set status = p_to, expires_at = p_expires, updated_at = now() where id = p_res;
  insert into public.reservation_events(reservation_id, event, from_status, to_status, note, actor_id) values (p_res, p_event, r.status, p_to, p_note, auth.uid());
end $$;

create function app.reserve(p_property uuid, p_customer uuid, p_key uuid, p_source text, p_hold interval) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare pr public.properties; v uuid; ex public.reservations; mx int; hr int;
begin
  select * into ex from public.reservations where created_by = auth.uid() and idempotency_key = p_key;
  if found then
    if ex.property_id <> p_property or ex.customer_id <> p_customer then raise exception 'IDEMPOTENCY_CONFLICT' using errcode='22023'; end if;
    return ex.id;
  end if;
  -- قفل الصف: الطلب المتزامن الثاني ينتظر هنا ثم يرى الحالة الجديدة
  select * into pr from public.properties where id = p_property for update;
  if not found or pr.archived_at is not null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if p_source = 'app' and (not pr.is_published or pr.status <> 'available') then raise exception 'PROPERTY_NOT_AVAILABLE' using errcode='22023'; end if;
  if p_source = 'manual' and pr.status not in ('available','blocked') then raise exception 'PROPERTY_NOT_AVAILABLE' using errcode='22023'; end if;
  if p_source = 'app' then
    -- قفل على مستوى العميل كي لا يتجاوز الحد بطلبات متوازية على عقارات مختلفة
    perform pg_advisory_xact_lock(hashtextextended(p_customer::text, 1));
    mx := app.setting(pr.project_id, 'reservation.max_active_per_customer', '2')::text::int;
    hr := app.setting(pr.project_id, 'reservation.max_per_hour', '5')::text::int;
    if (select count(*) from public.reservations where customer_id = p_customer and status in ('temporary','needs_changes','under_review')) >= mx then raise exception 'RESERVATION_LIMIT' using errcode='22023'; end if;
    if (select count(*) from public.reservations where customer_id = p_customer and created_at > now() - interval '1 hour') >= hr then raise exception 'RATE_LIMITED' using errcode='22023'; end if;
  end if;
  insert into public.customers(project_id, user_id) values (pr.project_id, p_customer) on conflict do nothing;
  insert into public.reservations(project_id, property_id, customer_id, source, expires_at, price_per_sqm_snapshot, price_snapshot, currency, created_by, assigned_to, idempotency_key, terms_version)
  values (pr.project_id, pr.id, p_customer, p_source, now() + p_hold, pr.price_per_sqm, pr.total_price, pr.currency, auth.uid(),
    (select assigned_to from public.customers where project_id = pr.project_id and user_id = p_customer), p_key,
    app.setting(pr.project_id, 'legal.terms_version', '"demo"') #>> '{}') returning id into v;
  insert into public.verification_requests(reservation_id, project_id, customer_id) values (v, pr.project_id, p_customer);
  insert into public.reservation_events(reservation_id, event, to_status, actor_id) values (v, 'created', 'temporary', auth.uid());
  perform set_config('app.reason', 'حجز مؤقت', true);
  update public.properties set status = 'reserved' where id = pr.id;
  perform app.audit(pr.project_id, 'reservation.created', 'reservation', v::text, 'قطعة ' || pr.number, null, jsonb_build_object('source', p_source, 'price', pr.total_price));
  return v;
end $$;

create function public.create_reservation(p_property uuid, p_idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); v uuid; m int;
begin
  if (select terms_accepted_at from public.profiles where id = u) is null then raise exception 'PROFILE_INCOMPLETE' using errcode='22023'; end if;
  if p_idempotency_key is null then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  select app.setting(project_id, 'reservation.hold_minutes', '30')::text::int into m from public.properties where id = p_property;
  v := app.reserve(p_property, u, p_idempotency_key, 'app', make_interval(mins => m));
  return (select jsonb_build_object('id', id, 'code', code, 'status', status, 'expires_at', expires_at, 'server_time', now(), 'price', price_snapshot, 'currency', currency) from public.reservations where id = v);
end $$;

create function public.create_manual_reservation(p_property uuid, p_customer uuid, p_hold_hours int, p_reason text, p_idempotency_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid; r text := app.require_reason(p_reason); pj uuid;
begin
  select project_id into pj from public.properties where id = p_property;
  perform app.require_perm(pj, 'reservations.create');
  if not exists (select 1 from public.customers where project_id = pj and user_id = p_customer) or not app.can_read_customer(p_customer) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if p_hold_hours not between 1 and app.setting(pj, 'reservation.max_manual_hours', '72')::text::int then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  v := app.reserve(p_property, p_customer, p_idempotency_key, 'manual', make_interval(hours => p_hold_hours));
  perform app.audit(pj, 'reservation.manual', 'reservation', v::text, null, null, null, r);
  perform app.notify(p_customer, pj, 'reservation', 'تم إنشاء حجز باسمك', 'أنشأت الإدارة حجزاً لك. أكمل مستمسكاتك قبل انتهاء المهلة.', '/reservation/' || v, 'res:' || v || ':manual');
  return v;
end $$;

create function app.has_live_money(p_res uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select false $$; -- تُستبدل في هجرة المدفوعات

-- تحرير القطعة ضمن المعاملة نفسها. لا تُحرر عند وجود دفعة معلقة أو مؤكدة غير مستردة.
create function app.close_reservation(p_res uuid, p_to public.reservation_status, p_event text, p_note text) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare r public.reservations;
begin
  -- ترتيب القفل موحد (العقار ثم الحجز) لتجنب deadlock
  perform 1 from public.properties p join public.reservations x on x.property_id = p.id where x.id = p_res for update of p;
  select * into r from public.reservations where id = p_res for update;
  perform app.assert_no_contract(p_res);
  if app.has_live_money(p_res) then raise exception 'HAS_PENDING_MONEY' using errcode='22023'; end if;
  perform app.reservation_transition(p_res, p_to, p_event, p_note);
  perform set_config('app.reason', p_event, true);
  update public.properties set status = 'available' where id = r.property_id and status in ('reserved','sold');
end $$;

create function public.cancel_reservation(p_reservation uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reservations; u uuid := app.require_user(); why text;
begin
  select * into r from public.reservations where id = p_reservation;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if r.customer_id = u then
    why := coalesce(nullif(btrim(p_reason),''), 'إلغاء من العميل');
    if r.status not in ('temporary','under_review','needs_changes') then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  else
    perform app.require_perm(r.project_id, 'reservations.cancel'); why := app.require_reason(p_reason);
    if r.status = 'contracted' then raise exception 'CONTRACT_EXISTS' using errcode='22023'; end if;
  end if;
  perform app.assert_no_contract(r.id);
  perform app.close_reservation(r.id, 'cancelled', 'cancelled', why);
  perform app.audit(r.project_id, 'reservation.cancelled', 'reservation', r.id::text, r.code, null, null, why);
  if r.customer_id <> u then perform app.notify(r.customer_id, r.project_id, 'reservation', 'أُلغي الحجز ' || r.code, why, '/reservation/' || r.id); end if;
end $$;

create function public.extend_reservation(p_reservation uuid, p_hours int, p_reason text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare r public.reservations; why text := app.require_reason(p_reason); e timestamptz;
begin
  select * into r from public.reservations where id = p_reservation for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.require_perm(r.project_id, 'reservations.extend');
  if r.status not in ('temporary','needs_changes','approved') then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if p_hours not between 1 and app.setting(r.project_id, 'reservation.max_manual_hours', '72')::text::int then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  e := greatest(r.expires_at, now()) + make_interval(hours => p_hours);
  update public.reservations set expires_at = e, extended_count = extended_count + 1, updated_at = now() where id = r.id;
  insert into public.reservation_events(reservation_id, event, from_status, to_status, note, actor_id) values (r.id, 'extended', r.status, r.status, why, auth.uid());
  perform app.audit(r.project_id, 'reservation.extended', 'reservation', r.id::text, r.code, to_jsonb(r.expires_at), to_jsonb(e), why);
  perform app.notify(r.customer_id, r.project_id, 'reservation', 'تم تمديد حجزك', 'مُددت مهلة الحجز ' || r.code, '/reservation/' || r.id);
  return e;
end $$;

-- المهمة المجدولة. "قيد المراجعة" لا ينتهي آلياً لأن التأخير حينها على الإدارة لا على العميل.
create function app.expire_reservations() returns int
language plpgsql volatile security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select x.id, x.customer_id, x.project_id, x.code from public.reservations x
    where x.status in ('temporary','needs_changes','approved') and x.expires_at < now()
    order by x.expires_at limit 500 loop
    begin
      -- إعادة الفحص بعد القفل: قد يكون الموظف مدّد الحجز للتو
      perform 1 from public.properties p join public.reservations q on q.property_id = p.id where q.id = r.id for update of p, q skip locked;
      if not found or not exists (select 1 from public.reservations where id = r.id and status in ('temporary','needs_changes','approved') and expires_at < now()) then continue; end if;
      if app.has_live_money(r.id) or app.has_contract(r.id) then continue; end if;
      perform app.close_reservation(r.id, 'expired', 'expired', 'انتهت المهلة');
      perform app.notify(r.customer_id, r.project_id, 'reservation', 'انتهت مهلة الحجز', 'انتهت مهلة الحجز ' || r.code || ' وأصبحت القطعة متاحة.', '/reservation/' || r.id, 'res:' || r.id || ':expired');
      n := n + 1;
    end;
  end loop;
  return n;
end $$;
create function app.has_contract(p_res uuid) returns boolean language sql stable security definer set search_path = '' as $$ select false $$;
create function app.assert_no_contract(p_res uuid) returns void language plpgsql stable security definer set search_path = '' as $$
begin if app.has_contract(p_res) then raise exception 'CONTRACT_EXISTS' using errcode='22023'; end if; end $$;

-- ===== المستمسكات =====
create function public.register_verification_document(p_reservation uuid, p_doc_type text, p_path text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.reservations; u uuid := app.require_user(); q uuid; o record; v uuid;
begin
  select * into r from public.reservations where id = p_reservation and customer_id = u for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if r.status not in ('temporary','needs_changes') then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if r.expires_at < now() then raise exception 'RESERVATION_EXPIRED' using errcode='22023'; end if;
  if p_path not like u::text || '/' || r.id::text || '/%' or p_path like '%..%' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  -- النوع والحجم من سجل التخزين نفسه لا من ادعاء العميل
  select metadata->>'mimetype' as mime, (metadata->>'size')::bigint as size into o from storage.objects where bucket_id = 'verification' and name = p_path;
  if not found then raise exception 'FILE_NOT_UPLOADED' using errcode='22023'; end if;
  if o.mime not in ('image/jpeg','image/png','image/webp','application/pdf') then raise exception 'FILE_TYPE_NOT_ALLOWED' using errcode='22023'; end if;
  if o.size > 10 * 1024 * 1024 or o.size = 0 then raise exception 'FILE_TOO_LARGE' using errcode='22023'; end if;
  select id into q from public.verification_requests where reservation_id = r.id;
  if exists (select 1 from public.verification_documents where request_id = q and doc_type = p_doc_type and status = 'accepted') then raise exception 'DOCUMENT_ALREADY_ACCEPTED' using errcode='22023'; end if;
  update public.verification_documents set status = 'superseded' where request_id = q and doc_type = p_doc_type and status in ('pending','rejected') and p_doc_type <> 'other';
  insert into public.verification_documents(request_id, doc_type, storage_path, mime, size_bytes) values (q, p_doc_type, p_path, o.mime, o.size) returning id into v;
  return v;
end $$;

create function public.submit_reservation(p_reservation uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reservations; u uuid := app.require_user(); q uuid; miss text;
begin
  select * into r from public.reservations where id = p_reservation and customer_id = u for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if r.expires_at < now() then raise exception 'RESERVATION_EXPIRED' using errcode='22023'; end if;
  select id into q from public.verification_requests where reservation_id = r.id;
  select string_agg(t, ',') into miss from jsonb_array_elements_text(app.setting(r.project_id, 'verification.required_documents', '["national_id_front","residence_card"]')) t
    where not exists (select 1 from public.verification_documents where request_id = q and doc_type = t and status in ('pending','accepted'));
  if miss is not null then raise exception 'DOCUMENTS_MISSING' using errcode='22023', detail = miss; end if;
  perform app.reservation_transition(r.id, 'under_review', 'submitted', p_note, now() + make_interval(hours => app.setting(r.project_id, 'reservation.review_hours', '48')::text::int));
  update public.verification_requests set submitted_at = now(), customer_note = p_note where id = q;
end $$;

create function public.review_document(p_document uuid, p_accept boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.verification_documents; q public.verification_requests; why text;
begin
  select * into d from public.verification_documents where id = p_document for update;
  select * into q from public.verification_requests where id = d.request_id;
  perform app.require_perm(q.project_id, 'verification.review');
  if d.status = 'superseded' or (select status from public.reservations where id = q.reservation_id) <> 'under_review' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if not p_accept then why := app.require_reason(p_reason); end if;
  update public.verification_documents set status = case when p_accept then 'accepted' else 'rejected' end, reject_reason = why, reviewed_by = auth.uid(), reviewed_at = now() where id = d.id;
  insert into public.verification_reviews(request_id, document_id, decision, reason, reviewer_id) values (q.id, d.id, case when p_accept then 'accepted' else 'rejected' end, why, auth.uid());
  perform app.audit(q.project_id, 'verification.document_reviewed', 'verification_document', d.id::text, d.doc_type, null, jsonb_build_object('accepted', p_accept), why);
end $$;

create function public.review_reservation(p_reservation uuid, p_decision text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reservations; q uuid; why text; miss text;
begin
  perform 1 from public.properties p join public.reservations x on x.property_id = p.id where x.id = p_reservation for update of p;
  select * into r from public.reservations where id = p_reservation for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.require_perm(r.project_id, 'reservations.approve');
  if r.status <> 'under_review' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  select id into q from public.verification_requests where reservation_id = r.id;
  if p_decision = 'approve' then
    select string_agg(t, ',') into miss from jsonb_array_elements_text(app.setting(r.project_id, 'verification.required_documents', '["national_id_front","residence_card"]')) t
      where not exists (select 1 from public.verification_documents where request_id = q and doc_type = t and status = 'accepted');
    if miss is not null then raise exception 'DOCUMENTS_NOT_ACCEPTED' using errcode='22023', detail = miss; end if;
    perform app.reservation_transition(r.id, 'approved', 'approved', p_reason, now() + make_interval(hours => app.setting(r.project_id, 'reservation.contract_hours', '168')::text::int));
    perform app.notify(r.customer_id, r.project_id, 'reservation', 'تمت الموافقة على حجزك', 'اعتُمد الحجز ' || r.code || '. الخطوة التالية مراجعة العقد.', '/reservation/' || r.id);
  elsif p_decision = 'needs_changes' then
    why := app.require_reason(p_reason);
    perform app.reservation_transition(r.id, 'needs_changes', 'needs_changes', why, now() + make_interval(hours => app.setting(r.project_id, 'reservation.fix_hours', '24')::text::int));
    perform app.notify(r.customer_id, r.project_id, 'reservation', 'مستمسكاتك تحتاج إلى تعديل', why, '/reservation/' || r.id);
  elsif p_decision = 'reject' then
    why := app.require_reason(p_reason);
    perform app.close_reservation(r.id, 'rejected', 'rejected', why);
    perform app.notify(r.customer_id, r.project_id, 'reservation', 'تعذر قبول الحجز', why, '/reservation/' || r.id);
  else raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  update public.verification_requests set decided_at = now() where id = q;
  insert into public.verification_reviews(request_id, decision, reason, reviewer_id) values (q, p_decision, coalesce(why, p_reason), auth.uid());
  perform app.audit(r.project_id, 'reservation.' || p_decision, 'reservation', r.id::text, r.code, to_jsonb(r.status), null, coalesce(why, p_reason));
end $$;

-- مرجع الوقت للعدادات: ساعة الخادم لا ساعة الهاتف
create function public.server_now() returns timestamptz language sql stable set search_path = '' as $$ select now() $$;
