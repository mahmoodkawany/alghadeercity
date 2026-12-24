-- دوال الأمن: الحارس، الساكن، الإدارة. كل قرار دخول يُتخذ هنا لا في التطبيق.

-- ===== أدوات داخلية =====
create function app.fail(p_code text, p_detail text default null) returns void language plpgsql set search_path = '' as $$
begin raise exception '%', p_code using errcode = '22023', detail = coalesce(p_detail, ''); end $$;

-- حارس مفعّل، دخل بكلمة المرور (لا برمز OTP)، وبعد آخر إنهاء للجلسات
create function app.require_guard() returns public.security_guards language plpgsql stable security definer set search_path = '' as $$
declare u uuid := app.require_user(); g public.security_guards;
begin
  select * into g from public.security_guards where id = u;
  if not found then raise exception 'NOT_A_GUARD' using errcode = '42501'; end if;
  if not g.is_active then raise exception 'ACCOUNT_DISABLED' using errcode = '42501'; end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a
      where a ->> 'method' = 'password' and (g.sessions_revoked_at is null or (a ->> 'timestamp')::bigint > floor(extract(epoch from g.sessions_revoked_at)))) then
    raise exception 'SESSION_REVOKED' using errcode = '28000'; end if;
  return g;
end $$;
create function app.guard_gate(p_guard uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select gate_id from public.guard_gate_assignments where guard_id = p_guard and to_at is null $$;
create function app.local_time(p_project uuid) returns time language sql stable security definer set search_path = '' as $$
  select (now() at time zone timezone)::time from public.projects where id = p_project $$;
-- نافذة قد تعبر منتصف الليل
create function app.in_window(p_now time, p_from time, p_to time, p_grace int) returns boolean language sql immutable set search_path = '' as $$
  select case when p_from = p_to then true else
    mod((extract(epoch from p_now)::int - extract(epoch from p_from)::int + p_grace * 60 + 172800), 86400)
    <= mod((extract(epoch from p_to)::int - extract(epoch from p_from)::int + 86400), 86400) + 2 * p_grace * 60 end $$;
-- سبب منع العمل على البوابة الآن، أو null
create function app.duty_block(g public.security_guards, p_gate uuid) returns text language plpgsql stable security definer set search_path = '' as $$
declare gt public.compound_gates; pol public.visitor_policies; t time := app.local_time(g.project_id);
begin
  if p_gate is null then return 'NO_GATE'; end if;
  select * into gt from public.compound_gates where id = p_gate; select * into pol from public.visitor_policies where project_id = g.project_id;
  if not gt.is_open then return 'GATE_CLOSED'; end if;
  if gt.opens_at is not null and not app.in_window(t, gt.opens_at, gt.closes_at, 0) then return 'GATE_HOURS'; end if;
  if pol.enforce_shift_hours and not app.in_window(t, g.shift_start, g.shift_end, pol.shift_grace_minutes) then return 'OUTSIDE_SHIFT_HOURS'; end if;
  return null;
end $$;
-- يشترط مناوبة مفتوحة على البوابة المخصصة حالياً
create function app.require_duty(out g public.security_guards, out gate uuid, out shift uuid) language plpgsql stable security definer set search_path = '' as $$
declare b text;
begin
  g := app.require_guard(); gate := app.guard_gate(g.id); b := app.duty_block(g, gate);
  if b is not null then perform app.fail(b); end if;
  select s.id into shift from public.guard_shifts s where s.guard_id = g.id and s.ended_at is null and s.gate_id = gate;
  if shift is null then perform app.fail('NOT_ON_SHIFT'); end if;
end $$;

create function app.authorized_users(p_property uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select customer_id from public.contracts where property_id = p_property and status in ('active','completed')
  union select user_id from public.property_residents where property_id = p_property and is_active and can_invite $$;
create function app.person_name(p_user uuid, p_project uuid) returns text language sql stable security definer set search_path = '' as $$
  select full_name from public.profiles where id = p_user and (p_user = (select auth.uid()) or app.has_perm(p_project,'security.read') or app.has_perm(p_project,'services.read')) $$;
grant execute on function app.person_name(uuid,uuid) to authenticated, service_role;
create function app.open_entry(p_pass uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select i.id from public.visitor_access_logs i where i.pass_id = p_pass and i.direction = 'in' and not exists (select 1 from public.visitor_access_logs o where o.entry_id = i.id) order by i.at desc limit 1 $$;
create function app.place(p_property uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('property', p.number, 'block', b.name, 'street', s.name) from public.properties p join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id where p.id = p_property $$;

-- سبب رفض التصريح على بوابة معينة، أو null إن كان صالحاً. REVIEW وBLOCKED تعني مراجعة الإدارة.
create function app.pass_block(v public.visitor_passes, p_gate uuid) returns text language sql stable security definer set search_path = '' as $$
  select case
    when v.status = 'cancelled' then 'CANCELLED' when v.status = 'rejected' then 'REJECTED'
    when v.valid_to < now() then 'EXPIRED'
    when v.max_uses is not null and v.uses_count >= v.max_uses then 'USED_UP'
    when v.valid_from > now() then 'NOT_YET'
    when v.gate_id is not null and v.gate_id <> p_gate then 'WRONG_GATE'
    when not app.can_invite(v.property_id, v.requester_id) then 'HOST_NOT_AUTHORIZED'
    when exists (select 1 from public.visitor_profiles x where x.id = v.visitor_id and x.is_blocked) then 'BLOCKED'
    when v.status = 'pending' then 'REVIEW' end $$;

create function app.remember_vehicle(p_project uuid, p_plate text, p_name text, p_property uuid) returns void language sql volatile security definer set search_path = '' as $$
  insert into public.visitor_vehicles(project_id, plate, last_visitor, property_id) select p_project, btrim(p_plate), p_name, p_property where coalesce(btrim(p_plate),'') <> ''
  on conflict (project_id, plate) do update set visits = public.visitor_vehicles.visits + 1, last_seen = now(), last_visitor = excluded.last_visitor, property_id = excluded.property_id $$;

-- ===== الحارس =====
create function public.guard_me() returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard(); gid uuid := app.guard_gate(g.id);
begin
  update public.security_guards set last_login_at = now() where id = g.id and (last_login_at is null or last_login_at < now() - interval '10 minutes');
  return jsonb_build_object('id', g.id, 'project_id', g.project_id, 'full_name', g.full_name, 'phone', g.phone, 'employee_no', g.employee_no, 'photo_path', g.photo_path, 'is_active', g.is_active,
    'shift_type', g.shift_type, 'shift_start', g.shift_start, 'shift_end', g.shift_end, 'blocked', app.duty_block(g, gid),
    'gate', (select jsonb_build_object('id', id, 'name', name, 'number', number, 'is_open', is_open, 'kind', kind) from public.compound_gates where id = gid),
    'shift', (select jsonb_build_object('id', id, 'started_at', started_at, 'gate_id', gate_id) from public.guard_shifts where guard_id = g.id and ended_at is null),
    'offline_instructions', app.setting(g.project_id,'security.offline_instructions','""'), 'security_phone', app.setting(g.project_id,'contact.security','""'));
end $$;

create function public.guard_start_shift() returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard(); gid uuid := app.guard_gate(g.id); b text := app.duty_block(g, app.guard_gate(g.id)); v uuid;
begin
  if b is not null then perform app.fail(b); end if;
  perform 1 from public.security_guards where id = g.id for update;
  select id into v from public.guard_shifts where guard_id = g.id and ended_at is null; if v is not null then return v; end if;
  insert into public.guard_shifts(project_id, guard_id, gate_id) values (g.project_id, g.id, gid) returning id into v;
  perform app.audit(g.project_id, 'security.shift_started', 'guard_shift', v::text, g.employee_no);
  return v;
end $$;
create function public.guard_end_shift(p_note text default null) returns void language plpgsql volatile security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard(); v uuid;
begin
  update public.guard_shifts set ended_at = now(), end_reason = 'guard', handover_note = nullif(btrim(coalesce(p_note,'')),'') where guard_id = g.id and ended_at is null returning id into v;
  if v is null then perform app.fail('NOT_ON_SHIFT'); end if;
  perform app.audit(g.project_id, 'security.shift_ended', 'guard_shift', v::text, g.employee_no);
end $$;
create function public.guard_shift_history() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard();
begin
  return jsonb_build_object(
    'shifts', coalesce((select jsonb_agg(x order by x.started_at desc) from (select s.id, s.started_at, s.ended_at, s.handover_note, c.name as gate_name,
        (select count(*) from public.visitor_access_logs l where l.shift_id = s.id and l.direction <> 'denied') as operations
      from public.guard_shifts s join public.compound_gates c on c.id = s.gate_id where s.guard_id = g.id order by s.started_at desc limit 30) x), '[]'),
    -- ملاحظة تسليم آخر مناوبة على البوابة نفسها
    'handover', (select jsonb_build_object('note', s.handover_note, 'at', s.ended_at, 'by', y.full_name) from public.guard_shifts s join public.security_guards y on y.id = s.guard_id
      where s.gate_id = app.guard_gate(g.id) and s.guard_id <> g.id and s.handover_note is not null and s.ended_at > now() - interval '2 days' order by s.ended_at desc limit 1));
end $$;

create function public.guard_dashboard() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard(); gid uuid := app.guard_gate(g.id); tz text; d0 timestamptz;
begin
  select timezone into tz from public.projects where id = g.project_id; d0 := date_trunc('day', now() at time zone tz) at time zone tz;
  return jsonb_build_object(
    'visitors', (select coalesce(sum(visitors),0) from public.visitor_access_logs where gate_id = gid and direction = 'in' and at >= d0),
    'entries', (select count(*) from public.visitor_access_logs where gate_id = gid and direction = 'in' and at >= d0),
    'exits', (select count(*) from public.visitor_access_logs where gate_id = gid and direction = 'out' and at >= d0),
    'upcoming', (select count(*) from public.visitor_passes where project_id = g.project_id and status = 'approved' and uses_count = 0 and valid_to > now() and valid_from < d0 + interval '1 day' and (gate_id is null or gate_id = gid)),
    'recent', coalesce((select jsonb_agg(x order by x.at desc) from (select l.id, l.direction, l.visitor_name, l.visitors, l.at, p.number as property from public.visitor_access_logs l left join public.properties p on p.id = l.property_id
      where l.gate_id = gid and l.direction <> 'denied' order by l.at desc limit 10) x), '[]'));
end $$;

-- يقرأ الرمز (QR أو رقم التصريح) ويعيد النتيجة دون تسجيل دخول
create function public.guard_scan(p_input text) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d record; v public.visitor_passes; t text := btrim(coalesce(p_input,'')); e uuid; why text; res jsonb; who text;
begin
  select * into d from app.require_duty();
  if t like 'AGP1:%' then select p.* into v from public.visitor_passes p join public.visitor_pass_tokens k on k.pass_id = p.id where k.token = substr(t, 6) and p.project_id = (d.g).project_id;
  else select * into v from public.visitor_passes where code = upper(t) and project_id = (d.g).project_id; end if;
  if v.id is null then
    insert into public.visitor_access_logs(project_id, gate_id, guard_id, shift_id, direction, deny_reason) values ((d.g).project_id, d.gate, (d.g).id, d.shift, 'denied', 'NOT_FOUND');
    perform app.audit((d.g).project_id, 'security.scan', 'visitor_pass', null, null, null, null, 'NOT_FOUND', 'denied');
    return jsonb_build_object('result','red','mode','entry','reason','NOT_FOUND');
  end if;
  e := app.open_entry(v.id);
  if e is null then why := app.pass_block(v, d.gate); end if;
  if why is not null and why not in ('REVIEW','BLOCKED') then
    if not exists (select 1 from public.visitor_access_logs where pass_id = v.id and direction = 'denied' and deny_reason = why and gate_id = d.gate and at > now() - interval '1 minute') then
      insert into public.visitor_access_logs(project_id, gate_id, guard_id, shift_id, direction, pass_id, property_id, visitor_name, visitors, plate, visit_type, deny_reason)
        values (v.project_id, d.gate, (d.g).id, d.shift, 'denied', v.id, v.property_id, v.visitor_name, v.visitors, v.plate, v.visit_type, why);
    end if;
    perform app.audit(v.project_id, 'security.scan', 'visitor_pass', v.id::text, v.code, null, null, why, 'denied');
    -- لا تُكشف بيانات العقار أو الزائر في الرفض
    return jsonb_build_object('result','red','mode','entry','reason', why, 'code', v.code,
      'valid_from', case when why = 'NOT_YET' then v.valid_from end, 'gate_name', case when why = 'WRONG_GATE' then (select name from public.compound_gates where id = v.gate_id) end);
  end if;
  perform app.audit(v.project_id, 'security.scan', 'visitor_pass', v.id::text, v.code, null, null, why);
  select full_name into who from public.profiles where id = v.requester_id;
  res := jsonb_build_object('result', case when why is null then 'green' else 'yellow' end, 'mode', case when e is null then 'entry' else 'exit' end, 'reason', why, 'entry_id', e,
    'pass_id', v.id, 'code', v.code, 'visitor_name', v.visitor_name, 'visitors', v.visitors, 'plate', v.plate, 'visit_type', v.visit_type, 'valid_from', v.valid_from, 'valid_to', v.valid_to,
    'host', who, 'note', v.note) || app.place(v.property_id);
  if e is null and why is null then
    perform app.notify(v.requester_id, v.project_id, 'security', 'وصل زائرك إلى البوابة', v.visitor_name, '/visitors', 'arrive:' || v.id || ':' || v.uses_count);
  end if;
  return res;
end $$;

create function public.guard_confirm_entry(p_input text) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare d record; v public.visitor_passes; t text := btrim(coalesce(p_input,'')); why text; l uuid; u uuid;
begin
  select * into d from app.require_duty();
  if t like 'AGP1:%' then select p.* into v from public.visitor_passes p join public.visitor_pass_tokens k on k.pass_id = p.id where k.token = substr(t, 6) and p.project_id = (d.g).project_id for update of p;
  else select * into v from public.visitor_passes where code = upper(t) and project_id = (d.g).project_id for update; end if;
  if v.id is null then perform app.fail('NOT_FOUND'); end if;
  if app.open_entry(v.id) is not null then perform app.fail('ALREADY_INSIDE'); end if;
  why := app.pass_block(v, d.gate); if why is not null then perform app.fail(why); end if;
  insert into public.visitor_access_logs(project_id, gate_id, guard_id, shift_id, direction, pass_id, property_id, visitor_name, visitors, plate, visit_type)
    values (v.project_id, d.gate, (d.g).id, d.shift, 'in', v.id, v.property_id, v.visitor_name, v.visitors, v.plate, v.visit_type) returning id into l;
  update public.visitor_passes set uses_count = uses_count + 1, used_at = now(), status = case when max_uses is not null and uses_count + 1 >= max_uses then 'used' else status end where id = v.id;
  update public.visitor_profiles set visits = visits + 1, last_visit_at = now() where id = v.visitor_id;
  perform app.remember_vehicle(v.project_id, v.plate, v.visitor_name, v.property_id);
  perform app.notify(v.requester_id, v.project_id, 'security', 'دخل زائرك', v.visitor_name || ' — ' || (select name from public.compound_gates where id = d.gate), '/visitors');
  perform app.audit(v.project_id, 'security.entry', 'visitor_pass', v.id::text, v.code);
  return l;
end $$;

create function public.guard_confirm_exit(p_entry uuid) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare d record; i public.visitor_access_logs; l uuid; u uuid;
begin
  select * into d from app.require_duty();
  select * into i from public.visitor_access_logs where id = p_entry and direction = 'in' and project_id = (d.g).project_id;
  if not found then perform app.fail('NOT_FOUND'); end if;
  begin
    insert into public.visitor_access_logs(project_id, gate_id, guard_id, shift_id, direction, pass_id, approval_id, property_id, entry_id, visitor_name, visitors, plate, visit_type)
      values (i.project_id, d.gate, (d.g).id, d.shift, 'out', i.pass_id, i.approval_id, i.property_id, i.id, i.visitor_name, i.visitors, i.plate, i.visit_type) returning id into l;
  exception when unique_violation then perform app.fail('ALREADY_EXITED'); end;
  u := coalesce((select requester_id from public.visitor_passes where id = i.pass_id), (select decided_by from public.visitor_approval_requests where id = i.approval_id));
  if u is not null then perform app.notify(u, i.project_id, 'security', 'غادر زائرك', i.visitor_name, '/visitors'); end if;
  perform app.audit(i.project_id, 'security.exit', 'access_log', l::text, i.visitor_name);
  return l;
end $$;

create function public.guard_inside(p_q text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard(); q text := upper(btrim(coalesce(p_q,'')));
begin
  if not exists (select 1 from public.guard_shifts where guard_id = g.id and ended_at is null) then perform app.fail('NOT_ON_SHIFT'); end if;
  return coalesce((select jsonb_agg(x order by x.at desc) from (
    select i.id, i.visitor_name, i.visitors, i.plate, i.at, coalesce(v.code, a.code) as code, p.number as property, c.name as gate_name
    from public.visitor_access_logs i left join public.visitor_passes v on v.id = i.pass_id left join public.visitor_approval_requests a on a.id = i.approval_id
      left join public.properties p on p.id = i.property_id join public.compound_gates c on c.id = i.gate_id
    where i.project_id = g.project_id and i.direction = 'in' and not exists (select 1 from public.visitor_access_logs o where o.entry_id = i.id)
      and (q = '' or upper(coalesce(v.code, a.code,'')) = q or p.number = q or upper(coalesce(i.plate,'')) like '%'||q||'%' or upper(i.visitor_name) like '%'||q||'%')
    order by i.at desc limit 100) x), '[]');
end $$;

create function public.guard_find_property(p_number text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d record;
begin
  select * into d from app.require_duty();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'reachable', exists (select 1 from app.authorized_users(p.id))) || app.place(p.id))
    from public.properties p where p.project_id = (d.g).project_id and p.number = btrim(p_number)), '[]');
end $$;

create function public.guard_request_entry(p_property uuid, p_name text, p_phone text, p_visitors int, p_plate text, p_reason text) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare d record; v uuid; u uuid; n int := 0; mins int; ph text := nullif(regexp_replace(coalesce(p_phone,''),'\D','','g'),'');
begin
  select * into d from app.require_duty();
  perform 1 from public.properties where id = p_property and project_id = (d.g).project_id for update; if not found then perform app.fail('NOT_FOUND'); end if;
  if char_length(btrim(coalesce(p_name,''))) < 2 or char_length(btrim(coalesce(p_reason,''))) < 2 or coalesce(p_visitors,0) not between 1 and 50 then perform app.fail('INVALID_VALUE'); end if;
  if ph is not null and exists (select 1 from public.visitor_profiles where project_id = (d.g).project_id and phone = ph and is_blocked) then perform app.fail('BLOCKED'); end if;
  update public.visitor_approval_requests set status = 'expired' where property_id = p_property and status = 'pending' and expires_at < now();
  if (select count(*) from public.visitor_approval_requests where property_id = p_property and created_at > now() - interval '1 hour') >= 6 then perform app.fail('RATE_LIMITED'); end if;
  select approval_minutes into mins from public.visitor_policies where project_id = (d.g).project_id;
  insert into public.visitor_approval_requests(project_id, gate_id, guard_id, property_id, visitor_name, visitor_phone, visitors, plate, reason, expires_at)
    values ((d.g).project_id, d.gate, (d.g).id, p_property, btrim(p_name), ph, p_visitors, nullif(btrim(coalesce(p_plate,'')),''), btrim(p_reason), now() + make_interval(mins => mins)) returning id into v;
  for u in select * from app.authorized_users(p_property) loop
    perform app.notify(u, (d.g).project_id, 'security', 'زائر ينتظر موافقتك', btrim(p_name) || ' — ' || btrim(p_reason), '/visitors'); n := n + 1; end loop;
  if n = 0 then perform app.fail('NO_RESIDENT_ACCOUNT'); end if;
  perform app.audit((d.g).project_id, 'security.walkin_requested', 'approval', v::text, btrim(p_name));
  return v;
end $$;

create function public.guard_approvals() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard();
begin
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select a.id, a.code, a.visitor_name, a.visitors, a.plate, a.reason, a.created_at, a.expires_at, p.number as property,
      case when a.status = 'pending' and a.expires_at < now() then 'expired' else a.status end as status, a.decision_note
    from public.visitor_approval_requests a join public.properties p on p.id = a.property_id
    where a.gate_id = app.guard_gate(g.id) and a.created_at > now() - interval '12 hours' order by a.created_at desc limit 30) x), '[]');
