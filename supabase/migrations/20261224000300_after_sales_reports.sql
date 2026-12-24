-- خدمات ما بعد البيع (3/3): بوابة الملفات، العروض، التقارير، المنح
-- الدالة نفسها كما كانت، مع إضافة نوع service فقط
create or replace function public.authorize_file_access(p_kind text, p_id uuid, p_action text default 'view') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); pj uuid; owner uuid; path text; bkt text; ok boolean := false; perm text; sr public.service_requests; rid uuid;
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
  elsif p_kind = 'service' then
    select a.request_id, a.storage_path into rid, path from public.service_attachments a where a.id = p_id; select * into sr from public.service_requests where id = rid;
    pj := sr.project_id; bkt := 'services'; perm := 'services.read'; if app.request_role(sr) is not null then owner := u; end if;
  else raise exception 'INVALID_VALUE' using errcode='22023'; end if;
  ok := path is not null and (coalesce(owner = u, false) or app.has_perm(pj, perm));
  insert into public.document_access_logs(project_id, user_id, kind, object_id, action, allowed) values (pj, u, p_kind, p_id, p_action, ok);
  if not ok then
    if pj is not null then perform app.audit(pj, 'file.access_denied', p_kind, p_id::text, null, null, null, null, 'denied'); end if;
    return jsonb_build_object('allowed', false);
  end if;
  return jsonb_build_object('allowed', true, 'bucket', bkt, 'path', path);
end $$;

create view public.v_service_requests with (security_invoker = true) as
select r.*, c.name_ar as category_name, c.icon as category_icon, c.key as category_key, c.billing, i.name_ar as issue_name, p.number as property_number, p.block_id, b.name as block_name, p.street_id, s.name as street_name, t.name as team_name, k.full_name as technician_name,
  q.id as quote_id, q.code as quote_code, q.labor as quote_labor, q.parts as quote_parts, q.amount as quote_amount, q.currency as quote_currency, q.note as quote_note, q.valid_until as quote_valid_until, q.status as quote_status, app.charge_paid(q.id, null) as quote_paid,
  r.created_at + make_interval(hours => c.response_hours) as response_due_at, r.created_at + make_interval(hours => c.resolve_hours) as resolve_due_at,
  case when r.stage in ('closed','rejected','cancelled','awaiting_confirmation') then false when r.first_response_at is null and now() > r.created_at + make_interval(hours => c.response_hours) then true else now() > r.created_at + make_interval(hours => c.resolve_hours) end as is_late,
  r.stage not in ('closed','rejected','cancelled') as is_open, (select min(v.scheduled_at) from public.service_visits v where v.request_id = r.id and v.status = 'scheduled') as next_visit_at
