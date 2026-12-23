-- المرحلة 3: العقود والأقساط والتحصيل
create type public.contract_status as enum ('draft','pending_approval','issued','accepted','active','cancelled','completed');
create type public.payment_status as enum ('initiated','pending','confirmed','failed','canceled','refunded');
create type public.payment_method as enum ('cash','check','bank_transfer','zaincash','mastercard','sandbox');

create table public.contract_templates (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id),
  name text not null, version int not null, body text not null, is_active boolean not null default true,
  created_by uuid, created_at timestamptz not null default now(), unique (project_id, name, version)
);
create table public.contracts (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('C'),
  project_id uuid not null references public.projects(id),
  reservation_id uuid not null references public.reservations(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  status public.contract_status not null default 'draft',
  payment_mode text not null check (payment_mode in ('full','installments')),
  total_amount bigint not null check (total_amount > 0), currency char(3) not null,
  created_by uuid not null, approved_by uuid, approved_at timestamptz, activated_at timestamptz, cancelled_at timestamptz, cancel_reason text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index one_live_contract_per_property on public.contracts(property_id) where status <> 'cancelled';
create unique index one_live_contract_per_reservation on public.contracts(reservation_id) where status <> 'cancelled';
create index contracts_customer_idx on public.contracts(customer_id);
create index contracts_project_idx on public.contracts(project_id, status, created_at desc);
create table public.contract_parties (
  contract_id uuid not null references public.contracts(id) on delete restrict, role text not null check (role in ('seller','buyer')),
  name text not null, profile_id uuid references public.profiles(id), primary key (contract_id, role)
);
-- النسخ لا تُستبدل: كل تعديل نسخة جديدة ببصمتها
create table public.contract_versions (
  id uuid primary key default gen_random_uuid(), contract_id uuid not null references public.contracts(id) on delete restrict,
  version_no int not null, template_id uuid references public.contract_templates(id), body text not null, sha256 text not null, change_reason text,
  created_by uuid not null, created_at timestamptz not null default now(), unique (contract_id, version_no)
);
create trigger contract_versions_immutable before update or delete on public.contract_versions for each row execute function app.block_mutation();
create table public.contract_acceptances (
  id uuid primary key default gen_random_uuid(), version_id uuid not null unique references public.contract_versions(id), user_id uuid not null references public.profiles(id),
  sha256 text not null, accepted_at timestamptz not null default now(), user_agent text
);
create trigger contract_acceptances_immutable before update or delete on public.contract_acceptances for each row execute function app.block_mutation();

create table public.payment_plans (
  contract_id uuid primary key references public.contracts(id) on delete restrict, down_payment bigint not null check (down_payment >= 0),
  installments_count int not null check (installments_count between 0 and 240), frequency_months int not null default 1 check (frequency_months between 1 and 12), first_due date
);
create table public.installments (
  id uuid primary key default gen_random_uuid(), contract_id uuid not null references public.contracts(id) on delete restrict,
  seq int not null, kind text not null check (kind in ('down_payment','installment','full')),
  due_date date not null, amount bigint not null check (amount > 0),
  waived_amount bigint not null default 0 check (waived_amount >= 0), voided boolean not null default false,
  unique (contract_id, seq), check (waived_amount <= amount)
);
create index installments_due_idx on public.installments(due_date) where not voided;

create table public.payments (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('P'),
  project_id uuid not null references public.projects(id),
  reservation_id uuid not null references public.reservations(id) on delete restrict,
  contract_id uuid references public.contracts(id) on delete restrict,
  customer_id uuid not null references public.profiles(id),
  amount bigint not null check (amount > 0), currency char(3) not null, method public.payment_method not null,
  status public.payment_status not null default 'initiated',
  provider_ref text, external_ref text, proof_path text, note text, fail_reason text,
  idempotency_key uuid not null, created_by uuid not null, approved_by uuid, confirmed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (created_by, idempotency_key), unique (method, provider_ref)
);
create index payments_contract_idx on public.payments(contract_id); create index payments_reservation_idx on public.payments(reservation_id);
create index payments_project_idx on public.payments(project_id, status, created_at desc);
create table public.payment_attempts (
  id bigint generated always as identity primary key, payment_id uuid not null references public.payments(id), provider text not null, status text not null, detail text, created_at timestamptz not null default now()
);
create table public.refunds (
  id uuid primary key default gen_random_uuid(), code text not null unique default app.next_code('RF'),
  payment_id uuid not null references public.payments(id) on delete restrict, amount bigint not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')), reason text not null,
  requested_by uuid not null, approved_by uuid, confirmed_at timestamptz, created_at timestamptz not null default now()
);
-- دفتر التخصيص: قيود إضافة فقط. الاسترداد قيد سالب، لا تعديل ولا حذف.
create table public.payment_allocations (
  id bigint generated always as identity primary key, payment_id uuid not null references public.payments(id) on delete restrict,
  installment_id uuid not null references public.installments(id) on delete restrict, amount bigint not null check (amount <> 0),
  refund_id uuid references public.refunds(id), created_at timestamptz not null default now(), check ((amount < 0) = (refund_id is not null))
);
create index allocations_installment_idx on public.payment_allocations(installment_id); create index allocations_payment_idx on public.payment_allocations(payment_id);
create trigger allocations_immutable before update or delete on public.payment_allocations for each row execute function app.block_mutation();
create table public.financial_adjustments (
  id uuid primary key default gen_random_uuid(), installment_id uuid not null references public.installments(id), amount bigint not null check (amount > 0),
  reason text not null, created_by uuid not null, created_at timestamptz not null default now()
);
create table public.receipts (
  id uuid primary key default gen_random_uuid(), number text not null unique default app.next_code('RC'),
  payment_id uuid not null unique references public.payments(id) on delete restrict,
  verify_token uuid not null unique default gen_random_uuid(), snapshot jsonb not null, issued_at timestamptz not null default now()
);
create trigger receipts_immutable before update or delete on public.receipts for each row execute function app.block_mutation();
create table public.payment_webhook_events (
  id bigint generated always as identity primary key, provider text not null, event_id text not null, payment_id uuid references public.payments(id),
  payload jsonb not null, outcome text not null, received_at timestamptz not null default now(), unique (provider, event_id)
);
create table public.reconciliation_records (
  id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects(id), payment_id uuid references public.payments(id),
  kind text not null check (kind in ('amount_mismatch','currency_mismatch','unallocated','unknown_payment','late_confirmation')), detail jsonb not null default '{}',
  status text not null default 'open' check (status in ('open','resolved')), resolved_by uuid, resolution text, created_at timestamptz not null default now(), resolved_at timestamptz
);

-- منع حذف السجلات المالية
create trigger payments_no_delete before delete on public.payments for each row execute function app.block_mutation();
create trigger refunds_no_delete before delete on public.refunds for each row execute function app.block_mutation();
create trigger installments_no_delete before delete on public.installments for each row execute function app.block_mutation();
create trigger adjustments_immutable before update or delete on public.financial_adjustments for each row execute function app.block_mutation();
create trigger webhook_events_immutable before update or delete on public.payment_webhook_events for each row execute function app.block_mutation();

create function app.today(p_project uuid) returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone (select timezone from public.projects where id = p_project))::date $$;

-- المدفوع يُشتق دائماً من دفتر التخصيص؛ لا يوجد عمود رصيد قابل للتعديل
create view public.v_installments with (security_invoker = true) as
select i.id, i.contract_id, c.project_id, c.customer_id, c.code as contract_code, i.seq, i.kind, i.due_date, i.amount, i.waived_amount,
  coalesce(a.paid, 0)::bigint as paid, (i.amount - i.waived_amount - coalesce(a.paid,0))::bigint as balance,
  case when i.voided then 'void' when i.waived_amount = i.amount then 'waived'
    when i.amount - i.waived_amount - coalesce(a.paid,0) <= 0 then 'paid'
    when i.due_date < t.today then 'overdue' when coalesce(a.paid,0) > 0 then 'partial'
    when i.due_date = t.today then 'due' else 'upcoming' end as status
from public.installments i join public.contracts c on c.id = i.contract_id
cross join lateral (select (now() at time zone p.timezone)::date as today from public.projects p where p.id = c.project_id) t
left join lateral (select sum(amount) as paid from public.payment_allocations where installment_id = i.id) a on true;

create view public.v_contracts with (security_invoker = true) as
select c.*, p.number as property_number, p.area_sqm, b.name as block_name, s.name as street_name, r.code as reservation_code,
  pr.full_name as customer_name, pr.phone as customer_phone,
  coalesce(x.waived,0)::bigint as waived, coalesce(x.paid,0)::bigint as paid, coalesce(x.balance,0)::bigint as balance,
  coalesce(x.overdue,0)::bigint as overdue, coalesce(x.overdue_count,0)::int as overdue_count, x.next_due, x.next_amount, x.oldest_overdue
from public.contracts c join public.properties p on p.id = c.property_id join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id
join public.reservations r on r.id = c.reservation_id left join public.profiles pr on pr.id = c.customer_id
left join lateral (select sum(waived_amount) as waived, sum(vi.paid) as paid, sum(vi.balance) as balance,
    sum(vi.balance) filter (where vi.status = 'overdue') as overdue, count(*) filter (where vi.status = 'overdue') as overdue_count,
    min(vi.due_date) filter (where vi.status = 'overdue') as oldest_overdue,
    min(vi.due_date) filter (where vi.balance > 0) as next_due,
    (array_agg(vi.balance order by vi.seq) filter (where vi.balance > 0))[1] as next_amount
  from public.v_installments vi where vi.contract_id = c.id and vi.status <> 'void') x on true;

create or replace function app.has_contract(p_res uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.contracts where reservation_id = p_res and status <> 'cancelled') $$;
-- مال حي = دفعة بانتظار نتيجة، أو مؤكدة لم تُسترد بالكامل
create or replace function app.has_live_money(p_res uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.payments p where p.reservation_id = p_res and (p.status = 'pending'
    or (p.status = 'initiated' and p.created_at > now() - interval '1 hour')
    or (p.status = 'confirmed' and p.amount > coalesce((select sum(amount) from public.refunds where payment_id = p.id and status = 'confirmed'),0)))) $$;

create function app.contract_balance(p_contract uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(i.amount - i.waived_amount),0)::bigint - coalesce((select sum(a.amount) from public.payment_allocations a join public.installments j on j.id = a.installment_id where j.contract_id = p_contract),0)::bigint
  from public.installments i where i.contract_id = p_contract and not i.voided $$;

create function app.render_contract(p_contract uuid, p_body text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare r record; b text := p_body; sched text;
begin
  select c.*, p.number, p.area_sqm, bl.name as block, coalesce(s.name,'—') as street, pr.full_name, pj.name as project into r
  from public.contracts c join public.properties p on p.id=c.property_id join public.blocks bl on bl.id=p.block_id left join public.streets s on s.id=p.street_id
  join public.profiles pr on pr.id=c.customer_id join public.projects pj on pj.id=c.project_id where c.id = p_contract;
  select string_agg(seq || '. ' || to_char(due_date,'YYYY-MM-DD') || ' — ' || to_char(amount,'FM999,999,999,999') , E'\n' order by seq) into sched from public.installments where contract_id = p_contract and not voided;
  b := replace(b,'{{contract_code}}',r.code); b := replace(b,'{{project}}',r.project); b := replace(b,'{{buyer}}',r.full_name); b := replace(b,'{{property}}',r.number);
  b := replace(b,'{{block}}',r.block); b := replace(b,'{{street}}',r.street); b := replace(b,'{{area}}',r.area_sqm::text);
  b := replace(b,'{{total}}',to_char(r.total_amount,'FM999,999,999,999') || ' ' || r.currency); b := replace(b,'{{schedule}}',coalesce(sched,''));
  return b;
end $$;
create function app.add_contract_version(p_contract uuid, p_template uuid, p_body text, p_reason text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v uuid; t text := app.render_contract(p_contract, p_body);
begin
  insert into public.contract_versions(contract_id, version_no, template_id, body, sha256, change_reason, created_by)
  values (p_contract, coalesce((select max(version_no) from public.contract_versions where contract_id = p_contract),0)+1, p_template, t, encode(extensions.digest(t,'sha256'),'hex'), p_reason, auth.uid()) returning id into v;
  return v;
end $$;

create function app.build_schedule(p_contract uuid, p_total bigint, p_mode text, p_down bigint, p_count int, p_freq int, p_first date) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare rest bigint := p_total - p_down; base bigint; k int; s int := 0; d date := app.today((select project_id from public.contracts where id = p_contract));
begin
  if p_mode = 'full' then
    insert into public.installments(contract_id, seq, kind, due_date, amount) values (p_contract, 1, 'full', coalesce(p_first, d), p_total);
    insert into public.payment_plans values (p_contract, 0, 0, 1, coalesce(p_first, d)); return;
  end if;
  if p_down < 0 or p_down >= p_total or p_count not between 1 and 240 or p_first is null or p_first < d then raise exception 'INVALID_PLAN' using errcode='22023'; end if;
  insert into public.payment_plans values (p_contract, p_down, p_count, p_freq, p_first);
  if p_down > 0 then s := 1; insert into public.installments(contract_id, seq, kind, due_date, amount) values (p_contract, 1, 'down_payment', d, p_down); end if;
  -- الأقساط لأقرب ألف دينار، والقسط الأخير يستوعب الفرق فيطابق المجموع قيمة العقد تماماً
  base := (rest / p_count / 1000) * 1000; if base = 0 then base := rest / p_count; end if;
  if base = 0 then raise exception 'INVALID_PLAN' using errcode='22023'; end if;
  for k in 1..p_count loop
    insert into public.installments(contract_id, seq, kind, due_date, amount)
    values (p_contract, s + k, 'installment', (p_first + make_interval(months => (k-1) * p_freq))::date, case when k = p_count then rest - base * (p_count - 1) else base end);
  end loop;
end $$;

create function public.create_contract(p_reservation uuid, p_mode text, p_down bigint default 0, p_count int default 0, p_frequency int default 1, p_first_due date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.reservations; v uuid; t public.contract_templates;
begin
  select * into r from public.reservations where id = p_reservation for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.require_perm(r.project_id, 'contracts.create');
  if r.status <> 'approved' then raise exception 'RESERVATION_NOT_APPROVED' using errcode='22023'; end if;
  if app.has_contract(r.id) then raise exception 'CONTRACT_EXISTS' using errcode='22023'; end if;
  select * into t from public.contract_templates where project_id = r.project_id and is_active order by version desc limit 1;
  if not found then raise exception 'NO_TEMPLATE' using errcode='22023'; end if;
  insert into public.contracts(project_id, reservation_id, property_id, customer_id, payment_mode, total_amount, currency, created_by)
  values (r.project_id, r.id, r.property_id, r.customer_id, p_mode, r.price_snapshot, r.currency, auth.uid()) returning id into v;
  insert into public.contract_parties values (v, 'seller', (select name from public.projects where id = r.project_id), null), (v, 'buyer', (select full_name from public.profiles where id = r.customer_id), r.customer_id);
  perform app.build_schedule(v, r.price_snapshot, p_mode, p_down, p_count, p_frequency, p_first_due);
  perform app.add_contract_version(v, t.id, t.body, 'النسخة الأولى');
  -- العربون المدفوع على الحجز ينتقل إلى العقد ويُخصص على أقساطه
  update public.payments set contract_id = v, updated_at = now() where reservation_id = r.id and contract_id is null and status in ('pending','confirmed');
  perform app.allocate_payment(id) from public.payments where contract_id = v and status = 'confirmed' order by confirmed_at;
  perform app.audit(r.project_id, 'contract.created', 'contract', v::text, (select code from public.contracts where id = v), null, jsonb_build_object('total', r.price_snapshot, 'mode', p_mode));
  return v;
end $$;

create function public.revise_contract(p_contract uuid, p_body text, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.contracts; v uuid; r text := app.require_reason(p_reason);
begin
  select * into c from public.contracts where id = p_contract for update;
  perform app.require_perm(c.project_id, 'contracts.create');
  if c.status not in ('draft','pending_approval','issued','accepted') or char_length(btrim(coalesce(p_body,''))) < 20 then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  v := app.add_contract_version(c.id, null, p_body, r);
  -- أي نسخة جديدة تعيد مسار الاعتماد والقبول من البداية
  update public.contracts set status = 'draft', approved_by = null, approved_at = null, updated_at = now() where id = c.id;
  perform app.audit(c.project_id, 'contract.revised', 'contract', c.id::text, c.code, null, jsonb_build_object('version', v), r);
  return v;
end $$;

create function public.submit_contract(p_contract uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts;
begin
  select * into c from public.contracts where id = p_contract for update;
  perform app.require_perm(c.project_id, 'contracts.create');
  if c.status <> 'draft' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.contracts set status = 'pending_approval', updated_at = now() where id = c.id;
  perform app.audit(c.project_id, 'contract.submitted', 'contract', c.id::text, c.code);
end $$;

create function public.approve_contract(p_contract uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts;
begin
  select * into c from public.contracts where id = p_contract for update;
  perform app.require_perm(c.project_id, 'contracts.approve');
  if c.status <> 'pending_approval' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if app.setting(c.project_id, 'finance.four_eyes', 'true') = 'true' and c.created_by = auth.uid() then raise exception 'FOUR_EYES' using errcode='42501'; end if;
  update public.contracts set status = 'issued', approved_by = auth.uid(), approved_at = now(), updated_at = now() where id = c.id;
  update public.reservations set expires_at = null where id = c.reservation_id;
  perform app.audit(c.project_id, 'contract.approved', 'contract', c.id::text, c.code);
  perform app.notify(c.customer_id, c.project_id, 'reservation', 'عقدك جاهز للمراجعة', 'العقد الأولي ' || c.code || ' بانتظار قبولك.', '/contract/' || c.id);
end $$;

create function public.accept_contract(p_version uuid, p_sha256 text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts; v public.contract_versions; u uuid := app.require_user();
begin
  select * into v from public.contract_versions where id = p_version;
  select * into c from public.contracts where id = v.contract_id and customer_id = u for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if c.status <> 'issued' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if v.version_no <> (select max(version_no) from public.contract_versions where contract_id = c.id) or v.sha256 <> p_sha256 then raise exception 'STALE_VERSION' using errcode='40001'; end if;
  insert into public.contract_acceptances(version_id, user_id, sha256, user_agent) values (v.id, u, v.sha256, left(nullif(current_setting('request.headers', true),'')::jsonb ->> 'user-agent', 300));
  update public.contracts set status = 'accepted', updated_at = now() where id = c.id;
  perform app.audit(c.project_id, 'contract.accepted', 'contract', c.id::text, c.code, null, jsonb_build_object('version', v.version_no, 'sha256', v.sha256));
end $$;

-- البيع لا يتم إلا هنا: قبول العميل + اعتماد الإدارة + تحصيل المقدمة + (اختيارياً) النسخة النهائية المرفوعة
create function public.finalize_sale(p_contract uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts; due bigint;
begin
  perform 1 from public.properties p join public.contracts x on x.property_id = p.id where x.id = p_contract for update of p;
  select * into c from public.contracts where id = p_contract for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.require_perm(c.project_id, 'contracts.approve');
  if c.status <> 'accepted' then raise exception 'CONTRACT_NOT_ACCEPTED' using errcode='22023'; end if;
  select coalesce(sum(i.amount - i.waived_amount - coalesce((select sum(a.amount) from public.payment_allocations a where a.installment_id = i.id),0)),0) into due
    from public.installments i where i.contract_id = c.id and i.kind in ('down_payment','full');
  if due > 0 then raise exception 'DOWN_PAYMENT_REQUIRED' using errcode='22023', detail = due::text; end if;
  if app.setting(c.project_id, 'contract.require_final_document', 'true') = 'true' and not app.has_final_document(c.id) then raise exception 'FINAL_DOCUMENT_REQUIRED' using errcode='22023'; end if;
  update public.contracts set status = case when app.contract_balance(c.id) = 0 then 'completed' else 'active' end::public.contract_status, activated_at = now(), updated_at = now() where id = c.id;
  perform app.reservation_transition(c.reservation_id, 'contracted', 'contracted', c.code);
  perform set_config('app.reason', 'عقد ' || c.code, true);
  update public.properties set status = 'sold' where id = c.property_id;
  perform app.audit(c.project_id, 'contract.sale_finalized', 'contract', c.id::text, c.code);
  perform app.notify(c.customer_id, c.project_id, 'reservation', 'اكتمل التعاقد', 'أصبح العقد ' || c.code || ' نافذاً. تجد وثائقك في ملفك العقاري.', '/contract/' || c.id);
end $$;

create function public.cancel_contract(p_contract uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.contracts; r text := app.require_reason(p_reason);
begin
  perform 1 from public.properties p join public.contracts x on x.property_id = p.id where x.id = p_contract for update of p;
  select * into c from public.contracts where id = p_contract for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.require_perm(c.project_id, 'contracts.cancel');
  if c.status = 'cancelled' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if app.has_live_money(c.reservation_id) then raise exception 'HAS_PENDING_MONEY' using errcode='22023'; end if;
  update public.installments set voided = true where contract_id = c.id;
  update public.contracts set status = 'cancelled', cancelled_at = now(), cancel_reason = r, updated_at = now() where id = c.id;
  perform app.close_reservation(c.reservation_id, 'cancelled', 'contract_cancelled', r);
  perform app.audit(c.project_id, 'contract.cancelled', 'contract', c.id::text, c.code, to_jsonb(c.status), null, r);
  perform app.notify(c.customer_id, c.project_id, 'reservation', 'أُلغي العقد ' || c.code, r, '/contract/' || c.id);
end $$;

-- ===== التحصيل =====
create function app.allocate_payment(p_payment uuid) returns bigint -- يعيد الجزء غير المخصص
language plpgsql volatile security definer set search_path = '' as $$
declare p public.payments; left_amt bigint; i record; x bigint;
begin
  select * into p from public.payments where id = p_payment;
  left_amt := p.amount - coalesce((select sum(amount) from public.payment_allocations where payment_id = p.id),0) - coalesce((select sum(amount) from public.refunds where payment_id = p.id and status = 'confirmed'),0);
  if p.contract_id is null then return 0; end if;
  -- سياسة التخصيص المعلنة: الأقدم استحقاقاً أولاً
  for i in select n.id, n.amount - n.waived_amount - coalesce((select sum(a.amount) from public.payment_allocations a where a.installment_id = n.id),0) as bal
    from public.installments n where n.contract_id = p.contract_id and not n.voided order by n.due_date, n.seq loop
    exit when left_amt <= 0; continue when i.bal <= 0;
    x := least(left_amt, i.bal);
    insert into public.payment_allocations(payment_id, installment_id, amount) values (p.id, i.id, x);
    left_amt := left_amt - x;
  end loop;
  return left_amt;
end $$;

create function app.confirm_payment(p_payment uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare p public.payments; rest bigint; n text; c public.contracts;
begin
  select contract_id into c.id from public.payments where id = p_payment;
  if c.id is not null then select * into c from public.contracts where id = c.id for update; end if;  -- يسلسل دفعات العقد الواحد
  select * into p from public.payments where id = p_payment for update;
  if p.status in ('confirmed','refunded') then return false; end if; -- تأكيد مكرر: لا أثر
  if p.status not in ('initiated','pending') then
    insert into public.reconciliation_records(project_id, payment_id, kind, detail) values (p.project_id, p.id, 'late_confirmation', jsonb_build_object('status', p.status));
    return false;
  end if;
  update public.payments set status = 'confirmed', confirmed_at = now(), updated_at = now() where id = p.id;
  rest := app.allocate_payment(p.id);
  if rest > 0 then insert into public.reconciliation_records(project_id, payment_id, kind, detail) values (p.project_id, p.id, 'unallocated', jsonb_build_object('amount', rest)); end if;
  insert into public.receipts(payment_id, snapshot) select p.id, jsonb_build_object('payer', pr.full_name, 'amount', p.amount, 'currency', p.currency, 'method', p.method, 'payment_code', p.code, 'reference', coalesce(p.provider_ref, p.external_ref),
      'contract', c.code, 'reservation', r.code, 'property', pp.number, 'project', pj.name, 'paid_at', now(), 'is_demo', pj.is_demo)
    from public.profiles pr, public.reservations r, public.properties pp, public.projects pj where pr.id = p.customer_id and r.id = p.reservation_id and pp.id = r.property_id and pj.id = p.project_id
    returning number into n;
  if c.status = 'active' and app.contract_balance(c.id) = 0 then update public.contracts set status = 'completed', updated_at = now() where id = c.id; end if;
  perform app.audit(p.project_id, 'payment.confirmed', 'payment', p.id::text, p.code, to_jsonb(p.status), jsonb_build_object('amount', p.amount, 'method', p.method, 'receipt', n));
  perform app.notify(p.customer_id, p.project_id, 'finance', 'تم استلام دفعتك', 'استلمنا ' || to_char(p.amount,'FM999,999,999,999') || ' ' || p.currency || '. رقم الوصل ' || n, '/receipt/' || p.id, 'pay:' || p.id || ':confirmed');
  return true;
end $$;

-- ينشئ دفعة مع التحقق من الحد: لا يتجاوز مجموع المعلق والجديد الرصيد المتبقي
create function app.new_payment(p_reservation uuid, p_contract uuid, p_amount bigint, p_method public.payment_method, p_key uuid, p_status public.payment_status, p_ext text, p_proof text, p_note text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare r public.reservations; c public.contracts; v uuid; inflight bigint; cap bigint; ex public.payments;
begin
  select * into ex from public.payments where created_by = auth.uid() and idempotency_key = p_key;
  if found then
    if ex.amount <> p_amount or ex.method <> p_method or ex.contract_id is distinct from p_contract then raise exception 'IDEMPOTENCY_CONFLICT' using errcode='22023'; end if;
    return ex.id;
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'INVALID_AMOUNT' using errcode='22023'; end if;
  if p_contract is not null then
    select * into c from public.contracts where id = p_contract for update;
    if c.status not in ('issued','accepted','active') then raise exception 'CONTRACT_NOT_PAYABLE' using errcode='22023'; end if;
    select * into r from public.reservations where id = c.reservation_id;
    select coalesce(sum(amount),0) into inflight from public.payments where contract_id = c.id and (status = 'pending' or (status = 'initiated' and created_at > now() - interval '1 hour'));
    cap := app.contract_balance(c.id) - inflight;
  else
    select * into r from public.reservations where id = p_reservation for update;
    if r.status not in ('temporary','under_review','needs_changes','approved') or app.has_contract(r.id) then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
    cap := app.setting(r.project_id, 'reservation.deposit_amount', '0')::text::bigint - (select coalesce(sum(amount),0) from public.payments where reservation_id = r.id and status in ('initiated','pending','confirmed'));
    if app.setting(r.project_id, 'reservation.deposit_amount', '0')::text::bigint = 0 then raise exception 'DEPOSIT_DISABLED' using errcode='22023'; end if;
  end if;
  if p_amount > cap then raise exception 'AMOUNT_EXCEEDS_BALANCE' using errcode='22023', detail = cap::text; end if;
  insert into public.payments(project_id, reservation_id, contract_id, customer_id, amount, currency, method, status, idempotency_key, created_by, external_ref, proof_path, note)
  values (r.project_id, r.id, c.id, r.customer_id, p_amount, r.currency, p_method, p_status, p_key, auth.uid(), p_ext, p_proof, p_note) returning id into v;
  return v;
end $$;

-- دفع إلكتروني يبدأه العميل. لا يؤكده إلا webhook موقّع.
create function public.create_payment_session(p_contract uuid, p_amount bigint, p_method public.payment_method, p_idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user(); v uuid; pj uuid;
begin
  select project_id into pj from public.contracts where id = p_contract and customer_id = u;
  if pj is null then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if p_method not in ('zaincash','mastercard','sandbox') or not app.setting(pj, 'payments.online_methods', '[]') ? p_method::text then raise exception 'METHOD_DISABLED' using errcode='22023'; end if;
  v := app.new_payment(null, p_contract, p_amount, p_method, p_idempotency_key, 'initiated', null, null, null);
  return (select jsonb_build_object('id', id, 'code', code, 'amount', amount, 'currency', currency, 'method', method, 'status', status) from public.payments where id = v);
end $$;

create function public.submit_transfer_proof(p_contract uuid, p_amount bigint, p_reference text, p_path text, p_idempotency_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := app.require_user();
begin
  if not exists (select 1 from public.contracts where id = p_contract and customer_id = u) then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  if char_length(btrim(coalesce(p_reference,''))) < 3 then raise exception 'REFERENCE_REQUIRED' using errcode='22023'; end if;
  if p_path not like u::text || '/proofs/%' or p_path like '%..%' or not exists (select 1 from storage.objects where bucket_id = 'verification' and name = p_path) then raise exception 'FILE_NOT_UPLOADED' using errcode='22023'; end if;
  return app.new_payment(null, p_contract, p_amount, 'bank_transfer', p_idempotency_key, 'pending', btrim(p_reference), p_path, null);
end $$;

create function public.record_manual_payment(p_contract uuid, p_reservation uuid, p_amount bigint, p_method public.payment_method, p_reference text, p_note text, p_idempotency_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare pj uuid; v uuid;
begin
  select project_id into pj from public.contracts where id = p_contract;
  if pj is null then select project_id into pj from public.reservations where id = p_reservation; end if;
  perform app.require_perm(pj, 'payments.create');
  if p_method not in ('cash','check','bank_transfer') then raise exception 'METHOD_DISABLED' using errcode='22023'; end if;
  if p_method <> 'cash' and char_length(btrim(coalesce(p_reference,''))) < 3 then raise exception 'REFERENCE_REQUIRED' using errcode='22023'; end if;
  v := app.new_payment(p_reservation, p_contract, p_amount, p_method, p_idempotency_key, 'pending', nullif(btrim(p_reference),''), null, p_note);
  perform app.audit(pj, 'payment.recorded', 'payment', v::text, (select code from public.payments where id = v), null, jsonb_build_object('amount', p_amount, 'method', p_method));
  return v;
end $$;

create function public.decide_payment(p_payment uuid, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.payments;
begin
  select * into p from public.payments where id = p_payment;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.require_perm(p.project_id, 'payments.approve');
  -- دفعة إلكترونية لا تُعتمد يدوياً؛ مصدرها webhook المزود فقط
  if p.method not in ('cash','check','bank_transfer') then raise exception 'PROVIDER_CONFIRM_ONLY' using errcode='42501'; end if;
  if app.setting(p.project_id, 'finance.four_eyes', 'true') = 'true' and p.created_by = auth.uid() then raise exception 'FOUR_EYES' using errcode='42501'; end if;
  if p_approve then
    if not app.confirm_payment(p.id) then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
    update public.payments set approved_by = auth.uid() where id = p.id;
  else
    update public.payments set status = 'canceled', fail_reason = app.require_reason(p_reason), approved_by = auth.uid(), updated_at = now() where id = p.id and status = 'pending';
    if not found then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
    perform app.audit(p.project_id, 'payment.rejected', 'payment', p.id::text, p.code, null, null, p_reason);
    perform app.notify(p.customer_id, p.project_id, 'finance', 'لم تُعتمد الدفعة ' || p.code, p_reason, '/payments');
  end if;
end $$;

-- service_role فقط، بعد أن تتحقق Edge Function من التوقيع
create function public.process_payment_webhook(p_provider text, p_event_id text, p_payment uuid, p_provider_ref text, p_status text, p_amount bigint, p_currency text, p_payload jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.payments; o text; ev bigint;
begin
  -- القفل أولاً ليصطف الحدث المكرر المتزامن
  perform pg_advisory_xact_lock(hashtextextended(p_provider || ':' || p_event_id, 2));
  if exists (select 1 from public.payment_webhook_events where provider = p_provider and event_id = p_event_id) then return 'duplicate'; end if;
  select * into p from public.payments where id = p_payment and method::text = p_provider;
  if not found then o := 'unknown_payment';
  elsif p_currency is distinct from p.currency::text then o := 'currency_mismatch';
  elsif p_amount is distinct from p.amount then o := 'amount_mismatch';
  elsif p_status = 'confirmed' then
    update public.payments set provider_ref = p_provider_ref where id = p.id and provider_ref is null;
    o := case when app.confirm_payment(p.id) then 'confirmed' else 'ignored' end;
  elsif p_status in ('failed','canceled') then
    update public.payments set status = p_status::public.payment_status, fail_reason = 'provider', updated_at = now() where id = p.id and status in ('initiated','pending');
    o := case when found then p_status else 'ignored' end;
  else o := 'ignored'; end if;
  insert into public.payment_webhook_events(provider, event_id, payment_id, payload, outcome) values (p_provider, p_event_id, p.id, p_payload, o);
  if p.id is not null then insert into public.payment_attempts(payment_id, provider, status, detail) values (p.id, p_provider, p_status, o); end if;
  if o in ('currency_mismatch','amount_mismatch') then
    insert into public.reconciliation_records(project_id, payment_id, kind, detail) values (p.project_id, p.id, o, jsonb_build_object('expected', p.amount, 'expected_currency', p.currency, 'got', p_amount, 'got_currency', p_currency)); end if;
  return o;
end $$;

create function public.request_refund(p_payment uuid, p_amount bigint, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare p public.payments; v uuid; r text := app.require_reason(p_reason);
begin
  select * into p from public.payments where id = p_payment for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.require_perm(p.project_id, 'payments.refund');
  if p.status <> 'confirmed' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > p.amount - coalesce((select sum(amount) from public.refunds where payment_id = p.id and status <> 'rejected'),0) then raise exception 'AMOUNT_EXCEEDS_BALANCE' using errcode='22023'; end if;
  insert into public.refunds(payment_id, amount, reason, requested_by) values (p.id, p_amount, r, auth.uid()) returning id into v;
  perform app.audit(p.project_id, 'refund.requested', 'refund', v::text, p.code, null, jsonb_build_object('amount', p_amount), r);
  return v;
end $$;

create function public.decide_refund(p_refund uuid, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare f public.refunds; p public.payments; a record; left_amt bigint; x bigint; un bigint;
begin
  select * into f from public.refunds where id = p_refund;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  select * into p from public.payments where id = f.payment_id;
  perform app.require_perm(p.project_id, 'payments.approve');
  if p.contract_id is not null then perform 1 from public.contracts where id = p.contract_id for update; end if;
  select * into p from public.payments where id = f.payment_id for update;
  select * into f from public.refunds where id = p_refund for update;
  if f.status <> 'pending' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  if app.setting(p.project_id, 'finance.four_eyes', 'true') = 'true' and f.requested_by = auth.uid() then raise exception 'FOUR_EYES' using errcode='42501'; end if;
  if not p_approve then
    update public.refunds set status = 'rejected', approved_by = auth.uid() where id = f.id;
    perform app.audit(p.project_id, 'refund.rejected', 'refund', f.id::text, f.code, null, null, app.require_reason(p_reason)); return;
  end if;
  -- يُسترد أولاً من الجزء غير المخصص، ثم قيود عكسية من أحدث قسط إلى أقدمه
  un := p.amount - coalesce((select sum(amount) from public.payment_allocations where payment_id = p.id),0) - coalesce((select sum(amount) from public.refunds where payment_id = p.id and status = 'confirmed'),0);
  left_amt := f.amount - least(f.amount, greatest(un,0));
  update public.refunds set status = 'confirmed', approved_by = auth.uid(), confirmed_at = now() where id = f.id;
  for a in select l.installment_id, sum(l.amount) as net from public.payment_allocations l join public.installments i on i.id = l.installment_id where l.payment_id = p.id group by 1, i.due_date, i.seq having sum(l.amount) > 0 order by i.due_date desc, i.seq desc loop
    exit when left_amt <= 0; x := least(left_amt, a.net);
    insert into public.payment_allocations(payment_id, installment_id, amount, refund_id) values (p.id, a.installment_id, -x, f.id);
    left_amt := left_amt - x;
  end loop;
  if (select sum(amount) from public.refunds where payment_id = p.id and status = 'confirmed') = p.amount then update public.payments set status = 'refunded', updated_at = now() where id = p.id; end if;
  update public.contracts set status = 'active', updated_at = now() where id = p.contract_id and status = 'completed' and app.contract_balance(id) > 0;
  perform app.audit(p.project_id, 'refund.confirmed', 'refund', f.id::text, f.code, null, jsonb_build_object('amount', f.amount, 'payment', p.code), f.reason);
  perform app.notify(p.customer_id, p.project_id, 'finance', 'تم تسجيل استرداد', 'سُجل استرداد ' || to_char(f.amount,'FM999,999,999,999') || ' ' || p.currency || ' من الدفعة ' || p.code, '/payments');
end $$;

create function public.waive_installment(p_installment uuid, p_amount bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.installments; c public.contracts; r text := app.require_reason(p_reason);
begin
  select contract_id into c.id from public.installments where id = p_installment;
  select * into c from public.contracts where id = c.id for update;
  perform app.require_perm(c.project_id, 'payments.adjust');
  select * into i from public.installments where id = p_installment for update;
  if p_amount is null or p_amount <= 0 or i.voided or p_amount > i.amount - i.waived_amount - coalesce((select sum(amount) from public.payment_allocations where installment_id = i.id),0) then raise exception 'AMOUNT_EXCEEDS_BALANCE' using errcode='22023'; end if;
  insert into public.financial_adjustments(installment_id, amount, reason, created_by) values (i.id, p_amount, r, auth.uid());
  update public.installments set waived_amount = waived_amount + p_amount where id = i.id;
  update public.contracts set status = 'completed', updated_at = now() where id = c.id and status = 'active' and app.contract_balance(c.id) = 0;
  perform app.audit(c.project_id, 'installment.waived', 'installment', i.id::text, c.code || ' / ' || i.seq, null, jsonb_build_object('amount', p_amount), r);
end $$;

create function public.resolve_reconciliation(p_record uuid, p_resolution text) returns void
language plpgsql security definer set search_path = '' as $$
declare x public.reconciliation_records; r text := app.require_reason(p_resolution);
begin
  select * into x from public.reconciliation_records where id = p_record for update;
  perform app.require_perm(x.project_id, 'payments.approve');
  if x.status <> 'open' then raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
  update public.reconciliation_records set status = 'resolved', resolved_by = auth.uid(), resolution = r, resolved_at = now() where id = x.id;
  perform app.audit(x.project_id, 'reconciliation.resolved', 'reconciliation', x.id::text, x.kind, null, null, r);
end $$;

-- التحقق العام من QR: لا اسم ولا قطعة ولا هاتف
create function public.verify_receipt(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('valid', p.status = 'confirmed', 'number', r.number, 'amount', p.amount, 'currency', p.currency, 'issued_at', r.issued_at, 'is_demo', pj.is_demo,
    'project', pj.name, 'refunded', coalesce((select sum(amount) from public.refunds where payment_id = p.id and status = 'confirmed'),0))
    from public.receipts r join public.payments p on p.id = r.payment_id join public.projects pj on pj.id = p.project_id where r.verify_token = p_token), '{"valid": false}'::jsonb)
$$;