end $$;

create function public.guard_cancel_request(p_request uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare d record;
begin
  select * into d from app.require_duty();
  update public.visitor_approval_requests set status = 'cancelled' where id = p_request and gate_id = d.gate and status in ('pending','approved');
  if not found then perform app.fail('NOT_FOUND'); end if;
end $$;

create function public.guard_confirm_walkin(p_request uuid) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare d record; a public.visitor_approval_requests; l uuid; u uuid; mins int;
begin
  select * into d from app.require_duty();
  select * into a from public.visitor_approval_requests where id = p_request and gate_id = d.gate for update;
  if not found then perform app.fail('NOT_FOUND'); end if;
  if a.status <> 'approved' then perform app.fail(case when a.status = 'used' then 'ALREADY_INSIDE' else 'APPROVAL_REQUIRED' end); end if;
  select approval_minutes into mins from public.visitor_policies where project_id = a.project_id;
  if a.decided_at < now() - make_interval(mins => mins * 3) then perform app.fail('EXPIRED'); end if;
  insert into public.visitor_access_logs(project_id, gate_id, guard_id, shift_id, direction, approval_id, property_id, visitor_name, visitors, plate)
    values (a.project_id, d.gate, (d.g).id, d.shift, 'in', a.id, a.property_id, a.visitor_name, a.visitors, a.plate) returning id into l;
  update public.visitor_approval_requests set status = 'used' where id = a.id;
  perform app.remember_vehicle(a.project_id, a.plate, a.visitor_name, a.property_id);
  for u in select * from app.authorized_users(a.property_id) loop perform app.notify(u, a.project_id, 'security', 'دخل زائرك', a.visitor_name, '/visitors'); end loop;
  perform app.audit(a.project_id, 'security.entry', 'approval', a.id::text, a.code);
  return l;
end $$;

create function public.guard_history(p_q text default null, p_status text default 'all', p_date date default null, p_gate uuid default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard(); gid uuid := app.guard_gate(g.id); q text := upper(btrim(coalesce(p_q,''))); tz text;
begin
  select timezone into tz from public.projects where id = g.project_id;
  return coalesce((select jsonb_agg(x order by x.at desc) from (
    select l.id, l.direction, l.visitor_name, l.visitors, l.plate, l.at, l.deny_reason, coalesce(v.code, a.code) as code, p.number as property, c.name as gate_name, c.id as gate_id,
      (l.direction = 'in' and not exists (select 1 from public.visitor_access_logs o where o.entry_id = l.id)) as inside
    from public.visitor_access_logs l left join public.visitor_passes v on v.id = l.pass_id left join public.visitor_approval_requests a on a.id = l.approval_id
      left join public.properties p on p.id = l.property_id join public.compound_gates c on c.id = l.gate_id
    where l.project_id = g.project_id and (l.gate_id = gid or l.guard_id = g.id) and l.at > now() - interval '30 days'
      and (p_gate is null or l.gate_id = p_gate) and (p_date is null or (l.at at time zone tz)::date = p_date)
      and (q = '' or upper(coalesce(v.code, a.code,'')) = q or p.number = q or upper(l.visitor_name) like '%'||q||'%')
      and (p_status = 'all' or (p_status = 'denied' and l.direction = 'denied') or (p_status = 'out' and l.direction = 'out') or (p_status = 'in' and l.direction = 'in')
        or (p_status = 'inside' and l.direction = 'in' and not exists (select 1 from public.visitor_access_logs o where o.entry_id = l.id)))
    order by l.at desc limit 200) x), '[]');
end $$;

create function public.guard_report_incident(p_kind text, p_note text) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare g public.security_guards := app.require_guard(); v uuid; u uuid;
begin
  if (select count(*) from public.security_incidents where guard_id = g.id and created_at > now() - interval '1 hour') >= 20 then perform app.fail('RATE_LIMITED'); end if;
  insert into public.security_incidents(project_id, gate_id, guard_id, kind, note) values (g.project_id, app.guard_gate(g.id), g.id, p_kind, btrim(p_note)) returning id into v;
  for u in select distinct ur.user_id from public.user_roles ur join public.role_permissions rp on rp.role_key = ur.role_key and rp.permission_key = 'security.manage' where ur.project_id = g.project_id loop
    perform app.notify(u, g.project_id, 'security', 'بلاغ أمني من البوابة', left(btrim(p_note), 120), '/notifications'); end loop;
  perform app.audit(g.project_id, 'security.incident', 'incident', v::text, p_kind);
  return v;
end $$;

-- ===== الساكن =====
create function public.create_visitor_pass(p_property uuid, p_name text, p_phone text, p_visitors int, p_type text, p_plate text, p_from timestamptz, p_to timestamptz, p_gate uuid default null, p_multi boolean default false, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); pr public.properties; pol public.visitor_policies; v uuid; cd text; vis uuid; review boolean; multi boolean := coalesce(p_multi,false) or p_type = 'recurring';
  ph text := nullif(regexp_replace(coalesce(p_phone,''),'\D','','g'),'');
begin
  select * into pr from public.properties where id = p_property; if not found or not app.is_resident(pr.id, u) then raise exception 'NOT_RESIDENT' using errcode='42501'; end if;
  if not app.can_invite(pr.id, u) then raise exception 'INVITE_NOT_ALLOWED' using errcode='42501'; end if;
  if not app.services_enabled(pr.project_id) then perform app.fail('FEATURE_DISABLED'); end if;
  select * into pol from public.visitor_policies where project_id = pr.project_id;
  if char_length(btrim(coalesce(p_name,''))) < 2 or coalesce(p_visitors,0) not between 1 and 50 or p_type is null then perform app.fail('INVALID_VALUE'); end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to <= now() or p_from > now() + interval '90 days' then perform app.fail('INVALID_DATE'); end if;
  if p_to - p_from > (case when p_type = 'recurring' then make_interval(days => pol.max_recurring_days) else make_interval(hours => pol.max_valid_hours) end) then perform app.fail('PASS_TOO_LONG'); end if;
  if multi and not pol.allow_multi_entry then perform app.fail('MULTI_ENTRY_DISABLED'); end if;
  if p_gate is not null and not exists (select 1 from public.compound_gates where id = p_gate and project_id = pr.project_id) then perform app.fail('NOT_FOUND'); end if;
  perform 1 from public.profiles where id = u for update;
  if (select count(*) from public.visitor_passes where requester_id = u and created_at > now() - interval '1 day') >= pol.max_passes_per_day then perform app.fail('RATE_LIMITED'); end if;
  if ph is not null then insert into public.visitor_profiles(project_id, phone, full_name) values (pr.project_id, ph, btrim(p_name)) on conflict (project_id, phone) do update set full_name = excluded.full_name returning id into vis; end if;
  review := pol.review_all or p_visitors > pol.review_above_persons;
  loop cd := upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,8)); exit when not exists (select 1 from public.visitor_passes where code = cd); end loop;
  insert into public.visitor_passes(code, project_id, property_id, requester_id, visitor_name, visitor_phone, visitors, visit_type, plate, valid_from, valid_to, gate_id, max_uses, visitor_id, note, status)
    values (cd, pr.project_id, pr.id, u, btrim(p_name), ph, p_visitors, p_type, nullif(btrim(coalesce(p_plate,'')),''), p_from, p_to, p_gate, case when multi then null else 1 end, vis, nullif(btrim(coalesce(p_note,'')),''), case when review then 'pending' else 'approved' end) returning id into v;
  insert into public.visitor_pass_tokens(pass_id, requester_id) values (v, u);
  perform app.audit(pr.project_id, 'visitor.created', 'visitor_pass', v::text, cd);
  return v;
