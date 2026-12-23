-- المرحلة 2: المدينة والعقارات وGIS والأسعار
create type public.property_status as enum ('available','reserved','sold','blocked');

create table public.project_phases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null, sort int not null default 0
);
create table public.districts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null, unique (project_id, name)
);
create table public.blocks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  district_id uuid not null references public.districts(id) on delete restrict,
  phase_id uuid references public.project_phases(id),
  name text not null, geom extensions.geometry(Polygon, 4326), unique (project_id, name)
);
create table public.streets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  block_id uuid references public.blocks(id) on delete restrict,
  name text not null, width_m numeric(5,1) check (width_m > 0),
  geom extensions.geometry(LineString, 4326), unique (project_id, name)
);
create table public.buildings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  block_id uuid references public.blocks(id), name text not null, floors int check (floors > 0)
);
create table public.property_types (key text primary key, name_ar text not null);
insert into public.property_types values ('land','أرض سكنية'),('house','دار سكنية'),('apartment','شقة'),('commercial','تجاري');

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete restrict,
  block_id uuid not null references public.blocks(id) on delete restrict,
  street_id uuid references public.streets(id) on delete restrict,
  building_id uuid references public.buildings(id) on delete restrict,
  type_key text not null references public.property_types(key),
  number text not null check (number ~ '^[0-9A-Za-z\-/]{1,20}$'),
  area_sqm numeric(10,2) not null check (area_sqm > 0),
  -- المال أعداد صحيحة بأصغر وحدة معتمدة للعملة (الدينار دون كسور)
  price_per_sqm bigint not null check (price_per_sqm > 0),
  total_price bigint not null generated always as (round(area_sqm * price_per_sqm)::bigint) stored,
  currency char(3) not null default 'IQD',
  direction text, street_width_m numeric(5,1), is_corner boolean not null default false,
  view_note text, nearby text[] not null default '{}', features text[] not null default '{}',
  status public.property_status not null default 'available',
  is_published boolean not null default false,
  is_demo boolean not null default false,
  archived_at timestamptz,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, block_id, number)
);
create index properties_number_idx on public.properties(project_id, number);
create index properties_street_idx on public.properties(street_id);
create index properties_filter_idx on public.properties(project_id, status, type_key, total_price) where is_published and archived_at is null;

create table public.property_geometries (
  property_id uuid primary key references public.properties(id) on delete cascade,
  geom extensions.geometry(Polygon, 4326) not null check (extensions.st_isvalid(geom)),
  updated_at timestamptz not null default now()
);
create index property_geom_gix on public.property_geometries using gist (geom);

create table public.facilities (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('school','park','mosque','clinic','market','sports','gate','other')),
  name text not null, geom extensions.geometry(Geometry, 4326) not null, is_published boolean not null default true
);
create table public.property_media (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  kind text not null check (kind in ('photo','plan','model3d')),
  storage_path text not null, caption text, is_demo boolean not null default false, sort int not null default 0
);
create table public.price_history (
  id bigint generated always as identity primary key,
  property_id uuid not null references public.properties(id) on delete restrict,
  old_price_per_sqm bigint, new_price_per_sqm bigint not null,
  batch_id uuid, reason text, changed_by uuid, created_at timestamptz not null default now()
);
create index price_history_property_idx on public.price_history(property_id, created_at desc);
create table public.property_status_history (
  id bigint generated always as identity primary key,
  property_id uuid not null references public.properties(id) on delete restrict,
  old_status public.property_status, new_status public.property_status not null,
  reason text, changed_by uuid, created_at timestamptz not null default now()
);
create index status_history_property_idx on public.property_status_history(property_id, created_at desc);
create table public.price_change_batches (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  scope jsonb not null, mode text not null check (mode in ('percent','amount','set')), value numeric not null,
  reason text not null, status text not null default 'scheduled' check (status in ('scheduled','applied','canceled')),
  effective_at timestamptz not null default now(), affected int, created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(), applied_at timestamptz
);