from public.service_requests r left join public.service_categories c on c.id = r.category_id left join public.service_issue_types i on i.id = r.issue_type_id left join public.properties p on p.id = r.property_id left join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id
left join public.service_teams t on t.id = r.team_id left join public.service_technicians k on k.id = r.technician_id left join lateral (select * from public.service_quotes x where x.request_id = r.id and x.status <> 'superseded' order by x.created_at desc limit 1) q on true;
create view public.v_service_visits with (security_invoker = true) as
select v.*, r.code as request_code, r.contact_name, r.contact_phone, r.location, r.priority, r.stage, c.name_ar as category_name, p.number as property_number, b.name as block_name, s.name as street_name, k.full_name as technician_name
from public.service_visits v join public.service_requests r on r.id = v.request_id left join public.service_categories c on c.id = r.category_id left join public.properties p on p.id = r.property_id left join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id left join public.service_technicians k on k.id = v.technician_id;
create view public.v_property_warranties with (security_invoker = true) as
select w.*, p.number as property_number, b.name as block_name, k.code as contract_code, pr.full_name as owner_name, d.title as document_title, case when w.status = 'void' then 'void' when current_date > w.ends_on then 'expired' when current_date < w.starts_on then 'upcoming' else 'active' end as state
from public.property_warranties w left join public.properties p on p.id = w.property_id left join public.blocks b on b.id = p.block_id left join public.contracts k on k.id = w.contract_id left join public.profiles pr on pr.id = k.customer_id left join public.documents d on d.id = w.document_id;
create view public.v_service_teams with (security_invoker = true) as
select t.*, coalesce((select array_agg(c.category_id) from public.service_team_categories c where c.team_id = t.id),'{}') as category_ids, (select count(*) from public.service_technicians k where k.team_id = t.id and k.is_active) as technicians, (select count(*) from public.service_requests r where r.team_id = t.id and r.stage in ('team_assigned','in_progress')) as open_requests from public.service_teams t;
create view public.v_utility_meters with (security_invoker = true) as
select m.*, p.number as property_number, b.name as block_name, s.name as street_name, l.period as last_period, l.previous as last_previous, coalesce(l.current, m.initial_reading) as last_reading, l.consumption as last_consumption, l.read_on as last_read_on
from public.utility_meters m left join public.properties p on p.id = m.property_id left join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id left join lateral (select * from public.utility_readings r where r.meter_id = m.id order by r.period desc limit 1) l on true;
create view public.v_utility_bills with (security_invoker = true) as
select b.*, m.kind, m.number as meter_number, r.previous, r.current, r.consumption, r.read_on, p.number as property_number, k.name as block_name, pr.full_name as customer_name, x.paid, b.amount - x.paid as balance,
  case when b.voided_at is not null then 'void' when x.paid >= b.amount then 'paid' when b.due_date < current_date then 'overdue' when x.paid > 0 then 'partial' else 'unpaid' end as status
from public.utility_bills b left join public.utility_meters m on m.id = b.meter_id left join public.utility_readings r on r.id = b.reading_id left join public.properties p on p.id = b.property_id left join public.blocks k on k.id = p.block_id left join public.profiles pr on pr.id = b.customer_id cross join lateral (select app.charge_paid(null, b.id) as paid) x;
create view public.v_service_payments with (security_invoker = true) as
select y.*, pr.full_name as customer_name, q.code as quote_code, q.request_id, b.code as bill_code, b.property_id as bill_property_id, b.period as bill_period from public.service_payments y left join public.profiles pr on pr.id = y.customer_id left join public.service_quotes q on q.id = y.quote_id left join public.utility_bills b on b.id = y.bill_id;
create view public.v_visitor_passes with (security_invoker = true) as
select v.*, p.number as property_number, b.name as block_name, pr.full_name as requester_name, case when v.status in ('pending','approved') and now() > v.valid_to then 'expired' else v.status end as state from public.visitor_passes v left join public.properties p on p.id = v.property_id left join public.blocks b on b.id = p.block_id left join public.profiles pr on pr.id = v.requester_id;
create view public.v_resident_vehicles with (security_invoker = true) as
select v.*, p.number as property_number, b.name as block_name, pr.full_name as owner_name from public.resident_vehicles v left join public.properties p on p.id = v.property_id left join public.blocks b on b.id = p.block_id left join public.profiles pr on pr.id = v.owner_id;
create view public.v_property_residents with (security_invoker = true) as
select r.*, p.project_id, p.number as property_number, b.name as block_name, pr.full_name, pr.phone from public.property_residents r left join public.properties p on p.id = r.property_id left join public.blocks b on b.id = p.block_id left join public.profiles pr on pr.id = r.user_id;
-- عقارات المستخدم الحالي بصفته مالكاً أو ساكناً. لا تعيد شيئاً لغيره.
create function public.my_service_properties() returns table (id uuid, number text, block_name text, street_name text, type_name text, relation text, since date) language sql stable security definer set search_path = '' as $$
  select p.id, p.number, b.name, s.name, t.name_ar, case when p.id = any(app.my_owned_properties()) then 'owner' else (select r.relation from public.property_residents r where r.property_id = p.id and r.user_id = auth.uid()) end, app.my_since(p.id)
  from public.properties p join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id join public.property_types t on t.key = p.type_key where p.id = any(app.my_properties()) order by p.number $$;