end $$;
-- الإصدار السابق من التطبيق يبقى يعمل
create or replace function public.request_visitor_pass(p_property uuid, p_name text, p_visitors int, p_plate text, p_from timestamptz, p_to timestamptz, p_note text default null) returns uuid language sql security definer set search_path = '' as $$
  select public.create_visitor_pass(p_property, p_name, null, p_visitors, case when p_visitors > 5 then 'group' else 'family' end, p_plate, p_from, p_to, null, false, p_note) $$;
alter table public.visitor_policies alter column max_valid_hours set default 168;
update public.visitor_policies set max_valid_hours = 168;

create or replace function public.cancel_visitor_pass(p_pass uuid) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); v public.visitor_passes;
begin
  select * into v from public.visitor_passes where id = p_pass for update;
  if v.id is null or not (v.requester_id = u or v.property_id = any(app.my_owned_properties()) or app.has_perm(v.project_id,'security.manage')) or v.status not in ('pending','approved') then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  update public.visitor_passes set status = 'cancelled' where id = v.id;
  perform app.notify(v.requester_id, v.project_id, 'security', 'أُلغي تصريح الزائر', v.visitor_name, '/visitors', 'cancel:' || v.id);
  perform app.audit(v.project_id, 'visitor.cancelled', 'visitor_pass', v.id::text, v.code);
