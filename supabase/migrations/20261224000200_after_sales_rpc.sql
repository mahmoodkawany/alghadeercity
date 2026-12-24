-- خدمات ما بعد البيع (2/3): العمليات. كل كتابة تمر من هنا، وكل دالة تتحقق من الصلاحية بنفسها.

-- ينقل الطلب إلى مرحلة ويسجلها ويخطر الساكن. الانتقالات المشروعة فقط.
create function app.service_move(p_request uuid, p_to text, p_note text, p_title text, p_body text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare r public.service_requests;
begin
  select * into r from public.service_requests where id = p_request for update;
  if not ((r.stage, p_to) in (('received','under_review'),('received','rejected'),('received','cancelled'),
    ('under_review','visit_scheduled'),('under_review','diagnosed'),('under_review','coverage_decided'),('under_review','team_assigned'),('under_review','completed'),('under_review','rejected'),('under_review','cancelled'),
    ('visit_scheduled','visit_scheduled'),('visit_scheduled','under_review'),('visit_scheduled','diagnosed'),('visit_scheduled','cancelled'),('visit_scheduled','rejected'),('diagnosed','coverage_decided'),('diagnosed','team_assigned'),('diagnosed','cancelled'),('diagnosed','rejected'),
    ('coverage_decided','coverage_decided'),('coverage_decided','team_assigned'),('coverage_decided','cancelled'),('coverage_decided','rejected'),('team_assigned','team_assigned'),('team_assigned','in_progress'),('team_assigned','cancelled'),
    ('in_progress','team_assigned'),('in_progress','completed'),('completed','awaiting_confirmation'),('awaiting_confirmation','closed'),('awaiting_confirmation','in_progress'))) then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.service_requests set stage = p_to, updated_at = now(), first_response_at = coalesce(first_response_at, case when p_to <> 'cancelled' and r.requester_id is distinct from auth.uid() then now() end),
    completed_at = case when p_to = 'completed' then now() when p_to = 'in_progress' then null else completed_at end, closed_at = case when p_to in ('closed','rejected','cancelled') then now() end where id = r.id;
  insert into public.service_events(request_id, stage, note, actor_id) values (r.id, p_to, nullif(btrim(coalesce(p_note,'')),''), auth.uid());
  if p_title is not null then perform app.notify(r.requester_id, r.project_id, 'service', p_title || ' — ' || r.code, coalesce(p_body, nullif(btrim(coalesce(p_note,'')),''), (select name_ar from public.service_categories where id = r.category_id)), '/service/' || r.id); end if;
end $$;
-- قبل الرفض أو الإلغاء: لا يُغلق طلب عليه مال، وتسقط عروضه ومواعيده
create function app.release_request(p_request uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if exists (select 1 from public.service_payments p join public.service_quotes q on q.id = p.quote_id where q.request_id = p_request and p.status in ('pending','confirmed')) then raise exception 'HAS_PENDING_MONEY' using errcode='22023'; end if;
  update public.service_quotes set status = 'superseded' where request_id = p_request and status in ('pending','approved'); update public.service_visits set status = 'cancelled' where request_id = p_request and status = 'scheduled';
end $$;
-- يقفل الطلب ويتحقق من صلاحية الموظف عليه
create function app.lock_request(p_request uuid, p_perm text) returns public.service_requests
language plpgsql volatile security definer set search_path = '' as $$
declare r public.service_requests;
begin
  select * into r from public.service_requests where id = p_request for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if p_perm = 'execute' then if not (app.has_perm(r.project_id,'services.manage') or coalesce(app.request_role(r),'') = 'technician') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  else perform app.require_perm(r.project_id, p_perm); end if;
  return r;
end $$;
create function app.active_warranty(p_property uuid) returns uuid language sql stable security definer set search_path = '' as $$ select id from public.property_warranties where property_id = p_property and status = 'active' $$;
-- رأي النظام للاسترشاد. القرار النهائي للإدارة.
create function app.warranty_check(p_property uuid, p_issue uuid, p_on date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare w public.property_warranties; i jsonb; until date;
begin
  select * into w from public.property_warranties where property_id = p_property and status = 'active';
  if not found then return jsonb_build_object('result','no_warranty'); end if;
  select x into i from jsonb_array_elements(w.coverage) x where x->>'issue_type_id' = p_issue::text;
  until := case when i->>'months' is not null then least(w.ends_on, (w.starts_on + make_interval(months => (i->>'months')::int))::date) else w.ends_on end;
  return jsonb_build_object('warranty_id', w.id, 'code', w.code, 'ends_on', until, 'result', case when p_on < w.starts_on or p_on > until then 'expired' when i is null then 'unlisted' when (i->>'covered')::boolean then 'covered' else 'excluded' end);
end $$;

-- ===== الساكن =====
create function public.create_service_request(p_property uuid, p_category uuid, p_issue uuid, p_location text, p_description text, p_priority text, p_preferred_at timestamptz, p_phone text, p_idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); c public.service_categories; pr public.properties; r public.service_requests; me public.profiles;
begin
  select * into r from public.service_requests where requester_id = u and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('id', r.id, 'code', r.code); end if;
  select * into pr from public.properties where id = p_property;
  if not found or not app.is_resident(p_property, u) then raise exception 'NOT_RESIDENT' using errcode='42501'; end if;
  if not app.services_enabled(pr.project_id) then raise exception 'SERVICE_DISABLED' using errcode='22023'; end if;
  select * into c from public.service_categories where id = p_category and project_id = pr.project_id and is_active;
  if not found or c.kind in ('permit','vehicle') then raise exception 'SERVICE_DISABLED' using errcode='22023'; end if;
  if p_issue is null and exists (select 1 from public.service_issue_types where category_id = c.id and is_active) then raise exception 'ISSUE_REQUIRED' using errcode='22023'; end if;
  if p_issue is not null and not exists (select 1 from public.service_issue_types where id = p_issue and category_id = c.id and is_active) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if char_length(btrim(coalesce(p_description,''))) < 5 then raise exception 'DESCRIPTION_REQUIRED' using errcode='22023'; end if;
  if c.kind <> 'emergency' and coalesce(p_priority,'normal') not in ('low','normal','high') then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  if p_preferred_at is not null and (p_preferred_at < now() or p_preferred_at > now() + interval '60 days') then raise exception 'INVALID_DATE' using errcode='22023'; end if;
  -- قفل على المستخدم كي يصمد الحد أمام التوازي. البلاغ الطارئ لا يُحجب.
  select * into me from public.profiles where id = u for update;
  if c.kind <> 'emergency' and (select count(*) from public.service_requests where requester_id = u and created_at > now() - interval '1 hour') >= app.setting(pr.project_id,'services.max_per_hour','10')::text::int then raise exception 'RATE_LIMITED' using errcode='22023'; end if;
  insert into public.service_requests(project_id, property_id, category_id, issue_type_id, kind, requester_id, contact_name, contact_phone, location, description, priority, preferred_at, coverage, warranty_id, idempotency_key, is_demo)
  values (pr.project_id, pr.id, c.id, p_issue, c.kind, u, me.full_name, coalesce(nullif(btrim(coalesce(p_phone,'')),''), me.phone), btrim(coalesce(p_location,'')), btrim(p_description), case when c.kind = 'emergency' then 'emergency' else coalesce(p_priority,'normal') end, p_preferred_at,
    case c.billing when 'free' then 'free' when 'paid' then 'out_of_warranty' end, case when c.billing = 'warranty' then app.active_warranty(pr.id) end, p_idempotency_key, pr.is_demo) returning * into r;
  insert into public.service_events(request_id, stage, actor_id) values (r.id, 'received', u);
  perform app.notify(u, r.project_id, 'service', 'استلمنا طلبك — ' || r.code, c.name_ar || '، القطعة ' || pr.number || '. نبلغك بكل تحديث.', '/service/' || r.id);
  return jsonb_build_object('id', r.id, 'code', r.code);
end $$;
create function public.attach_service_file(p_request uuid, p_path text, p_phase text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); r public.service_requests; ro text; o record; v uuid;
begin
  select * into r from public.service_requests where id = p_request for update; ro := app.request_role(r);
  if ro is null or (ro = 'resident' and r.requester_id <> u) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if ro = 'staff' and not app.has_perm(r.project_id,'services.manage') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if (ro = 'resident') <> (p_phase = 'report') then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  if r.stage in ('closed','rejected','cancelled') then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if p_path not like u::text || '/%' or p_path like '%..%' then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if (select count(*) from public.service_attachments where request_id = r.id) >= 30 then raise exception 'TOO_MANY_FILES' using errcode='22023'; end if;
  select metadata->>'mimetype' as mime, (metadata->>'size')::bigint as size into o from storage.objects where bucket_id = 'services' and name = p_path;
  if not found then raise exception 'FILE_NOT_UPLOADED' using errcode='22023'; end if;
  insert into public.service_attachments(request_id, phase, storage_path, mime, size_bytes, uploaded_by) values (r.id, p_phase, p_path, o.mime, o.size, u) returning id into v;
  return v;
end $$;
create function public.add_service_comment(p_request uuid, p_body text, p_internal boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); r public.service_requests; ro text; v uuid;
begin
  select * into r from public.service_requests where id = p_request; ro := app.request_role(r);
  if ro is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if ro = 'staff' and not app.has_perm(r.project_id,'services.manage') then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if ro = 'resident' and r.stage in ('closed','rejected','cancelled') then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  insert into public.service_comments(request_id, author_id, is_staff, is_internal, body) values (r.id, u, ro <> 'resident', ro <> 'resident' and coalesce(p_internal,false), btrim(p_body)) returning id into v;
  if ro <> 'resident' and not coalesce(p_internal,false) then perform app.notify(r.requester_id, r.project_id, 'service', 'رسالة من الإدارة — ' || r.code, left(btrim(p_body), 120), '/service/' || r.id); end if;
  return v;
end $$;
create function public.decide_service_quote(p_quote uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); q public.service_quotes; r public.service_requests;
begin
  select * into q from public.service_quotes where id = p_quote;
  select * into r from public.service_requests where id = q.request_id for update; select * into q from public.service_quotes where id = p_quote for update;
  -- صاحب الطلب وحده يوافق على كلفته
  if q.id is null or q.customer_id <> u then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if q.status <> 'pending' or r.stage in ('closed','rejected','cancelled') then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if q.valid_until < app.today(q.project_id) then raise exception 'QUOTE_EXPIRED' using errcode='22023'; end if;
  update public.service_quotes set status = case when p_approve then 'approved' else 'rejected' end, decision_note = nullif(btrim(coalesce(p_note,'')),''), decided_by = u, decided_at = now() where id = q.id;
  insert into public.service_events(request_id, stage, note, actor_id) values (r.id, case when p_approve then 'quote_approved' else 'quote_rejected' end, q.code || coalesce(': ' || nullif(btrim(coalesce(p_note,'')),''), ''), u);
  update public.service_requests set updated_at = now() where id = r.id;
  perform app.audit(q.project_id, case when p_approve then 'service.quote_approved' else 'service.quote_rejected' end, 'service_request', r.id::text, r.code, null, jsonb_build_object('quote', q.code, 'amount', q.amount));
end $$;
create function public.confirm_service(p_request uuid, p_solved boolean, p_rating int default null, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); r public.service_requests; n text;
begin
  select * into r from public.service_requests where id = p_request for update;
  if not found or r.requester_id <> u then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if r.stage <> 'awaiting_confirmation' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if p_solved then
    if p_rating is null or p_rating not between 1 and 5 then raise exception 'RATING_REQUIRED' using errcode='22023'; end if;
    update public.service_requests set rating = p_rating, rating_comment = nullif(btrim(coalesce(p_comment,'')),''), rated_at = now() where id = r.id;
    perform app.service_move(r.id, 'closed', 'أكد الساكن إنجاز الخدمة', null);
  else
    n := app.require_reason(p_comment); update public.service_requests set reopened_count = reopened_count + 1 where id = r.id;
    perform app.service_move(r.id, 'in_progress', 'أفاد الساكن بأن المشكلة لم تُحل: ' || n, null);
  end if;
end $$;
create function public.cancel_service_request(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); r public.service_requests; n text := app.require_reason(p_reason);
begin
  select * into r from public.service_requests where id = p_request for update;
  if not found or (r.requester_id <> u and not app.has_perm(r.project_id,'services.manage')) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  update public.service_requests set close_reason = n where id = r.id; perform app.release_request(r.id);
  perform app.service_move(r.id, 'cancelled', n, case when r.requester_id <> u then 'أُلغي طلبك' end);
  if r.requester_id <> u then perform app.audit(r.project_id, 'service.cancelled', 'service_request', r.id::text, r.code, null, null, n); end if;
end $$;
create function public.service_parts_used(p_request uuid) returns table (name text, quantity numeric) language plpgsql stable security definer set search_path = '' as $$
declare r public.service_requests;
begin
  select * into r from public.service_requests where id = p_request; if app.request_role(r) is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  return query select c.description, c.quantity from public.service_costs c where c.request_id = p_request and c.kind = 'part' order by c.created_at;
end $$;

-- ===== الإدارة: دورة الطلب =====
create function public.review_service_request(p_request uuid, p_action text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'services.manage'); n text;
begin
  if p_action = 'start' then
    if r.stage <> 'received' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
    perform app.service_move(r.id, 'under_review', p_note, 'طلبك قيد المراجعة');
  elsif p_action = 'reject' then n := app.require_reason(p_note); update public.service_requests set close_reason = n where id = r.id;
    perform app.release_request(r.id); perform app.service_move(r.id, 'rejected', n, 'تعذر قبول طلبك');
  else raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  perform app.audit(r.project_id, 'service.' || case when p_action = 'start' then 'review_started' else 'rejected' end, 'service_request', r.id::text, r.code, null, null, p_note);
end $$;
create function public.set_service_priority(p_request uuid, p_priority text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'services.manage');
begin
  update public.service_requests set priority = p_priority, updated_at = now() where id = r.id;
  perform app.audit(r.project_id, 'service.priority_changed', 'service_request', r.id::text, r.code, to_jsonb(r.priority), to_jsonb(p_priority));
end $$;
create function app.book_visit(r public.service_requests, p_kind text, p_at timestamptz, p_minutes int, p_technician uuid) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v uuid;
begin
  if p_at is null or p_at < now() - interval '10 minutes' or p_at > now() + interval '180 days' then raise exception 'INVALID_DATE' using errcode='22023'; end if;
  if p_technician is not null then
    perform 1 from public.service_technicians where id = p_technician and project_id = r.project_id and is_active for update; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
    if exists (select 1 from public.service_visits x where x.technician_id = p_technician and x.status = 'scheduled' and x.request_id <> r.id and tstzrange(x.scheduled_at, x.scheduled_at + make_interval(mins => x.minutes)) && tstzrange(p_at, p_at + make_interval(mins => p_minutes))) then raise exception 'TECHNICIAN_BUSY' using errcode='22023'; end if;
  end if;
  update public.service_visits set status = 'cancelled' where request_id = r.id and status = 'scheduled';
  insert into public.service_visits(request_id, project_id, kind, scheduled_at, minutes, technician_id, created_by) values (r.id, r.project_id, p_kind, p_at, p_minutes, p_technician, auth.uid()) returning id into v;
  return v;
end $$;
create function public.schedule_service_visit(p_request uuid, p_at timestamptz, p_minutes int default 60, p_technician uuid default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'services.manage'); v uuid;
begin
  v := app.book_visit(r, 'inspection', p_at, p_minutes, p_technician);
  if p_technician is not null then update public.service_requests set technician_id = p_technician, team_id = (select team_id from public.service_technicians where id = p_technician) where id = r.id; end if;
  perform app.service_move(r.id, 'visit_scheduled', p_note, 'تحدد موعد المعاينة', to_char(p_at at time zone 'Asia/Baghdad', 'YYYY-MM-DD HH24:MI') || coalesce('. ' || nullif(btrim(coalesce(p_note,'')),''), ''));
  perform app.audit(r.project_id, 'service.visit_scheduled', 'service_request', r.id::text, r.code, null, jsonb_build_object('at', p_at));
  return v;
end $$;
create function public.finish_service_visit(p_visit uuid, p_done boolean, p_report text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.service_visits; r public.service_requests; n text := app.require_reason(p_report);
begin
  select * into v from public.service_visits where id = p_visit; r := app.lock_request(v.request_id, 'execute'); select * into v from public.service_visits where id = p_visit for update;
  if v.status <> 'scheduled' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.service_visits set status = case when p_done then 'done' else 'missed' end, report = n, finished_at = now() where id = v.id;
  if v.kind = 'inspection' and r.stage = 'visit_scheduled' then
    if p_done then update public.service_requests set diagnosis = n where id = r.id; perform app.service_move(r.id, 'diagnosed', n, 'شُخصت المشكلة');
    else perform app.service_move(r.id, 'under_review', 'لم تتم المعاينة: ' || n, 'لم تتم المعاينة، ونحدد موعداً جديداً'); end if;
  end if;
end $$;
create function public.diagnose_service(p_request uuid, p_diagnosis text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'services.manage'); n text := app.require_reason(p_diagnosis);
begin
  update public.service_requests set diagnosis = n where id = r.id; perform app.service_move(r.id, 'diagnosed', n, 'شُخصت المشكلة');
end $$;
create function public.service_warranty_check(p_request uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.service_requests;
begin
  select * into r from public.service_requests where id = p_request; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; perform app.require_perm(r.project_id, 'services.read');
  return app.warranty_check(r.property_id, r.issue_type_id, (r.created_at at time zone 'Asia/Baghdad')::date);
end $$;
create function public.decide_service_coverage(p_request uuid, p_coverage text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'services.manage'); k text; n text := nullif(btrim(coalesce(p_note,'')),'');
begin
  if p_coverage not in ('warranty','out_of_warranty','free') then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  if r.kind = 'complaint' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if exists (select 1 from public.service_quotes where request_id = r.id and status = 'approved') then raise exception 'QUOTE_APPROVED' using errcode='22023'; end if;
  k := app.warranty_check(r.property_id, r.issue_type_id, (r.created_at at time zone 'Asia/Baghdad')::date)->>'result';
  if p_coverage = 'warranty' and k = 'no_warranty' then raise exception 'NO_WARRANTY' using errcode='22023'; end if;
  -- مخالفة رأي الضمان المسجل، أو الإصلاح على نفقة الإدارة، يلزمها سبب مكتوب
  if (p_coverage = 'warranty' and k <> 'covered') or (p_coverage = 'out_of_warranty' and k = 'covered') or p_coverage = 'free' then n := app.require_reason(n); end if;
  update public.service_quotes set status = 'superseded' where request_id = r.id and status = 'pending';
  update public.service_requests set coverage = p_coverage, coverage_note = n, warranty_id = case when p_coverage = 'warranty' then app.active_warranty(r.property_id) else warranty_id end where id = r.id;
  perform app.service_move(r.id, 'coverage_decided', n, case p_coverage when 'warranty' then 'طلبك مشمول بالضمان' when 'free' then 'الإصلاح على نفقة الإدارة' else 'طلبك خارج الضمان' end, case p_coverage when 'out_of_warranty' then 'نرسل لك تكلفة الإصلاح لتوافق عليها قبل التنفيذ.' else 'تُعالج المشكلة مجاناً.' end);
  perform app.audit(r.project_id, 'service.coverage_decided', 'service_request', r.id::text, r.code, to_jsonb(r.coverage), jsonb_build_object('coverage', p_coverage, 'system', k), n);
end $$;
create function public.send_service_quote(p_request uuid, p_labor bigint, p_parts bigint, p_note text, p_valid_until date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'services.quote'); v uuid; c text; d date := coalesce(p_valid_until, app.today(r.project_id) + app.setting(r.project_id,'services.quote_valid_days','7')::text::int);
begin
  if r.coverage is distinct from 'out_of_warranty' or r.stage not in ('under_review','diagnosed','coverage_decided') then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if exists (select 1 from public.service_quotes where request_id = r.id and status = 'approved') then raise exception 'QUOTE_APPROVED' using errcode='22023'; end if;
  if coalesce(p_labor,-1) < 0 or coalesce(p_parts,-1) < 0 or p_labor + p_parts <= 0 then raise exception 'INVALID_AMOUNT' using errcode='22023'; end if;
  if d < app.today(r.project_id) then raise exception 'INVALID_DATE' using errcode='22023'; end if;
  update public.service_quotes set status = 'superseded' where request_id = r.id and status = 'pending';
  insert into public.service_quotes(request_id, project_id, customer_id, labor, parts, currency, note, valid_until, created_by) values (r.id, r.project_id, r.requester_id, p_labor, p_parts, (select currency from public.projects where id = r.project_id), btrim(coalesce(p_note,'')), d, auth.uid()) returning id, code into v, c;
  if r.stage <> 'coverage_decided' then perform app.service_move(r.id, 'coverage_decided', 'خدمة مدفوعة', null); end if;
  insert into public.service_events(request_id, stage, note, actor_id) values (r.id, 'quote_sent', c || ': ' || to_char(p_labor + p_parts,'FM999,999,999,999'), auth.uid());
  perform app.notify(r.requester_id, r.project_id, 'service', 'تكلفة الإصلاح بانتظار موافقتك — ' || r.code, to_char(p_labor + p_parts,'FM999,999,999,999') || ' ' || (select currency from public.projects where id = r.project_id) || '، صالحة حتى ' || d, '/service/' || r.id);
  perform app.audit(r.project_id, 'service.quote_sent', 'service_request', r.id::text, r.code, null, jsonb_build_object('quote', c, 'amount', p_labor + p_parts));
  return v;
end $$;
create function public.assign_service_team(p_request uuid, p_team uuid, p_technician uuid default null, p_at timestamptz default null, p_minutes int default 60, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'services.manage'); t public.service_teams; k public.service_technicians;
begin
  select * into t from public.service_teams where id = p_team and project_id = r.project_id and is_active; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if p_technician is not null then select * into k from public.service_technicians where id = p_technician and project_id = r.project_id and is_active; if not found or k.team_id is distinct from t.id then raise exception 'TECHNICIAN_NOT_IN_TEAM' using errcode='22023'; end if; end if;
  if r.kind = 'complaint' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  -- لا تنفيذ قبل حسم التغطية، ولا إصلاح مدفوع قبل موافقة الساكن. الطارئ على نفقة الإدارة فوراً.
  if r.coverage is null then raise exception 'COVERAGE_REQUIRED' using errcode='22023'; end if;
  if r.coverage = 'out_of_warranty' and not exists (select 1 from public.service_quotes where request_id = r.id and status = 'approved') then raise exception 'QUOTE_NOT_APPROVED' using errcode='22023'; end if;
  update public.service_requests set team_id = t.id, technician_id = p_technician where id = r.id; r.team_id := t.id; r.technician_id := p_technician;
  if r.stage = 'visit_scheduled' then update public.service_visits set status = 'cancelled' where request_id = r.id and status = 'scheduled'; perform app.service_move(r.id, 'diagnosed', 'دون معاينة', null); end if;
  if p_at is not null then perform app.book_visit(r, 'repair', p_at, p_minutes, p_technician); end if;
  perform app.service_move(r.id, 'team_assigned', concat_ws('، ', t.name, k.full_name, nullif(btrim(coalesce(p_note,'')),'')), 'عُيّن الفريق المختص', concat_ws('، ', t.name, k.full_name) || coalesce('. الموعد ' || to_char(p_at at time zone 'Asia/Baghdad','YYYY-MM-DD HH24:MI'), ''));
  if k.user_id is not null then perform app.notify(k.user_id, r.project_id, 'service', 'مهمة جديدة — ' || r.code, left(r.description, 120), '/notifications'); end if;
  perform app.audit(r.project_id, 'service.team_assigned', 'service_request', r.id::text, r.code, null, jsonb_build_object('team', t.name, 'technician', k.full_name));
end $$;
create function public.start_service_work(p_request uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'execute');
begin if r.stage <> 'team_assigned' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if; perform app.service_move(r.id, 'in_progress', null, 'بدأ تنفيذ الصيانة'); end $$;
create function public.complete_service_work(p_request uuid, p_summary text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'execute'); n text := app.require_reason(p_summary);
begin
  -- الشكوى والمقترح يُنجزان بردّ مكتوب من الإدارة، وبقية الطلبات بعد التنفيذ
  if not (r.stage = 'in_progress' or (r.kind = 'complaint' and r.stage = 'under_review')) then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.service_requests set resolution = n where id = r.id; update public.service_visits set status = 'done', report = coalesce(report, n), finished_at = now() where request_id = r.id and status = 'scheduled';
  perform app.service_move(r.id, 'completed', n, null); perform app.service_move(r.id, 'awaiting_confirmation', null, case when r.kind = 'complaint' then 'ردّت الإدارة على رسالتك' else 'أُنجزت الخدمة، بانتظار تأكيدك' end, n);
end $$;
create function public.close_service_request(p_request uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'services.manage'); n text := app.require_reason(p_reason);
begin
  if r.stage <> 'awaiting_confirmation' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.service_requests set close_reason = n where id = r.id; perform app.service_move(r.id, 'closed', 'أغلقته الإدارة: ' || n, 'أُغلق طلبك'); perform app.audit(r.project_id, 'service.closed_by_staff', 'service_request', r.id::text, r.code, null, null, n);
end $$;
create function public.save_service_cost(p_request uuid, p_kind text, p_description text, p_quantity numeric, p_unit_cost bigint) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.service_requests := app.lock_request(p_request, 'execute'); v uuid;
begin
  if r.stage in ('received','rejected','cancelled') or (r.stage = 'closed' and not app.has_perm(r.project_id,'services.quote')) then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  insert into public.service_costs(request_id, kind, description, quantity, unit_cost, created_by) values (r.id, p_kind, btrim(p_description), p_quantity, p_unit_cost, auth.uid()) returning id into v;
  perform app.audit(r.project_id, 'service.cost_added', 'service_request', r.id::text, r.code, null, jsonb_build_object('kind', p_kind, 'description', p_description, 'quantity', p_quantity, 'unit_cost', p_unit_cost)); return v;
end $$;
create function public.remove_service_cost(p_cost uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.service_costs; r public.service_requests; n text := app.require_reason(p_reason);
begin
  select * into c from public.service_costs where id = p_cost; r := app.lock_request(c.request_id, 'services.quote'); delete from public.service_costs where id = c.id;
  perform app.audit(r.project_id, 'service.cost_removed', 'service_request', r.id::text, r.code, to_jsonb(c), null, n);
end $$;

-- ===== الإدارة: التعريفات =====
create function public.save_service_category(p_project uuid, p_id uuid, p_data jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; old public.service_categories;
begin
  perform app.require_perm(p_project, 'services.catalog');
  if v is null then
    insert into public.service_categories(project_id, key, name_ar, description_ar, icon, kind, scope, billing, response_hours, resolve_hours, sort)
    values (p_project, 'c_' || substr(replace(gen_random_uuid()::text,'-',''),1,10), btrim(p_data->>'name_ar'), coalesce(p_data->>'description_ar',''), coalesce(nullif(p_data->>'icon',''),'wrench'), case when p_data->>'kind' in ('service','complaint','emergency') then p_data->>'kind' else 'maintenance' end, coalesce(p_data->>'scope','unit'), coalesce(p_data->>'billing','warranty'),
      coalesce((p_data->>'response_hours')::int,24), coalesce((p_data->>'resolve_hours')::int,120), coalesce((p_data->>'sort')::int, (select coalesce(max(sort),0)+1 from public.service_categories where project_id = p_project))) returning id into v;
  else
    select * into old from public.service_categories where id = v and project_id = p_project for update; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
    update public.service_categories set name_ar = coalesce(btrim(p_data->>'name_ar'), name_ar), description_ar = coalesce(p_data->>'description_ar', description_ar), icon = coalesce(nullif(p_data->>'icon',''), icon), scope = coalesce(p_data->>'scope', scope), billing = coalesce(p_data->>'billing', billing),
      response_hours = coalesce((p_data->>'response_hours')::int, response_hours), resolve_hours = coalesce((p_data->>'resolve_hours')::int, resolve_hours), sort = coalesce((p_data->>'sort')::int, sort), is_active = coalesce((p_data->>'is_active')::boolean, is_active), updated_at = now() where id = v;
  end if;
  perform app.audit(p_project, 'service.category_saved', 'service_category', v::text, coalesce(p_data->>'name_ar', old.name_ar), case when old.id is null then null else to_jsonb(old) end, p_data); return v;
end $$;
create function public.save_issue_type(p_category uuid, p_id uuid, p_name text, p_active boolean default true) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; c public.service_categories;
begin
  select * into c from public.service_categories where id = p_category; perform app.require_perm(c.project_id, 'services.catalog');
  if v is null then insert into public.service_issue_types(category_id, name_ar, sort) values (c.id, btrim(p_name), (select coalesce(max(sort),0)+1 from public.service_issue_types where category_id = c.id)) returning id into v;
  else update public.service_issue_types set name_ar = btrim(p_name), is_active = p_active where id = v and category_id = c.id; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; end if;
  perform app.audit(c.project_id, 'service.issue_type_saved', 'service_category', c.id::text, c.name_ar, null, jsonb_build_object('issue', p_name, 'active', p_active)); return v;
end $$;
create function public.save_service_team(p_project uuid, p_id uuid, p_name text, p_phone text, p_external boolean, p_active boolean, p_categories uuid[]) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform app.require_perm(p_project, 'services.catalog');
  if v is null then insert into public.service_teams(project_id, name, phone, is_external) values (p_project, btrim(p_name), nullif(btrim(coalesce(p_phone,'')),''), p_external) returning id into v;
  else update public.service_teams set name = btrim(p_name), phone = nullif(btrim(coalesce(p_phone,'')),''), is_external = p_external, is_active = p_active where id = v and project_id = p_project; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; end if;
  delete from public.service_team_categories where team_id = v; insert into public.service_team_categories select v, c.id from public.service_categories c where c.project_id = p_project and c.id = any(p_categories);
  perform app.audit(p_project, 'service.team_saved', 'service_team', v::text, p_name); return v;
end $$;
create function public.save_technician(p_project uuid, p_id uuid, p_name text, p_phone text, p_specialty text, p_team uuid, p_user uuid, p_active boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform app.require_perm(p_project, 'services.catalog');
  if p_team is not null and not exists (select 1 from public.service_teams where id = p_team and project_id = p_project) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  -- ربط حساب بفني يكشف له طلبات فريقه، فلا يُربط إلا موظف منحه المدير دوراً في المشروع
  if p_user is not null and not exists (select 1 from public.user_roles where user_id = p_user and project_id = p_project) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if v is null then insert into public.service_technicians(project_id, full_name, phone, specialty, team_id, user_id) values (p_project, btrim(p_name), nullif(btrim(coalesce(p_phone,'')),''), coalesce(btrim(p_specialty),''), p_team, p_user) returning id into v;
  else update public.service_technicians set full_name = btrim(p_name), phone = nullif(btrim(coalesce(p_phone,'')),''), specialty = coalesce(btrim(p_specialty),''), team_id = p_team, user_id = p_user, is_active = p_active where id = v and project_id = p_project; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; end if;
  perform app.audit(p_project, 'service.technician_saved', 'service_technician', v::text, p_name); return v;
end $$;

-- ===== الضمان والسكان =====
create function public.save_warranty_policy(p_project uuid, p_id uuid, p_name text, p_months int, p_terms text, p_active boolean, p_items jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id;
begin
  perform app.require_perm(p_project, 'warranty.manage');
  if v is null then insert into public.warranty_policies(project_id, name, months, terms) values (p_project, btrim(p_name), p_months, coalesce(p_terms,'')) returning id into v;
  else update public.warranty_policies set name = btrim(p_name), months = p_months, terms = coalesce(p_terms,''), is_active = p_active where id = v and project_id = p_project; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; end if;
  delete from public.warranty_policy_items where policy_id = v;
  insert into public.warranty_policy_items(policy_id, issue_type_id, covered, months) select v, i.id, (x->>'covered')::boolean, (x->>'months')::int from jsonb_array_elements(coalesce(p_items,'[]')) x join public.service_issue_types i on i.id = (x->>'issue_type_id')::uuid join public.service_categories c on c.id = i.category_id and c.project_id = p_project;
  perform app.audit(p_project, 'warranty.policy_saved', 'warranty_policy', v::text, p_name, null, jsonb_build_object('months', p_months, 'items', jsonb_array_length(coalesce(p_items,'[]')))); return v;
end $$;
create function public.issue_property_warranty(p_property uuid, p_policy uuid, p_handover date, p_starts date default null, p_document uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare pr public.properties; k public.contracts; w public.warranty_policies; s date := coalesce(p_starts, p_handover); v uuid; cd text;
begin
  select * into pr from public.properties where id = p_property for update; perform app.require_perm(pr.project_id, 'warranty.manage');
  select * into k from public.contracts where property_id = pr.id and status in ('active','completed'); if not found then raise exception 'NOT_SOLD' using errcode='22023'; end if;
  select * into w from public.warranty_policies where id = p_policy and project_id = pr.project_id and is_active; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if p_handover > app.today(pr.project_id) or s < p_handover then raise exception 'INVALID_DATE' using errcode='22023'; end if;
  if p_document is not null and not exists (select 1 from public.documents where id = p_document and project_id = pr.project_id and property_id = pr.id) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if exists (select 1 from public.property_warranties where property_id = pr.id and status = 'active') then raise exception 'WARRANTY_EXISTS' using errcode='22023'; end if;
  insert into public.property_warranties(project_id, property_id, contract_id, policy_id, policy_name, handover_date, starts_on, ends_on, terms, coverage, document_id, created_by)
  values (pr.project_id, pr.id, k.id, w.id, w.name, p_handover, s, (s + make_interval(months => w.months))::date, w.terms,
    coalesce((select jsonb_agg(jsonb_build_object('issue_type_id', i.id, 'issue', i.name_ar, 'category', c.name_ar, 'covered', x.covered, 'months', x.months) order by c.sort, i.sort) from public.warranty_policy_items x join public.service_issue_types i on i.id = x.issue_type_id join public.service_categories c on c.id = i.category_id where x.policy_id = w.id),'[]'), p_document, auth.uid()) returning id, code into v, cd;
  perform app.notify(k.customer_id, pr.project_id, 'service', 'صدر ضمان عقارك — القطعة ' || pr.number, 'الضمان ' || cd || ' ساري حتى ' || (s + make_interval(months => w.months))::date, '/property-services/' || pr.id);
  perform app.audit(pr.project_id, 'warranty.issued', 'property', pr.id::text, pr.number, null, jsonb_build_object('code', cd, 'handover', p_handover, 'policy', w.name)); return v;
end $$;
create function public.void_property_warranty(p_warranty uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare w public.property_warranties; n text := app.require_reason(p_reason);
begin
  select * into w from public.property_warranties where id = p_warranty for update; perform app.require_perm(w.project_id, 'warranty.manage'); if w.status <> 'active' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.property_warranties set status = 'void', void_reason = n where id = w.id; perform app.audit(w.project_id, 'warranty.voided', 'property', w.property_id::text, w.code, null, null, n);
end $$;
create function public.save_property_resident(p_property uuid, p_phone text, p_relation text, p_pays boolean, p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
declare pr public.properties; u uuid; d text := regexp_replace(coalesce(p_phone,''),'\D','','g');
begin
  select * into pr from public.properties where id = p_property for update; perform app.require_perm(pr.project_id, 'warranty.manage');
  if not exists (select 1 from public.contracts where property_id = pr.id and status in ('active','completed')) then raise exception 'NOT_SOLD' using errcode='22023'; end if;
  d := regexp_replace(regexp_replace(d,'^00',''),'^0','964'); select p.id into u from public.profiles p join public.customers c on c.user_id = p.id and c.project_id = pr.project_id where regexp_replace(coalesce(p.phone,''),'\D','','g') = d;
  if u is null or d = '' then raise exception 'RESIDENT_NOT_REGISTERED' using errcode='22023'; end if;
  if exists (select 1 from public.contracts where property_id = pr.id and customer_id = u and status in ('active','completed')) then raise exception 'ALREADY_EXISTS' using errcode='22023'; end if;
  if p_pays and p_active then update public.property_residents set pays_utilities = false where property_id = pr.id and user_id <> u; end if;
  insert into public.property_residents(property_id, user_id, relation, pays_utilities, is_active, added_by) values (pr.id, u, p_relation, p_pays, p_active, auth.uid())
    on conflict (property_id, user_id) do update set relation = excluded.relation, pays_utilities = excluded.pays_utilities, since = case when public.property_residents.is_active then public.property_residents.since else current_date end, is_active = excluded.is_active;
  perform app.audit(pr.project_id, case when p_active then 'resident.saved' else 'resident.removed' end, 'property', pr.id::text, pr.number, null, jsonb_build_object('user', u, 'relation', p_relation));
end $$;

-- ===== الزوار والمركبات =====
create function public.request_visitor_pass(p_property uuid, p_name text, p_visitors int, p_plate text, p_from timestamptz, p_to timestamptz, p_note text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); pr public.properties; v uuid; auto boolean; cd text;
begin
  select * into pr from public.properties where id = p_property; if not found or not app.is_resident(p_property, u) then raise exception 'NOT_RESIDENT' using errcode='42501'; end if;
  if not app.services_enabled(pr.project_id) or not exists (select 1 from public.service_categories where project_id = pr.project_id and kind = 'permit' and is_active) then raise exception 'SERVICE_DISABLED' using errcode='22023'; end if;
  if p_to <= p_from or p_to < now() or p_from < now() - interval '1 hour' or p_to > p_from + interval '30 days' or p_from > now() + interval '60 days' then raise exception 'INVALID_DATE' using errcode='22023'; end if;
  perform 1 from public.profiles where id = u for update; if (select count(*) from public.visitor_passes where requester_id = u and created_at > now() - interval '1 hour') >= 20 then raise exception 'RATE_LIMITED' using errcode='22023'; end if;
  auto := app.setting(pr.project_id,'services.visitor_auto_approve','false') = 'true';
  -- رمز عشوائي لا تسلسلي: يُقرأ عند البوابة، فلا يجوز تخمينه
  loop cd := upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,8)); exit when not exists (select 1 from public.visitor_passes where code = cd); end loop;
  insert into public.visitor_passes(code, project_id, property_id, requester_id, visitor_name, visitors, plate, valid_from, valid_to, note, status) values (cd, pr.project_id, pr.id, u, btrim(p_name), p_visitors, nullif(btrim(coalesce(p_plate,'')),''), p_from, p_to, nullif(btrim(coalesce(p_note,'')),''), case when auto then 'approved' else 'pending' end) returning id into v;
  return v;
end $$;
create function public.cancel_visitor_pass(p_pass uuid) returns void language plpgsql security definer set search_path = '' as $$
begin update public.visitor_passes set status = 'cancelled' where id = p_pass and requester_id = app.require_user() and status in ('pending','approved'); if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; end $$;
create function public.decide_visitor_pass(p_pass uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v public.visitor_passes; n text;
begin
  select * into v from public.visitor_passes where id = p_pass for update; perform app.require_perm(v.project_id, 'services.manage'); if v.status <> 'pending' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if; if not p_approve then n := app.require_reason(p_note); end if;
  update public.visitor_passes set status = case when p_approve then 'approved' else 'rejected' end, decision_note = n, decided_by = auth.uid() where id = v.id;
  perform app.notify(v.requester_id, v.project_id, 'service', case when p_approve then 'وافقت الإدارة على تصريح الزائر' else 'رُفض تصريح الزائر' end, v.visitor_name || coalesce(': ' || n, ''), '/visitors'); perform app.audit(v.project_id, 'visitor.' || case when p_approve then 'approved' else 'rejected' end, 'visitor_pass', v.id::text, v.visitor_name, null, null, n);
end $$;
create function public.use_visitor_pass(p_project uuid, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.visitor_passes; ok boolean;
begin
  perform app.require_perm(p_project, 'services.manage'); select * into v from public.visitor_passes where project_id = p_project and code = upper(btrim(p_code)) for update; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  ok := v.status = 'approved' and now() between v.valid_from and v.valid_to; if ok then update public.visitor_passes set status = 'used', used_at = now() where id = v.id; perform app.notify(v.requester_id, v.project_id, 'service', 'وصل زائرك', v.visitor_name, '/visitors'); end if;
  return jsonb_build_object('allowed', ok, 'status', v.status, 'visitor_name', v.visitor_name, 'visitors', v.visitors, 'plate', v.plate, 'valid_from', v.valid_from, 'valid_to', v.valid_to, 'property', (select number from public.properties where id = v.property_id));
end $$;
create function public.save_resident_vehicle(p_property uuid, p_plate text, p_description text) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); pr public.properties; v uuid;
begin
  select * into pr from public.properties where id = p_property; if not found or not app.is_resident(p_property, u) then raise exception 'NOT_RESIDENT' using errcode='42501'; end if;
  if not app.services_enabled(pr.project_id) or not exists (select 1 from public.service_categories where project_id = pr.project_id and kind = 'vehicle' and is_active) then raise exception 'SERVICE_DISABLED' using errcode='22023'; end if;
  perform 1 from public.profiles where id = u for update; if (select count(*) from public.resident_vehicles where owner_id = u and status in ('pending','approved')) >= 10 then raise exception 'RATE_LIMITED' using errcode='22023'; end if;
  insert into public.resident_vehicles(project_id, property_id, owner_id, plate, description) values (pr.project_id, pr.id, u, upper(regexp_replace(btrim(p_plate),'\s+',' ','g')), coalesce(btrim(p_description),'')) returning id into v; return v;
end $$;
create function public.decide_resident_vehicle(p_vehicle uuid, p_status text, p_spot text default null, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v public.resident_vehicles; n text; mine boolean;
begin
  select * into v from public.resident_vehicles where id = p_vehicle for update; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  mine := v.owner_id = app.require_user() and p_status = 'removed'; if not mine then perform app.require_perm(v.project_id, 'services.manage'); end if;
  if p_status not in ('approved','rejected','removed') or v.status in ('removed','rejected') then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if; if p_status = 'rejected' then n := app.require_reason(p_note); end if;
  update public.resident_vehicles set status = p_status, parking_spot = case when mine then parking_spot else nullif(btrim(coalesce(p_spot,'')),'') end, decision_note = n where id = v.id;
  if not mine then perform app.notify(v.owner_id, v.project_id, 'service', case p_status when 'approved' then 'اعتُمدت مركبتك' when 'rejected' then 'رُفض تسجيل مركبتك' else 'أُزيلت مركبتك من السجل' end, v.plate || coalesce('، الموقف ' || nullif(btrim(coalesce(p_spot,'')),''), '') || coalesce(': ' || n, ''), '/vehicles'); perform app.audit(v.project_id, 'vehicle.' || p_status, 'vehicle', v.id::text, v.plate, null, null, n); end if;
end $$;

-- ===== الكهرباء والماء =====
create function public.save_utility_meter(p_property uuid, p_id uuid, p_kind text, p_number text, p_initial numeric, p_active boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare pr public.properties; v uuid := p_id;
begin
  select * into pr from public.properties where id = p_property; perform app.require_perm(pr.project_id, 'utilities.manage');
  if v is null then insert into public.utility_meters(project_id, property_id, kind, number, initial_reading) values (pr.project_id, pr.id, p_kind, btrim(p_number), coalesce(p_initial,0)) returning id into v;
  else update public.utility_meters set is_active = p_active where id = v and property_id = pr.id; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if; end if;
  perform app.audit(pr.project_id, 'utility.meter_saved', 'meter', v::text, p_number, null, jsonb_build_object('kind', p_kind, 'active', p_active)); return v;
end $$;
create function public.save_utility_tariff(p_project uuid, p_kind text, p_unit_price numeric, p_fixed_fee bigint, p_from date) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm(p_project, 'utilities.manage'); if p_unit_price is null or p_unit_price < 0 or p_fixed_fee < 0 or p_from is null then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  insert into public.utility_tariffs(project_id, kind, unit_price, fixed_fee, effective_from, created_by) values (p_project, p_kind, p_unit_price, p_fixed_fee, p_from, auth.uid()) on conflict (project_id, kind, effective_from) do update set unit_price = excluded.unit_price, fixed_fee = excluded.fixed_fee, created_by = excluded.created_by;
  perform app.audit(p_project, 'utility.tariff_saved', 'tariff', p_kind, p_kind, null, jsonb_build_object('unit_price', p_unit_price, 'fixed_fee', p_fixed_fee, 'from', p_from));
end $$;
create function app.utility_payer(p_property uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select user_id from public.property_residents where property_id = p_property and is_active and pays_utilities), (select customer_id from public.contracts where property_id = p_property and status in ('active','completed'))) $$;
create function public.record_utility_reading(p_meter uuid, p_period date, p_current numeric, p_read_on date, p_issue_bill boolean, p_due_date date default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare m public.utility_meters; last public.utility_readings; prev numeric; rd uuid; b uuid; t public.utility_tariffs; payer uuid; per date := date_trunc('month', p_period)::date; amt bigint; due date;
begin
  select * into m from public.utility_meters where id = p_meter for update; perform app.require_perm(m.project_id, 'utilities.manage'); if not m.is_active then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  select * into last from public.utility_readings where meter_id = m.id order by period desc limit 1; prev := coalesce(last.current, m.initial_reading);
  if last.period is not null and per <= last.period then raise exception 'READING_PERIOD_EXISTS' using errcode='22023'; end if; if per > app.today(m.project_id) or p_read_on > app.today(m.project_id) then raise exception 'INVALID_DATE' using errcode='22023'; end if;
  if p_current is null or p_current < prev then raise exception 'READING_TOO_LOW' using errcode='22023', detail = prev::text; end if;
  insert into public.utility_readings(meter_id, period, previous, current, read_on, created_by) values (m.id, per, prev, p_current, p_read_on, auth.uid()) returning id into rd;
  if p_issue_bill then
    select * into t from public.utility_tariffs where project_id = m.project_id and kind = m.kind and effective_from <= per order by effective_from desc limit 1; if not found then raise exception 'NO_TARIFF' using errcode='22023'; end if;
    payer := app.utility_payer(m.property_id); if payer is null then raise exception 'NOT_SOLD' using errcode='22023'; end if;
    amt := round((p_current - prev) * t.unit_price)::bigint + t.fixed_fee; due := coalesce(p_due_date, app.today(m.project_id) + app.setting(m.project_id,'utilities.due_days','14')::text::int);
    insert into public.utility_bills(project_id, property_id, meter_id, reading_id, customer_id, period, unit_price, fixed_fee, amount, currency, due_date, created_by) values (m.project_id, m.property_id, m.id, rd, payer, per, t.unit_price, t.fixed_fee, amt, (select currency from public.projects where id = m.project_id), due, auth.uid()) returning id into b;
    perform app.notify(payer, m.project_id, 'service', 'فاتورة ' || case m.kind when 'electricity' then 'الكهرباء' else 'الماء' end || ' عن ' || to_char(per,'YYYY-MM'), to_char(amt,'FM999,999,999,999') || ' ' || (select currency from public.projects where id = m.project_id) || '، التسديد حتى ' || due, '/property-services/' || m.property_id);
  end if;
  perform app.audit(m.project_id, 'utility.reading_recorded', 'meter', m.id::text, m.number, null, jsonb_build_object('period', per, 'current', p_current, 'bill', b)); return rd;
end $$;
create function public.void_utility_bill(p_bill uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare b public.utility_bills; n text := app.require_reason(p_reason);
begin
  select * into b from public.utility_bills where id = p_bill for update; perform app.require_perm(b.project_id, 'utilities.manage'); if b.voided_at is not null then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if exists (select 1 from public.service_payments where bill_id = b.id and status in ('pending','confirmed')) then raise exception 'HAS_PENDING_MONEY' using errcode='22023'; end if;
  update public.utility_bills set voided_at = now(), void_reason = n where id = b.id; perform app.audit(b.project_id, 'utility.bill_voided', 'bill', b.id::text, b.code, null, null, n);
end $$;
create function public.record_service_payment(p_quote uuid, p_bill uuid, p_amount bigint, p_method text, p_reference text, p_note text, p_idempotency_key uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare pj uuid; cust uuid; total bigint; cur char(3); v uuid; busy bigint; x public.service_payments;
begin
  if num_nonnulls(p_quote, p_bill) <> 1 then raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  if p_quote is not null then select project_id, customer_id, amount, currency into pj, cust, total, cur from public.service_quotes where id = p_quote and status = 'approved' for update;
  else select project_id, customer_id, amount, currency into pj, cust, total, cur from public.utility_bills where id = p_bill and voided_at is null for update; end if;
  if pj is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if; perform app.require_perm(pj, 'payments.create');
  select * into x from public.service_payments where idempotency_key = p_idempotency_key; if found then if x.amount <> p_amount or x.quote_id is distinct from p_quote or x.bill_id is distinct from p_bill then raise exception 'IDEMPOTENCY_CONFLICT' using errcode='22023'; end if; return x.id; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'INVALID_AMOUNT' using errcode='22023'; end if; if p_method in ('check','bank_transfer') and coalesce(btrim(p_reference),'') = '' then raise exception 'REFERENCE_REQUIRED' using errcode='22023'; end if;
  select coalesce(sum(amount),0) into busy from public.service_payments where status in ('pending','confirmed') and (quote_id = p_quote or bill_id = p_bill); if p_amount > total - busy then raise exception 'AMOUNT_EXCEEDS_BALANCE' using errcode='22023'; end if;
  insert into public.service_payments(project_id, customer_id, quote_id, bill_id, amount, currency, method, external_ref, note, created_by, idempotency_key) values (pj, cust, p_quote, p_bill, p_amount, cur, p_method, nullif(btrim(coalesce(p_reference,'')),''), nullif(btrim(coalesce(p_note,'')),''), auth.uid(), p_idempotency_key) returning id into v;
  perform app.audit(pj, 'service_payment.recorded', 'service_payment', v::text, null, null, jsonb_build_object('amount', p_amount, 'method', p_method)); return v;
end $$;
create function public.decide_service_payment(p_payment uuid, p_approve boolean, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare p public.service_payments; n text;
begin
  select * into p from public.service_payments where id = p_payment for update; perform app.require_perm(p.project_id, 'payments.approve'); if p.status <> 'pending' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if app.setting(p.project_id,'finance.four_eyes','true') = 'true' and p.created_by = auth.uid() then raise exception 'FOUR_EYES' using errcode='42501'; end if; if not p_approve then n := app.require_reason(p_reason); end if;
  update public.service_payments set status = case when p_approve then 'confirmed' else 'rejected' end, decision_note = n, decided_by = auth.uid(), decided_at = now() where id = p.id;
  if p_approve then perform app.notify(p.customer_id, p.project_id, 'service', 'تأكد استلام دفعتك — ' || p.code, to_char(p.amount,'FM999,999,999,999') || ' ' || p.currency, coalesce('/service/' || (select request_id from public.service_quotes where id = p.quote_id), '/property-services/' || (select property_id from public.utility_bills where id = p.bill_id))); end if;
  perform app.audit(p.project_id, 'service_payment.' || case when p_approve then 'confirmed' else 'rejected' end, 'service_payment', p.id::text, p.code, null, jsonb_build_object('amount', p.amount), n);
end $$;
create function public.publish_maintenance_notice(p_project uuid, p_category uuid, p_block uuid, p_title text, p_body text, p_starts timestamptz, p_ends timestamptz) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; n int := 0; u uuid;
begin
  perform app.require_perm(p_project, 'services.manage'); if p_ends <= p_starts or p_ends < now() then raise exception 'INVALID_DATE' using errcode='22023'; end if;
  if (p_category is not null and not exists (select 1 from public.service_categories where id = p_category and project_id = p_project)) or (p_block is not null and not exists (select 1 from public.blocks where id = p_block and project_id = p_project)) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  insert into public.maintenance_notices(project_id, category_id, block_id, title, body, starts_at, ends_at, created_by) values (p_project, p_category, p_block, btrim(p_title), btrim(coalesce(p_body,'')), p_starts, p_ends, auth.uid()) returning id into v;
  for u in select distinct x.uid from (select c.customer_id uid, c.property_id from public.contracts c where c.project_id = p_project and c.status in ('active','completed') union select r.user_id, r.property_id from public.property_residents r where r.is_active) x join public.properties p on p.id = x.property_id and p.project_id = p_project where p_block is null or p.block_id = p_block loop
    if app.notify(u, p_project, 'service', 'صيانة مجدولة: ' || btrim(p_title), to_char(p_starts at time zone 'Asia/Baghdad','YYYY-MM-DD HH24:MI') || coalesce('. ' || nullif(btrim(coalesce(p_body,'')),''), ''), '/services', 'notice:' || v || ':' || u) then n := n + 1; end if; end loop;
  update public.maintenance_notices set recipients = n where id = v; perform app.audit(p_project, 'maintenance.notice_published', 'maintenance_notice', v::text, p_title, null, jsonb_build_object('recipients', n)); return v;
end $$;
create function public.cancel_maintenance_notice(p_notice uuid) returns void language plpgsql security definer set search_path = '' as $$
declare n public.maintenance_notices;
begin select * into n from public.maintenance_notices where id = p_notice for update; perform app.require_perm(n.project_id, 'services.manage'); update public.maintenance_notices set status = 'cancelled' where id = n.id; perform app.audit(n.project_id, 'maintenance.notice_cancelled', 'maintenance_notice', n.id::text, n.title); end $$;

-- مهمة كل ساعة: إغلاق ما لم يؤكده الساكن، وإنهاء العروض المنقضية
create function app.run_services_hourly() returns int language plpgsql volatile security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select q.id, app.setting(q.project_id,'services.auto_close_days','7')::text::int d from public.service_requests q where q.stage = 'awaiting_confirmation' and q.updated_at < now() - make_interval(days => app.setting(q.project_id,'services.auto_close_days','7')::text::int) for update skip locked loop
    update public.service_requests set close_reason = 'إغلاق تلقائي' where id = r.id; perform app.service_move(r.id, 'closed', 'أُغلق تلقائياً بعد ' || r.d || ' أيام دون رد', 'أُغلق طلبك تلقائياً'); n := n + 1; end loop;
  update public.service_quotes q set status = 'expired' where q.status = 'pending' and q.valid_until < app.today(q.project_id); return n;
end $$;
do $$ begin if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.schedule('alghadeer-services', '7 * * * *', 'select app.run_services_hourly()'); end if; end $$;