-- ===== التقارير: مصدر واحد للشاشة وExcel والطباعة =====
create function public.get_service_report(p_project uuid, p_from date, p_to date, p_block uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare j jsonb; tz text;
begin
  if not app.has_perm(p_project,'services.reports') then perform app.require_perm(p_project, 'services.manage'); end if;
  if p_to < p_from or p_to - p_from > 1100 then raise exception 'INVALID_VALUE' using errcode='22023'; end if; select timezone into tz from public.projects where id = p_project;
  with r as materialized (select q.*, c.name_ar as cat, c.response_hours, c.resolve_hours, i.name_ar as issue, p.number, p.block_id, b.name as block, s.name as street, coalesce((select sum(x.total) from public.service_costs x where x.request_id = q.id),0) as cost,
      extract(epoch from q.first_response_at - q.created_at)/3600 as resp, extract(epoch from q.completed_at - q.created_at)/3600 as done, q.kind in ('maintenance','emergency') as fault
      from public.service_requests q join public.service_categories c on c.id = q.category_id left join public.service_issue_types i on i.id = q.issue_type_id join public.properties p on p.id = q.property_id join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id
      where q.project_id = p_project and (q.created_at at time zone tz)::date between p_from and p_to and (p_block is null or p.block_id = p_block)),
  f as (select * from r where fault and stage not in ('rejected','cancelled'))
  select jsonb_build_object('as_of', now(),
    'summary', (select jsonb_build_object('total', count(*), 'open', count(*) filter (where stage not in ('closed','rejected','cancelled')), 'closed', count(*) filter (where stage = 'closed'), 'cancelled', count(*) filter (where stage in ('rejected','cancelled')), 'awaiting', count(*) filter (where stage = 'awaiting_confirmation'),
        'emergency_open', count(*) filter (where priority = 'emergency' and stage not in ('closed','rejected','cancelled','awaiting_confirmation')), 'complaints', count(*) filter (where kind = 'complaint'), 'faults', count(*) filter (where fault),
        'warranty', count(*) filter (where coverage = 'warranty'), 'out_of_warranty', count(*) filter (where coverage = 'out_of_warranty'), 'free', count(*) filter (where coverage = 'free'), 'undecided', count(*) filter (where coverage is null and kind <> 'complaint' and stage not in ('rejected','cancelled')),
        'avg_response_hours', round(avg(resp)::numeric,1), 'avg_resolve_hours', round(avg(done)::numeric,1), 'late_response', count(*) filter (where coalesce(first_response_at, now()) > created_at + make_interval(hours => response_hours) and stage <> 'cancelled'), 'late_resolve', count(*) filter (where coalesce(completed_at, now()) > created_at + make_interval(hours => resolve_hours) and stage not in ('rejected','cancelled')),
        'rating_avg', round(avg(rating),2), 'rating_count', count(rating), 'reopened', count(*) filter (where reopened_count > 0), 'cost_total', coalesce(sum(cost),0), 'cost_warranty', coalesce(sum(cost) filter (where coverage = 'warranty'),0), 'cost_free', coalesce(sum(cost) filter (where coverage = 'free'),0), 'cost_paid', coalesce(sum(cost) filter (where coverage = 'out_of_warranty'),0),
        'quoted', coalesce((select sum(q.amount) from public.service_quotes q where q.status = 'approved' and q.request_id in (select id from r)),0), 'collected', coalesce((select sum(y.amount) from public.service_payments y join public.service_quotes q on q.id = y.quote_id where y.status = 'confirmed' and q.request_id in (select id from r)),0)) from r),
    'stages', coalesce((select jsonb_object_agg(stage, n) from (select stage, count(*) n from r group by 1) x),'{}'),
    'categories', coalesce((select jsonb_agg(x order by x.total desc) from (select cat as name, count(*) as total, count(*) filter (where stage = 'closed') as closed, coalesce(sum(cost),0) as cost, round(avg(rating),2) as rating, round(avg(done)::numeric,1) as resolve_hours from r group by 1) x),'[]'),
    'issues', coalesce((select jsonb_agg(x order by x.total desc) from (select cat as category, coalesce(issue,'—') as name, count(*) as total, count(*) filter (where coverage = 'warranty') as warranty, count(*) filter (where coverage = 'out_of_warranty') as out_of_warranty from f group by 1,2) x),'[]'),
    'properties', coalesce((select jsonb_agg(x order by x.total desc, x.cost desc) from (select property_id as id, number, block, street, count(*) as total, count(*) filter (where coverage = 'warranty') as warranty, coalesce(sum(cost),0) as cost, max(created_at) as last_at from f group by 1,2,3,4) x),'[]'),
    'areas', coalesce((select jsonb_agg(x order by x.total desc) from (select block, coalesce(street,'—') as street, count(*) as total, count(*) filter (where stage not in ('closed','rejected','cancelled')) as open, coalesce(sum(cost),0) as cost from r group by 1,2) x),'[]'),
    'teams', coalesce((select jsonb_agg(x order by x.done desc) from (select t.name, count(*) as total, count(*) filter (where r.completed_at is not null) as done, round(avg(r.done)::numeric,1) as resolve_hours, round(avg(r.rating),2) as rating, count(r.rating) as ratings, count(*) filter (where r.reopened_count > 0) as reopened, coalesce(sum(r.cost),0) as cost from r join public.service_teams t on t.id = r.team_id group by 1) x),'[]'),
    'ratings', (select jsonb_object_agg(g, (select count(*) from r where rating = g)) from generate_series(1,5) g),
    'months', (select jsonb_agg(jsonb_build_object('bucket', m::date, 'total', (select count(*) from r where date_trunc('month', r.created_at at time zone tz) = m), 'cost', (select coalesce(sum(cost),0) from r where date_trunc('month', r.created_at at time zone tz) = m)) order by m) from generate_series(date_trunc('month', p_from::timestamp), date_trunc('month', p_to::timestamp), interval '1 month') m)) into j;
  return j;
end $$;
create function public.log_service_export(p_project uuid, p_report text, p_filters jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.require_perm(p_project, 'services.reports'); perform app.audit(p_project, 'report.exported', 'report', p_report, p_report, null, p_filters); end $$;

grant select on public.v_service_requests, public.v_service_visits, public.v_property_warranties, public.v_service_teams, public.v_utility_meters, public.v_utility_bills, public.v_service_payments, public.v_visitor_passes, public.v_resident_vehicles, public.v_property_residents to authenticated, service_role;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('create_service_request','attach_service_file','add_service_comment','decide_service_quote','confirm_service','cancel_service_request','service_parts_used','review_service_request','set_service_priority','schedule_service_visit','finish_service_visit','diagnose_service','service_warranty_check','decide_service_coverage','send_service_quote','assign_service_team','start_service_work','complete_service_work','close_service_request','save_service_cost','remove_service_cost',
    'save_service_category','save_issue_type','save_service_team','save_technician','save_warranty_policy','issue_property_warranty','void_property_warranty','save_property_resident','request_visitor_pass','cancel_visitor_pass','decide_visitor_pass','use_visitor_pass','save_resident_vehicle','decide_resident_vehicle','save_utility_meter','save_utility_tariff','record_utility_reading','void_utility_bill','record_service_payment','decide_service_payment','publish_maintenance_notice','cancel_maintenance_notice','my_service_properties','get_service_report','log_service_export') loop
    execute format('revoke execute on function %s from public, anon', f.sig); execute format('grant execute on function %s to authenticated', f.sig); end loop; end $$;