end $$;

create or replace function public.decide_visitor_pass(p_pass uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare v public.visitor_passes; n text;
begin
  select * into v from public.visitor_passes where id = p_pass for update;
  if not (app.has_perm(v.project_id,'security.manage')) then perform app.require_perm(v.project_id, 'services.manage'); end if;
  if v.status <> 'pending' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if; if not p_approve then n := app.require_reason(p_note); end if;
  update public.visitor_passes set status = case when p_approve then 'approved' else 'rejected' end, decision_note = n, decided_by = auth.uid() where id = v.id;
  perform app.notify(v.requester_id, v.project_id, 'security', case when p_approve then 'وافقت الإدارة على تصريح الزائر' else 'رُفض تصريح الزائر' end, v.visitor_name || coalesce(': ' || n, ''), '/visitors');
  perform app.audit(v.project_id, 'visitor.' || case when p_approve then 'approved' else 'rejected' end, 'visitor_pass', v.id::text, v.visitor_name, null, null, n);
end $$;

-- التحقق اليدوي القديم من اللوحة يبقى، ويحترم عدد مرات الدخول
create or replace function public.use_visitor_pass(p_project uuid, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.visitor_passes; ok boolean;
begin
  if not app.has_perm(p_project,'security.manage') then perform app.require_perm(p_project, 'services.manage'); end if;
  select * into v from public.visitor_passes where project_id = p_project and code = upper(btrim(p_code)) for update; if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  ok := v.status = 'approved' and now() between v.valid_from and v.valid_to and (v.max_uses is null or v.uses_count < v.max_uses);
  if ok then update public.visitor_passes set uses_count = uses_count + 1, used_at = now(), status = case when max_uses is not null and uses_count + 1 >= max_uses then 'used' else status end where id = v.id;
    perform app.notify(v.requester_id, v.project_id, 'security', 'وصل زائرك', v.visitor_name, '/visitors'); perform app.audit(p_project, 'security.manual_check', 'visitor_pass', v.id::text, v.code); end if;
  return jsonb_build_object('allowed', ok, 'status', v.status, 'visitor_name', v.visitor_name, 'visitors', v.visitors, 'plate', v.plate, 'valid_from', v.valid_from, 'valid_to', v.valid_to, 'property', (select number from public.properties where id = v.property_id));
end $$;

create function public.decide_walkin(p_request uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); a public.visitor_approval_requests;
begin
  select * into a from public.visitor_approval_requests where id = p_request for update;
  if a.id is null or not app.can_invite(a.property_id, u) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if a.status <> 'pending' then perform app.fail('ALREADY_DECIDED'); end if;
  if a.expires_at < now() then perform app.fail('EXPIRED'); end if;
  update public.visitor_approval_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = u, decided_at = now(), decision_note = nullif(btrim(coalesce(p_note,'')),'') where id = a.id;
  perform app.notify(a.guard_id, a.project_id, 'security', case when p_approve then 'وافق الساكن على الدخول' else 'رفض الساكن الدخول' end, a.visitor_name || ' — ' || (select number from public.properties where id = a.property_id), '/walkin');
  perform app.audit(a.project_id, 'visitor.walkin_' || case when p_approve then 'approved' else 'rejected' end, 'approval', a.id::text, a.code);
end $$;

create function public.my_visit_places() returns table (id uuid, number text, block_name text, street_name text, project_id uuid) language sql stable security definer set search_path = '' as $$
  select p.id, p.number, b.name, s.name, p.project_id from public.properties p join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id where p.id = any(app.my_invite_properties()) order by p.number $$;

-- صفحة التصريح المشارَك: من يملك الرمز العشوائي فقط
create function public.public_pass(p_token text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when v.status in ('cancelled','rejected') or v.valid_to < now() then jsonb_build_object('state', case when v.status in ('cancelled','rejected') then v.status else 'expired' end, 'code', v.code)
  else jsonb_build_object('state', case when v.status = 'approved' and app.open_entry(v.id) is not null then 'inside' else v.status end, 'code', v.code, 'visitor_name', v.visitor_name, 'visitors', v.visitors,
    'valid_from', v.valid_from, 'valid_to', v.valid_to, 'gate_name', (select name from public.compound_gates where id = v.gate_id), 'project', (select name from public.projects where id = v.project_id), 'token', k.token) || app.place(v.property_id) end
  from public.visitor_pass_tokens k join public.visitor_passes v on v.id = k.pass_id where k.token = p_token $$;

-- ===== الإدارة =====
create function public.save_gate(p_project uuid, p_id uuid, p_name text, p_number int, p_kind text, p_open boolean, p_lng double precision, p_lat double precision, p_opens time, p_closes time, p_note text default '') returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := p_id; u uuid;
begin
  perform app.require_perm(p_project, 'security.manage');
  if exists (select 1 from public.compound_gates where project_id = p_project and number = p_number and id is distinct from p_id) then perform app.fail('ALREADY_EXISTS'); end if;
  if v is null then insert into public.compound_gates(project_id, name, number, kind, is_open, lng, lat, opens_at, closes_at, note) values (p_project, btrim(p_name), p_number, p_kind, p_open, p_lng, p_lat, p_opens, p_closes, coalesce(p_note,'')) returning id into v;
  else update public.compound_gates set name = btrim(p_name), number = p_number, kind = p_kind, is_open = p_open, lng = p_lng, lat = p_lat, opens_at = p_opens, closes_at = p_closes, note = coalesce(p_note,'') where id = v and project_id = p_project; if not found then perform app.fail('NOT_FOUND'); end if; end if;
  perform app.audit(p_project, 'gate.saved', 'gate', v::text, p_name, null, jsonb_build_object('open', p_open, 'kind', p_kind));
  return v;
end $$;

create function app.kill_sessions(p_user uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.security_guards set sessions_revoked_at = now() where id = p_user;
  delete from public.device_tokens where user_id = p_user;
  if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
end $$;
-- حساب لا يملك إلا صفة الحارس: لا يُعاد تعيين كلمة مرور حساب ساكن أو موظف من هنا
create function app.only_guard(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.user_roles where user_id = p_user) and not exists (select 1 from public.reservations where customer_id = p_user)
    and not exists (select 1 from public.contracts where customer_id = p_user) and not exists (select 1 from public.property_residents where user_id = p_user) and not exists (select 1 from public.customers where user_id = p_user) $$;

create function app.guard_photo_ok(p_path text) returns boolean language sql stable security definer set search_path = '' as $$
  select p_path is null or (split_part(p_path,'/',1) = (select auth.uid())::text and exists (select 1 from storage.objects where bucket_id = 'guards' and name = p_path)) $$;

-- تُستدعى من الدالة الخادمية guard-admin بعد إنشاء المستخدم مباشرة، بصلاحية المسؤول نفسه
create function public.register_guard(p_project uuid, p_user uuid, p_name text, p_employee_no text, p_gate uuid, p_shift_type text, p_start time, p_end time, p_active boolean, p_notes text, p_photo text) returns void language plpgsql security definer set search_path = '' as $$
declare ph text;
begin
  perform app.require_perm(p_project, 'security.guards');
  select phone into ph from auth.users where id = p_user and created_at > now() - interval '5 minutes' and last_sign_in_at is null;
  if ph is null or p_user = auth.uid() or not app.only_guard(p_user) or exists (select 1 from public.security_guards where id = p_user) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  if exists (select 1 from public.security_guards where project_id = p_project and employee_no = btrim(p_employee_no)) then perform app.fail('EMPLOYEE_NO_EXISTS'); end if;
  if not exists (select 1 from public.compound_gates where id = p_gate and project_id = p_project) then perform app.fail('NOT_FOUND'); end if;
  if not app.guard_photo_ok(p_photo) then perform app.fail('INVALID_VALUE'); end if;
  update public.profiles set full_name = btrim(p_name), is_active = p_active where id = p_user;
  insert into public.security_guards(id, project_id, full_name, phone, employee_no, photo_path, shift_type, shift_start, shift_end, is_active, admin_notes, created_by)
    values (p_user, p_project, btrim(p_name), ph, btrim(p_employee_no), p_photo, p_shift_type, p_start, p_end, p_active, coalesce(p_notes,''), auth.uid());
  insert into public.guard_gate_assignments(guard_id, gate_id, assigned_by) values (p_user, p_gate, auth.uid());
  perform app.audit(p_project, 'guard.created', 'guard', p_user::text, btrim(p_name), null, jsonb_build_object('employee_no', btrim(p_employee_no), 'gate', p_gate));
end $$;

-- تراجع عن مستخدم أُنشئ للتو ولم يكتمل تسجيله حارساً
create function public.discard_new_guard_user(p_project uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm(p_project, 'security.guards');
  if not exists (select 1 from auth.users where id = p_user and created_at > now() - interval '5 minutes' and last_sign_in_at is null) or p_user = auth.uid() or not app.only_guard(p_user) or exists (select 1 from public.security_guards where id = p_user) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  delete from public.profiles where id = p_user;
end $$;

create function app.managed_guard(p_guard uuid) returns public.security_guards language plpgsql volatile security definer set search_path = '' as $$
declare g public.security_guards;
begin
  select * into g from public.security_guards where id = p_guard for update;
  perform app.require_perm(g.project_id, 'security.guards');
  return g;
end $$;

create function public.update_guard(p_guard uuid, p_name text, p_employee_no text, p_shift_type text, p_start time, p_end time, p_notes text, p_photo text default null) returns void language plpgsql security definer set search_path = '' as $$
declare g public.security_guards := app.managed_guard(p_guard);
begin
  if exists (select 1 from public.security_guards where project_id = g.project_id and employee_no = btrim(p_employee_no) and id <> g.id) then perform app.fail('EMPLOYEE_NO_EXISTS'); end if;
  if not app.guard_photo_ok(p_photo) then perform app.fail('INVALID_VALUE'); end if;
  update public.security_guards set full_name = btrim(p_name), employee_no = btrim(p_employee_no), shift_type = p_shift_type, shift_start = p_start, shift_end = p_end, admin_notes = coalesce(p_notes,''), photo_path = coalesce(p_photo, photo_path), updated_at = now() where id = g.id;
  update public.profiles set full_name = btrim(p_name) where id = g.id;
  perform app.audit(g.project_id, 'guard.updated', 'guard', g.id::text, btrim(p_name));
end $$;

create function public.assign_guard_gate(p_guard uuid, p_gate uuid) returns void language plpgsql security definer set search_path = '' as $$
declare g public.security_guards := app.managed_guard(p_guard); n text;
begin
  select name into n from public.compound_gates where id = p_gate and project_id = g.project_id; if n is null then perform app.fail('NOT_FOUND'); end if;
  if app.guard_gate(g.id) = p_gate then return; end if;
  update public.guard_gate_assignments set to_at = now() where guard_id = g.id and to_at is null;
  insert into public.guard_gate_assignments(guard_id, gate_id, assigned_by) values (g.id, p_gate, auth.uid());
  update public.guard_shifts set ended_at = now(), end_reason = 'admin' where guard_id = g.id and ended_at is null;
  perform app.notify(g.id, g.project_id, 'security', 'تغيرت بوابتك', 'بوابتك الآن: ' || n, '/');
  perform app.audit(g.project_id, 'guard.gate_changed', 'guard', g.id::text, g.full_name, null, jsonb_build_object('gate', p_gate));
end $$;

create function public.set_guard_active(p_guard uuid, p_active boolean, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare g public.security_guards := app.managed_guard(p_guard); r text := app.require_reason(p_reason);
begin
  update public.security_guards set is_active = p_active, updated_at = now() where id = g.id;
  update public.profiles set is_active = p_active where id = g.id;
  if not p_active then update public.guard_shifts set ended_at = now(), end_reason = 'admin' where guard_id = g.id and ended_at is null; perform app.kill_sessions(g.id); end if;
  perform app.audit(g.project_id, case when p_active then 'guard.enabled' else 'guard.disabled' end, 'guard', g.id::text, g.full_name, null, null, r);
end $$;

create function public.revoke_guard_sessions(p_guard uuid) returns void language plpgsql security definer set search_path = '' as $$
declare g public.security_guards := app.managed_guard(p_guard);
begin perform app.kill_sessions(g.id); perform app.audit(g.project_id, 'guard.sessions_revoked', 'guard', g.id::text, g.full_name); end $$;

create function public.check_guard_credentials_change(p_guard uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare g public.security_guards := app.managed_guard(p_guard);
begin if not app.only_guard(g.id) then raise exception 'FORBIDDEN' using errcode='42501'; end if; return g.id; end $$;

create function public.guard_credentials_changed(p_guard uuid) returns void language plpgsql security definer set search_path = '' as $$
declare g public.security_guards := app.managed_guard(p_guard);
begin
  update public.security_guards set phone = (select phone from auth.users where id = g.id), updated_at = now() where id = g.id;
  perform app.kill_sessions(g.id);
  perform app.audit(g.project_id, 'guard.credentials_changed', 'guard', g.id::text, g.full_name);
end $$;

create function public.save_visitor_policy(p_project uuid, p_max_hours int, p_max_days int, p_multi boolean, p_review_persons int, p_review_all boolean, p_approval_minutes int, p_enforce_shift boolean, p_grace int, p_daily int) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm(p_project, 'security.manage');
  update public.visitor_policies set max_valid_hours = p_max_hours, max_recurring_days = p_max_days, allow_multi_entry = p_multi, review_above_persons = p_review_persons, review_all = p_review_all,
    approval_minutes = p_approval_minutes, enforce_shift_hours = p_enforce_shift, shift_grace_minutes = p_grace, max_passes_per_day = p_daily, updated_by = auth.uid(), updated_at = now() where project_id = p_project;
  perform app.audit(p_project, 'security.policy_saved', 'policy', p_project::text);
end $$;

create function public.set_visitor_blocked(p_visitor uuid, p_blocked boolean, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v public.visitor_profiles; r text := app.require_reason(p_reason);
begin
  select * into v from public.visitor_profiles where id = p_visitor for update; perform app.require_perm(v.project_id, 'security.manage');
  update public.visitor_profiles set is_blocked = p_blocked, block_reason = case when p_blocked then r end where id = v.id;
  perform app.audit(v.project_id, case when p_blocked then 'visitor.blocked' else 'visitor.unblocked' end, 'visitor_profile', v.id::text, v.full_name, null, null, r);
end $$;

create function public.send_guard_instruction(p_project uuid, p_gate uuid, p_title text, p_body text) returns int language plpgsql security definer set search_path = '' as $$
declare v uuid; n int := 0; u uuid;
begin
  perform app.require_perm(p_project, 'security.manage');
  insert into public.security_notifications(project_id, gate_id, title, body, created_by) values (p_project, p_gate, btrim(p_title), btrim(p_body), auth.uid()) returning id into v;
  for u in select s.id from public.security_guards s where s.project_id = p_project and s.is_active and (p_gate is null or app.guard_gate(s.id) = p_gate) loop
    perform app.notify(u, p_project, 'security', btrim(p_title), btrim(p_body), '/notices'); n := n + 1; end loop;
  update public.security_notifications set recipients = n where id = v;
  perform app.audit(p_project, 'security.instruction_sent', 'instruction', v::text, btrim(p_title));
  return n;
end $$;

create function public.resolve_incident(p_incident uuid, p_resolution text) returns void language plpgsql security definer set search_path = '' as $$
declare i public.security_incidents; r text := app.require_reason(p_resolution);
begin
  select * into i from public.security_incidents where id = p_incident for update; perform app.require_perm(i.project_id, 'security.manage');
  update public.security_incidents set status = 'resolved', resolution = r, resolved_by = auth.uid(), resolved_at = now() where id = i.id;
  perform app.audit(i.project_id, 'security.incident_resolved', 'incident', i.id::text, i.kind, null, null, r);
end $$;

create function public.set_resident_invite(p_property uuid, p_user uuid, p_allow boolean) returns void language plpgsql security definer set search_path = '' as $$
declare pr public.properties;
begin
  perform app.require_user(); select * into pr from public.properties where id = p_property;
  if not (p_property = any(app.my_owned_properties()) or app.has_perm(pr.project_id,'security.manage')) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
  update public.property_residents set can_invite = p_allow where property_id = p_property and user_id = p_user; if not found then perform app.fail('NOT_FOUND'); end if;
  perform app.audit(pr.project_id, 'resident.invite_' || case when p_allow then 'allowed' else 'revoked' end, 'property', p_property::text, pr.number, null, jsonb_build_object('user', p_user));
end $$;

create function public.end_guard_shift(p_shift uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s public.guard_shifts;
begin
  select * into s from public.guard_shifts where id = p_shift for update; perform app.require_perm(s.project_id, 'security.manage');
  if s.ended_at is not null then perform app.fail('INVALID_TRANSITION'); end if;
  update public.guard_shifts set ended_at = now(), end_reason = 'admin' where id = s.id;
  perform app.notify(s.guard_id, s.project_id, 'security', 'أنهت الإدارة مناوبتك', 'ابدأ مناوبة جديدة عند الحاجة.', '/shift');
  perform app.audit(s.project_id, 'security.shift_closed_by_admin', 'guard_shift', s.id::text);
end $$;

-- سجل عمليات الحراس من سجل التدقيق، لمن يرى الأمن دون بقية السجل
create function public.security_operations(p_project uuid, p_limit int default 100) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_perm(p_project, 'security.read');
  return coalesce((select jsonb_agg(x order by x.id desc) from (select id, created_at, actor_label, action, target_label, reason, result from public.audit_logs
    where project_id = p_project and (action like 'security.%' or action like 'guard.%' or action like 'gate.%' or action like 'visitor.%') order by id desc limit least(greatest(p_limit,1),500)) x), '[]');
end $$;

create function public.security_house(p_property uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pr public.properties;
begin
  select * into pr from public.properties where id = p_property; perform app.require_perm(pr.project_id, 'security.read');
  return app.place(pr.id) || jsonb_build_object(
    'owner', (select jsonb_build_object('id', f.id, 'name', f.full_name, 'phone', f.phone) from public.contracts c join public.profiles f on f.id = c.customer_id where c.property_id = pr.id and c.status in ('active','completed')),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.full_name, 'phone', f.phone, 'relation', r.relation, 'can_invite', r.can_invite)) from public.property_residents r join public.profiles f on f.id = r.user_id where r.property_id = pr.id and r.is_active), '[]'),
    'log', coalesce((select jsonb_agg(x order by x.at desc) from (select l.id, l.direction, l.visitor_name, l.visitors, l.plate, l.at, c.name as gate_name from public.visitor_access_logs l join public.compound_gates c on c.id = l.gate_id where l.property_id = pr.id order by l.at desc limit 100) x), '[]'),
    'inside', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'visitor_name', i.visitor_name, 'visitors', i.visitors, 'at', i.at)) from public.visitor_access_logs i where i.property_id = pr.id and i.direction = 'in' and not exists (select 1 from public.visitor_access_logs o where o.entry_id = i.id)), '[]'));
end $$;

create function public.security_dashboard(p_project uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tz text; d0 timestamptz; m0 timestamptz;
begin
  perform app.require_perm(p_project, 'security.read'); select timezone into tz from public.projects where id = p_project;
  d0 := date_trunc('day', now() at time zone tz) at time zone tz; m0 := date_trunc('month', now() at time zone tz) at time zone tz;
  return jsonb_build_object(
    'visitors_today', (select coalesce(sum(visitors),0) from public.visitor_access_logs where project_id = p_project and direction = 'in' and at >= d0),
    'visitors_month', (select coalesce(sum(visitors),0) from public.visitor_access_logs where project_id = p_project and direction = 'in' and at >= m0),
    'entries_today', (select count(*) from public.visitor_access_logs where project_id = p_project and direction = 'in' and at >= d0),
    'exits_today', (select count(*) from public.visitor_access_logs where project_id = p_project and direction = 'out' and at >= d0),
    'denied_month', (select count(*) from public.visitor_access_logs where project_id = p_project and direction = 'denied' and at >= m0),
    'inside_now', (select coalesce(sum(i.visitors),0) from public.visitor_access_logs i where i.project_id = p_project and i.direction = 'in' and not exists (select 1 from public.visitor_access_logs o where o.entry_id = i.id)),
    'pending_approvals', (select count(*) from public.visitor_approval_requests where project_id = p_project and status = 'pending' and expires_at > now()),
    'pending_passes', (select count(*) from public.visitor_passes where project_id = p_project and status = 'pending' and valid_to > now()),
    'active_guards', (select count(*) from public.security_guards where project_id = p_project and is_active),
    'on_shift', (select count(*) from public.guard_shifts where project_id = p_project and ended_at is null),
    'open_gates', (select count(*) from public.compound_gates where project_id = p_project and is_open),
    'open_incidents', (select count(*) from public.security_incidents where project_id = p_project and status = 'open'),
    'avg_minutes', (select coalesce(round(avg(extract(epoch from o.at - i.at)/60)),0) from public.visitor_access_logs o join public.visitor_access_logs i on i.id = o.entry_id where o.project_id = p_project and o.at >= m0),
    'by_gate', coalesce((select jsonb_agg(x order by x.total desc) from (select c.name, count(l.id) filter (where l.direction <> 'denied') as total from public.compound_gates c left join public.visitor_access_logs l on l.gate_id = c.id and l.at >= m0 where c.project_id = p_project group by c.id) x), '[]'));
end $$;

create function public.get_security_report(p_project uuid, p_from date, p_to date) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare tz text; a timestamptz; b timestamptz;
begin
  if not app.has_perm(p_project,'security.reports') then perform app.require_perm(p_project, 'security.manage'); end if;
  if p_from is null or p_to < p_from or p_to - p_from > 366 then perform app.fail('INVALID_VALUE'); end if;
  select timezone into tz from public.projects where id = p_project; a := p_from::timestamp at time zone tz; b := (p_to + 1)::timestamp at time zone tz;
  return (with l as (select * from public.visitor_access_logs where project_id = p_project and at >= a and at < b)
  select jsonb_build_object(
    'daily', coalesce((select jsonb_agg(x order by x.day) from (select (at at time zone tz)::date as day, count(*) filter (where direction='in') as entries, count(*) filter (where direction='out') as exits, count(*) filter (where direction='denied') as denied, coalesce(sum(visitors) filter (where direction='in'),0) as visitors from l group by 1) x), '[]'),
    'gates', coalesce((select jsonb_agg(x order by x.entries desc) from (select c.name, count(*) filter (where l.direction='in') as entries, count(*) filter (where l.direction='out') as exits, count(*) filter (where l.direction='denied') as denied from l join public.compound_gates c on c.id = l.gate_id group by c.id) x), '[]'),
    'types', coalesce((select jsonb_agg(x order by x.total desc) from (select coalesce(visit_type,'walkin') as type, count(*) as total from l where direction='in' group by 1) x), '[]'),
    'denials', coalesce((select jsonb_agg(x order by x.total desc) from (select deny_reason as reason, count(*) as total from l where direction='denied' group by 1) x), '[]'),
    'guards', coalesce((select jsonb_agg(x order by x.operations desc) from (select s.full_name as name, s.employee_no, count(*) filter (where l.direction<>'denied') as operations, count(*) filter (where l.direction='denied') as denied from l join public.security_guards s on s.id = l.guard_id group by s.id) x), '[]')));
end $$;
create function public.log_security_export(p_project uuid, p_report text, p_format text, p_rows int) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_perm(p_project,'security.reports') then perform app.require_perm(p_project, 'security.manage'); end if;
  perform app.audit(p_project, 'security.report_exported', 'report', p_report, p_report, null, jsonb_build_object('format', p_format, 'rows', p_rows));
end $$;

-- صورة الحارس: له، ولمن يرى سجلات الأمن
alter function public.authorize_file_access(text, uuid, text) rename to authorize_file_access_base;
alter function public.authorize_file_access_base(text, uuid, text) set schema app;
create function public.authorize_file_access(p_kind text, p_id uuid, p_action text default 'view') returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare g public.security_guards;
begin
  if p_kind <> 'guard' then return app.authorize_file_access_base(p_kind, p_id, p_action); end if;
  select * into g from public.security_guards where id = p_id;
  if g.photo_path is null or not (g.id = app.require_user() or app.has_perm(g.project_id,'security.read')) then return jsonb_build_object('allowed', false); end if;
  return jsonb_build_object('allowed', true, 'bucket', 'guards', 'path', g.photo_path);
end $$;

-- ===== الجدولة =====
create function app.run_security_minutely() returns void language plpgsql volatile security definer set search_path = '' as $$
declare r record;
begin
  for r in update public.visitor_approval_requests set status = 'expired' where status = 'pending' and expires_at < now() returning guard_id, project_id, visitor_name loop
    perform app.notify(r.guard_id, r.project_id, 'security', 'انتهت مهلة الموافقة', r.visitor_name || ': لم يرد الساكن', '/walkin'); end loop;
  for r in update public.visitor_passes set closed_notified_at = now() where status in ('pending','approved') and valid_to < now() and valid_to > now() - interval '2 days' and closed_notified_at is null returning id, requester_id, project_id, visitor_name, uses_count loop
    if r.uses_count = 0 then perform app.notify(r.requester_id, r.project_id, 'security', 'انتهى تصريح الزائر دون استعمال', r.visitor_name, '/visitors', 'expired:' || r.id); end if; end loop;
  update public.guard_shifts s set ended_at = now(), end_reason = 'auto' where s.ended_at is null and s.started_at < now() - interval '16 hours';
  for r in select g.id, g.project_id, c.name, (now() at time zone p.timezone)::date as day from public.security_guards g join public.projects p on p.id = g.project_id join public.compound_gates c on c.id = app.guard_gate(g.id)
    where g.is_active and (now() at time zone p.timezone)::time >= g.shift_start and (now() at time zone p.timezone)::time < g.shift_start + interval '15 minutes' loop
    perform app.notify(r.id, r.project_id, 'security', 'بدأت مناوبتك', 'بوابتك: ' || r.name, '/shift', 'shift:' || r.id || ':' || r.day); end loop;
end $$;
do $$ begin if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.schedule('alghadeer-security', '* * * * *', 'select app.run_security_minutely()'); end if; end $$;

-- ===== العروض =====
drop view public.v_visitor_passes;
create view public.v_visitor_passes with (security_invoker = true) as
select v.*, p.number as property_number, b.name as block_name, s.name as street_name, app.person_name(v.requester_id, v.project_id) as requester_name, g.name as gate_name,
  exists (select 1 from public.visitor_access_logs i where i.pass_id = v.id and i.direction = 'in' and not exists (select 1 from public.visitor_access_logs o where o.entry_id = i.id)) as inside,
  case when v.status in ('pending','approved') and now() > v.valid_to then 'expired' else v.status end as state
from public.visitor_passes v left join public.properties p on p.id = v.property_id left join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id left join public.compound_gates g on g.id = v.gate_id;
create view public.v_gates with (security_invoker = true) as
select c.*,
  (select count(*) from public.guard_gate_assignments a where a.gate_id = c.id and a.to_at is null) as guards,
  (select string_agg(g.full_name, '، ' order by g.full_name) from public.guard_gate_assignments a join public.security_guards g on g.id = a.guard_id where a.gate_id = c.id and a.to_at is null) as guard_names,
  (select count(*) from public.guard_shifts s where s.gate_id = c.id and s.ended_at is null) as on_shift,
  (select count(*) from public.visitor_access_logs l where l.gate_id = c.id and l.direction = 'in') as entries,
  (select count(*) from public.visitor_access_logs l where l.gate_id = c.id and l.direction = 'out') as exits
from public.compound_gates c;
create view public.v_guards with (security_invoker = true) as
select g.*, c.id as gate_id, c.name as gate_name, exists (select 1 from public.guard_shifts s where s.guard_id = g.id and s.ended_at is null) as on_shift
from public.security_guards g left join public.guard_gate_assignments a on a.guard_id = g.id and a.to_at is null left join public.compound_gates c on c.id = a.gate_id;
create view public.v_guard_shifts with (security_invoker = true) as
select s.*, g.full_name as guard_name, g.employee_no, c.name as gate_name, (select count(*) from public.visitor_access_logs l where l.shift_id = s.id and l.direction <> 'denied') as operations
from public.guard_shifts s join public.security_guards g on g.id = s.guard_id join public.compound_gates c on c.id = s.gate_id;
create view public.v_access_logs with (security_invoker = true) as
select l.*, c.name as gate_name, g.full_name as guard_name, p.number as property_number, coalesce(v.code, a.code) as code,
  (l.direction = 'in' and not exists (select 1 from public.visitor_access_logs o where o.entry_id = l.id)) as inside
from public.visitor_access_logs l join public.compound_gates c on c.id = l.gate_id left join public.security_guards g on g.id = l.guard_id left join public.properties p on p.id = l.property_id
  left join public.visitor_passes v on v.id = l.pass_id left join public.visitor_approval_requests a on a.id = l.approval_id;
create view public.v_approvals with (security_invoker = true) as
select a.*, p.number as property_number, c.name as gate_name, g.full_name as guard_name, app.person_name(a.decided_by, a.project_id) as decided_name,
  case when a.status = 'pending' and a.expires_at < now() then 'expired' else a.status end as state
from public.visitor_approval_requests a join public.properties p on p.id = a.property_id join public.compound_gates c on c.id = a.gate_id left join public.security_guards g on g.id = a.guard_id;
revoke all on public.v_visitor_passes, public.v_gates, public.v_guards, public.v_guard_shifts, public.v_access_logs, public.v_approvals from anon, authenticated;
grant select on public.v_visitor_passes, public.v_gates, public.v_guards, public.v_guard_shifts, public.v_access_logs, public.v_approvals to authenticated, service_role;

-- ===== المنح: كل دالة جديدة تُمنح صراحة =====
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'guard_me','guard_start_shift','guard_end_shift','guard_shift_history','guard_dashboard','guard_scan','guard_confirm_entry','guard_confirm_exit','guard_inside','guard_find_property','guard_request_entry','guard_approvals','guard_cancel_request','guard_confirm_walkin','guard_history','guard_report_incident',
    'create_visitor_pass','request_visitor_pass','cancel_visitor_pass','decide_visitor_pass','use_visitor_pass','decide_walkin','my_visit_places','public_pass',
    'save_gate','register_guard','discard_new_guard_user','update_guard','assign_guard_gate','set_guard_active','revoke_guard_sessions','check_guard_credentials_change','guard_credentials_changed','save_visitor_policy','set_visitor_blocked','send_guard_instruction','resolve_incident','set_resident_invite','security_house','end_guard_shift','security_operations','security_dashboard','get_security_report','log_security_export','authorize_file_access') loop
    execute format('revoke execute on function %s from public, anon', f.sig); execute format('grant execute on function %s to authenticated', f.sig); end loop; end $$;
grant execute on function public.public_pass(text) to anon;