create function app.track_property() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      -- الانتقالات المشروعة فقط
      if not ((old.status, new.status) in (('available','reserved'),('blocked','reserved'),('reserved','available'),('reserved','blocked'),
        ('reserved','sold'),('sold','available'),('available','blocked'),('blocked','available'))) then
        raise exception 'INVALID_TRANSITION' using errcode='22023'; end if;
      insert into public.property_status_history(property_id, old_status, new_status, reason, changed_by)
      values (new.id, old.status, new.status, nullif(current_setting('app.reason', true),''), auth.uid());
    end if;
    if new.price_per_sqm is distinct from old.price_per_sqm then
      insert into public.price_history(property_id, old_price_per_sqm, new_price_per_sqm, batch_id, reason, changed_by)
      values (new.id, old.price_per_sqm, new.price_per_sqm, nullif(current_setting('app.batch', true),'')::uuid, nullif(current_setting('app.reason', true),''), auth.uid());
    end if;
    new.version := old.version + 1; new.updated_at := now();
    return new;
  end if;
  return new;
end $$;
create trigger properties_track before update on public.properties for each row execute function app.track_property();
create trigger price_history_immutable before update or delete on public.price_history for each row execute function app.block_mutation();
create trigger status_history_immutable before update or delete on public.property_status_history for each row execute function app.block_mutation();

-- ===== الهندسة =====
create function app.parse_polygon(p_geojson jsonb) returns extensions.geometry
language plpgsql stable set search_path = '' as $$
declare g extensions.geometry;
begin
  begin
    g := extensions.st_setsrid(extensions.st_force2d(extensions.st_geomfromgeojson(p_geojson::text)), 4326);
  exception when others then raise exception 'GEOMETRY_INVALID' using errcode='22023'; end;
  if extensions.geometrytype(g) = 'MULTIPOLYGON' and extensions.st_numgeometries(g) = 1 then g := extensions.st_geometryn(g, 1); end if;
  if extensions.geometrytype(g) <> 'POLYGON' then raise exception 'GEOMETRY_NOT_POLYGON' using errcode='22023'; end if;
  if extensions.st_xmin(g) < -180 or extensions.st_xmax(g) > 180 or extensions.st_ymin(g) < -90 or extensions.st_ymax(g) > 90 then
    raise exception 'GEOMETRY_WRONG_CRS' using errcode='22023'; end if;
  if not extensions.st_isvalid(g) or extensions.st_area(g) = 0 then raise exception 'GEOMETRY_INVALID' using errcode='22023', detail = extensions.st_isvalidreason(g); end if;
  return g;
end $$;

-- تداخل حقيقي: يتجاوز 1% من مساحة القطعة الأصغر (يسمح بتلامس الحدود)
create function app.find_overlap(p_project uuid, p_geom extensions.geometry, p_exclude uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.number from public.property_geometries g join public.properties p on p.id = g.property_id
  where p.project_id = p_project and p.archived_at is null and p.id is distinct from p_exclude
    and extensions.st_intersects(g.geom, p_geom)
    and extensions.st_area(extensions.st_intersection(g.geom, p_geom)) > 0.01 * least(extensions.st_area(g.geom), extensions.st_area(p_geom))
  limit 1
$$;

create function public.set_property_geometry(p_property uuid, p_geometry jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare pr public.properties; g extensions.geometry; o text;
begin
  select * into pr from public.properties where id = p_property for update;
  perform app.require_perm(pr.project_id, 'properties.update');
  g := app.parse_polygon(p_geometry);
  o := app.find_overlap(pr.project_id, g, p_property);
  if o is not null then raise exception 'GEOMETRY_OVERLAP' using errcode='22023', detail = o; end if;
  insert into public.property_geometries values (p_property, g, now()) on conflict (property_id) do update set geom = excluded.geom, updated_at = now();
  update public.properties set updated_at = now() where id = p_property;
  perform app.audit(pr.project_id, 'property.geometry_updated', 'property', p_property::text, pr.number);
end $$;

create function public.save_property(p_project uuid, p_data jsonb, p_id uuid default null, p_expected_version int default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare old public.properties; v uuid;
begin
  if p_id is null then
    perform app.require_perm(p_project, 'properties.create');
    if not exists (select 1 from public.blocks where id = (p_data->>'block_id')::uuid and project_id = p_project)
      or (p_data->>'street_id' is not null and not exists (select 1 from public.streets where id = (p_data->>'street_id')::uuid and project_id = p_project))
      then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
    insert into public.properties(project_id, block_id, street_id, type_key, number, area_sqm, price_per_sqm, currency, direction, street_width_m, is_corner, view_note, nearby, features, is_published)
    values (p_project, (p_data->>'block_id')::uuid, (p_data->>'street_id')::uuid, p_data->>'type_key', p_data->>'number', (p_data->>'area_sqm')::numeric, (p_data->>'price_per_sqm')::bigint,
      (select currency from public.projects where id = p_project), p_data->>'direction', (p_data->>'street_width_m')::numeric, coalesce((p_data->>'is_corner')::boolean,false), p_data->>'view_note',
      array(select jsonb_array_elements_text(coalesce(p_data->'nearby','[]'))), array(select jsonb_array_elements_text(coalesce(p_data->'features','[]'))),
      coalesce((p_data->>'is_published')::boolean,false) and app.has_perm(p_project,'properties.publish')) returning id into v;
    perform app.audit(p_project, 'property.created', 'property', v::text, p_data->>'number', null, p_data);
    return v;
  end if;
  select * into old from public.properties where id = p_id and project_id = p_project for update;
  if not found then raise exception 'NOT_FOUND' using errcode='P0002'; end if;
  perform app.require_perm(p_project, 'properties.update');
  if p_expected_version is not null and p_expected_version <> old.version then raise exception 'STALE_VERSION' using errcode='40001'; end if;
  -- المساحة تؤثر في السعر الكلي، فلا تتغير لعقار محجوز أو مباع
  if p_data ? 'area_sqm' and (p_data->>'area_sqm')::numeric <> old.area_sqm and old.status in ('reserved','sold') then raise exception 'PROPERTY_LOCKED' using errcode='22023'; end if;
  if p_data ? 'is_published' and (p_data->>'is_published')::boolean <> old.is_published then perform app.require_perm(p_project, 'properties.publish'); end if;
  update public.properties set
    area_sqm = coalesce((p_data->>'area_sqm')::numeric, area_sqm),
    direction = case when p_data ? 'direction' then p_data->>'direction' else direction end,
    street_width_m = case when p_data ? 'street_width_m' then (p_data->>'street_width_m')::numeric else street_width_m end,
    is_corner = coalesce((p_data->>'is_corner')::boolean, is_corner),
    view_note = case when p_data ? 'view_note' then p_data->>'view_note' else view_note end,
    nearby = case when p_data ? 'nearby' then array(select jsonb_array_elements_text(p_data->'nearby')) else nearby end,
    features = case when p_data ? 'features' then array(select jsonb_array_elements_text(p_data->'features')) else features end,
    is_published = coalesce((p_data->>'is_published')::boolean, is_published)
  where id = p_id;
  perform app.audit(p_project, 'property.updated', 'property', p_id::text, old.number, to_jsonb(old) - 'created_at' - 'updated_at', p_data);
  return p_id;
end $$;

create function public.archive_property(p_property uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare pr public.properties; r text := app.require_reason(p_reason);
begin
  select * into pr from public.properties where id = p_property for update;
  perform app.require_perm(pr.project_id, 'properties.archive');
  if pr.status in ('reserved','sold') then raise exception 'PROPERTY_LOCKED' using errcode='22023'; end if;
  update public.properties set archived_at = now(), is_published = false where id = p_property;
  perform app.audit(pr.project_id, 'property.archived', 'property', p_property::text, pr.number, null, null, r);
end $$;

-- يدوياً: متاح <-> محجوب فقط. محجوز/مباع لا يحدثان إلا عبر مسار الحجز والعقد.
create function public.set_property_blocked(p_property uuid, p_blocked boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare pr public.properties; r text := app.require_reason(p_reason);
begin
  select * into pr from public.properties where id = p_property for update;
  perform app.require_perm(pr.project_id, 'properties.update');
  if pr.status not in ('available','blocked') then raise exception 'PROPERTY_LOCKED' using errcode='22023'; end if;
  perform set_config('app.reason', r, true);
  update public.properties set status = case when p_blocked then 'blocked' else 'available' end::public.property_status where id = p_property;
  perform app.audit(pr.project_id, 'property.status_changed', 'property', p_property::text, pr.number, to_jsonb(pr.status), to_jsonb(p_blocked), r);
end $$;

-- ===== الأسعار =====
create function app.price_targets(p_project uuid, p_scope jsonb, p_mode text, p_value numeric)
returns table (id uuid, number text, block text, street text, area_sqm numeric, old_price bigint, new_price bigint, old_total bigint, new_total bigint)
language sql stable security definer set search_path = '' as $$
  select t.id, t.number, t.block, t.street, t.area_sqm, t.price_per_sqm, t.np, t.total_price, round(t.area_sqm * t.np)::bigint from (
    select p.*, b.name as block, s.name as street,
      case p_mode when 'percent' then round(p.price_per_sqm * (1 + p_value / 100.0)) when 'amount' then p.price_per_sqm + p_value else p_value end::bigint as np
    from public.properties p join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id
    where p.project_id = p_project and p.archived_at is null and p.status in ('available','blocked')
      and (p_scope ? 'property_ids' or p_scope ? 'street_id' or p_scope ? 'block_id')
      and (not p_scope ? 'property_ids' or p.id in (select x::uuid from jsonb_array_elements_text(p_scope->'property_ids') x))
      and (not p_scope ? 'street_id' or p.street_id = (p_scope->>'street_id')::uuid)
      and (not p_scope ? 'block_id' or p.block_id = (p_scope->>'block_id')::uuid)) t
  order by t.number
$$;
create function public.preview_price_change(p_project uuid, p_scope jsonb, p_mode text, p_value numeric)
returns table (id uuid, number text, block text, street text, area_sqm numeric, old_price bigint, new_price bigint, old_total bigint, new_total bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_perm(p_project, 'prices.update');
  return query select * from app.price_targets(p_project, p_scope, p_mode, p_value);
end $$;

create function app.apply_price_batch(p_batch uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare b public.price_change_batches; n int;
begin
  select * into b from public.price_change_batches where id = p_batch and status = 'scheduled' for update;
  if not found then return 0; end if;
  if exists (select 1 from app.price_targets(b.project_id, b.scope, b.mode, b.value) t where t.new_price <= 0) then raise exception 'INVALID_PRICE' using errcode='22023'; end if;
  perform set_config('app.reason', b.reason, true); perform set_config('app.batch', b.id::text, true);
  -- إعادة شرط الحالة عند التحديث تحمي عقاراً حُجز بين المعاينة والتطبيق
  update public.properties p set price_per_sqm = t.new_price from app.price_targets(b.project_id, b.scope, b.mode, b.value) t
    where p.id = t.id and p.status in ('available','blocked') and p.price_per_sqm = t.old_price;
  get diagnostics n = row_count;
  perform set_config('app.batch', '', true);
  update public.price_change_batches set status = 'applied', applied_at = now(), affected = n where id = b.id;
  perform app.audit(b.project_id, 'price.changed', 'price_batch', b.id::text, n || ' عقار', null, jsonb_build_object('mode', b.mode, 'value', b.value, 'scope', b.scope, 'affected', n), b.reason);
  return n;
end $$;
create function public.apply_price_change(p_project uuid, p_scope jsonb, p_mode text, p_value numeric, p_reason text, p_expected_count int, p_effective_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r text := app.require_reason(p_reason); n int; b uuid; applied int;
begin
  perform app.require_perm(p_project, 'prices.update');
  select count(*) into n from app.price_targets(p_project, p_scope, p_mode, p_value);
  if n = 0 then raise exception 'NO_TARGETS' using errcode='22023'; end if;
  if n <> p_expected_count then raise exception 'STALE_VERSION' using errcode='40001'; end if;
  insert into public.price_change_batches(project_id, scope, mode, value, reason, effective_at, created_by)
  values (p_project, p_scope, p_mode, p_value, r, coalesce(p_effective_at, now()), auth.uid()) returning id into b;
  if coalesce(p_effective_at, now()) <= now() then applied := app.apply_price_batch(b); end if;
  return jsonb_build_object('batch_id', b, 'applied', applied, 'scheduled', applied is null);
end $$;

-- ===== الاستيراد: فحص كامل ثم اعتماد ذري. لا يُحفظ شيء إذا وُجد خطأ واحد =====
create function public.import_properties(p_project uuid, p_features jsonb, p_commit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f jsonb; a jsonb; i int := 0; errs jsonb := '[]'; warns jsonb := '[]'; g extensions.geometry; o text; v uuid; v_block uuid; v_street uuid;
  seen text[] := '{}'; k text; ok boolean; cnt int := 0;
begin
  perform app.require_perm(p_project, 'properties.import');
  if jsonb_typeof(p_features) <> 'array' or jsonb_array_length(p_features) = 0 then raise exception 'IMPORT_EMPTY' using errcode='22023'; end if;
  if jsonb_array_length(p_features) > 5000 then raise exception 'IMPORT_TOO_LARGE' using errcode='22023'; end if;
  create temp table _imp (row_no int, number text, geom extensions.geometry) on commit drop;
  for f in select * from jsonb_array_elements(p_features) loop
    i := i + 1; ok := true; g := null; a := coalesce(f->'properties','{}');
    k := coalesce(a->>'block','') || '|' || coalesce(a->>'number','');
    select id into v_block from public.blocks where project_id = p_project and name = a->>'block';
    if v_block is null then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'BLOCK_NOT_FOUND', 'detail', a->>'block'); ok := false; end if;
    v_street := null;
    if a->>'street' is not null then
      select id into v_street from public.streets where project_id = p_project and name = a->>'street';
      if v_street is null then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'STREET_NOT_FOUND', 'detail', a->>'street'); ok := false; end if;
    end if;
    if coalesce(a->>'number','') !~ '^[0-9A-Za-z\-/]{1,20}$' then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'NUMBER_INVALID'); ok := false;
    elsif k = any(seen) then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'DUPLICATE_IN_FILE'); ok := false;
    elsif exists (select 1 from public.properties where project_id = p_project and block_id = v_block and number = a->>'number') then
      errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'ALREADY_EXISTS'); ok := false; end if;
    seen := seen || k;
    if coalesce(a->>'area_sqm','') !~ '^\d+(\.\d+)?$' or (a->>'area_sqm')::numeric <= 0 then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'AREA_INVALID'); ok := false; end if;
    if coalesce(a->>'price_per_sqm','') !~ '^\d+$' or (a->>'price_per_sqm')::numeric <= 0 then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'PRICE_INVALID'); ok := false; end if;
    if not exists (select 1 from public.property_types where key = coalesce(a->>'type','land')) then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'TYPE_INVALID'); ok := false; end if;
    if f->'geometry' is null or jsonb_typeof(f->'geometry') = 'null' then
      warns := warns || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'NO_GEOMETRY');
    else
      begin
        g := app.parse_polygon(f->'geometry');
        o := app.find_overlap(p_project, g, null);
        if o is null then select t.number into o from _imp t where extensions.st_intersects(t.geom, g)
          and extensions.st_area(extensions.st_intersection(t.geom, g)) > 0.01 * least(extensions.st_area(t.geom), extensions.st_area(g)) limit 1; end if;
        if o is not null then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', 'GEOMETRY_OVERLAP', 'detail', o); ok := false; end if;
        insert into _imp values (i, a->>'number', g);
      exception when sqlstate '22023' then errs := errs || jsonb_build_object('row', i, 'number', a->>'number', 'code', sqlerrm); ok := false; end;
    end if;
    if ok and p_commit and jsonb_array_length(errs) = 0 then
      insert into public.properties(project_id, block_id, street_id, type_key, number, area_sqm, price_per_sqm, currency, direction, street_width_m, is_corner, nearby)
      values (p_project, v_block, v_street, coalesce(a->>'type','land'), a->>'number', (a->>'area_sqm')::numeric, (a->>'price_per_sqm')::bigint, (select currency from public.projects where id = p_project),
        a->>'direction', nullif(a->>'street_width_m','')::numeric, coalesce((a->>'is_corner')::boolean,false), coalesce(string_to_array(nullif(a->>'nearby',''), '،'), '{}')) returning id into v;
      if g is not null then insert into public.property_geometries values (v, g); end if;
      cnt := cnt + 1;
    end if;
  end loop;
  drop table _imp;
  if p_commit and jsonb_array_length(errs) > 0 then raise exception 'IMPORT_HAS_ERRORS' using errcode='22023', detail = left(errs::text, 2000); end if;
  if p_commit then perform app.audit(p_project, 'property.imported', 'project', p_project::text, cnt || ' عقار', null, jsonb_build_object('count', cnt)); end if;
  return jsonb_build_object('total', i, 'imported', cnt, 'errors', errs, 'warnings', warns);
end $$;
