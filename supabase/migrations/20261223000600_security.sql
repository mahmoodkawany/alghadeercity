-- أدوار وصلاحيات مرجعية + RLS (deny by default) + التخزين + الصلاحيات الصريحة
insert into public.roles(key, name_ar, description_ar, rank) values
 ('general_manager','المدير العام / المطوّر','رؤية وإدارة شاملة ضمن المشروع',100),('operations_manager','مدير العمليات / GIS','الخرائط والعقارات والأسعار والحجوزات',60),
 ('accountant','المحاسب','الدفعات والأقساط والتقارير المالية',50),('support','الدعم ومراجعة المستمسكات','التذاكر ومراجعة الوثائق',40),
 ('sales','موظف المبيعات','الخريطة وحالات الحجز والعملاء المكلّف بهم',30),('auditor','المدقق','قراءة السجل والتقارير دون تعديل',20),('investor_viewer','مستثمر إداري','مؤشرات مجمعة للقراءة فقط',10);
insert into public.permissions(key, resource, action, name_ar) select k, split_part(k,'.',1), split_part(k,'.',2), n from (values
 ('dashboard.read','عرض المؤشرات'),('dashboard.finance','عرض المؤشرات المالية'),('properties.read','عرض كل العقارات'),('properties.create','إضافة عقار'),('properties.update','تعديل عقار'),('properties.publish','نشر عقار'),('properties.archive','أرشفة عقار'),('properties.import','استيراد مخطط'),
 ('prices.update','تعديل الأسعار'),('customers.read','عرض العملاء'),('customers.read_assigned','عرض العملاء المكلّف بهم'),('customers.assign','تكليف موظف بعميل'),
 ('reservations.read','عرض الحجوزات'),('reservations.read_assigned','عرض حجوزات العملاء المكلّف بهم'),('reservations.create','حجز يدوي'),('reservations.approve','اعتماد الحجوزات'),('reservations.extend','تمديد الحجز'),('reservations.cancel','إلغاء الحجز'),
 ('verification.read','الاطلاع على المستمسكات'),('verification.review','مراجعة المستمسكات'),('contracts.read','عرض العقود'),('contracts.create','إنشاء العقود'),('contracts.approve','اعتماد العقود'),('contracts.cancel','إلغاء العقود'),
 ('payments.read','عرض الدفعات'),('payments.create','تسجيل دفعة'),('payments.approve','اعتماد الدفعات'),('payments.refund','طلب استرداد'),('payments.adjust','إعفاء وتسوية'),('payments.remind','تنبيه المتأخرين'),('payments.export','تصدير التقارير المالية'),
 ('documents.read','عرض الأرشيف'),('documents.create','رفع الوثائق'),('documents.approve','اعتماد الوثائق'),('analytics.read','التحليلات'),('content.manage','إدارة المحتوى'),('notifications.send','إرسال الإشعارات'),('tickets.read','عرض التذاكر'),('tickets.manage','إدارة التذاكر'),
 ('staff.manage','إدارة الموظفين'),('roles.manage','إدارة الأدوار'),('settings.manage','إدارة الإعدادات'),('audit.read','سجل التدقيق')) v(k,n);
insert into public.role_permissions select 'general_manager', key from public.permissions;
insert into public.role_permissions select r, p from (values
 ('operations_manager', array['dashboard.read','properties.read','properties.create','properties.update','properties.publish','properties.archive','properties.import','prices.update','customers.read','customers.assign','reservations.read','reservations.create','reservations.approve','reservations.extend','reservations.cancel','contracts.read','contracts.create','documents.read','documents.create','analytics.read','content.manage']),
 ('accountant', array['dashboard.read','dashboard.finance','properties.read','customers.read','contracts.read','payments.read','payments.create','payments.approve','payments.refund','payments.remind','payments.export']),
 ('support', array['dashboard.read','properties.read','customers.read','reservations.read','reservations.approve','verification.read','verification.review','tickets.read','tickets.manage','documents.create']),
 ('sales', array['properties.read','customers.read_assigned','reservations.read_assigned','reservations.create']),
 ('auditor', array['dashboard.read','dashboard.finance','properties.read','reservations.read','contracts.read','payments.read','payments.export','audit.read']),
 ('investor_viewer', array['dashboard.read','dashboard.finance'])) x(r, ps), unnest(ps) p;

-- ===== RLS على كل جدول =====
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop execute format('alter table public.%I enable row level security', t.tablename); end loop;
end $$;
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.projects_with(text), app.has_perm(uuid,text), app.can_read_customer(uuid), app.setting(uuid,text,jsonb) to anon, authenticated;

-- كتالوج عام: المنشور وغير المحجوب فقط، ولا يحوي أي بيانات عملاء
grant select on public.projects, public.project_phases, public.districts, public.blocks, public.streets, public.buildings, public.property_types, public.properties, public.property_geometries, public.facilities, public.property_media, public.project_updates, public.progress_reports, public.faq_items, public.app_settings, public.feature_flags to anon, authenticated;
create policy projects_read on public.projects for select to anon, authenticated using (is_published or id = any((select app.projects_with('properties.read'))::uuid[]) or id = any((select app.projects_with('dashboard.read'))::uuid[]));
create function app.published_projects() returns uuid[] language sql stable security definer set search_path = '' as $$ select coalesce(array_agg(id),'{}') from public.projects where is_published $$;
grant execute on function app.published_projects() to anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['project_phases','districts','blocks','streets','buildings'] loop
    execute format('create policy %1$s_read on public.%1$I for select to anon, authenticated using (project_id = any((select app.published_projects())::uuid[]) or project_id = any((select app.projects_with(''properties.read''))::uuid[]))', t);
  end loop; end $$;
create policy types_read on public.property_types for select to anon, authenticated using (true);
create policy facilities_read on public.facilities for select to anon, authenticated using ((is_published and project_id = any((select app.published_projects())::uuid[])) or project_id = any((select app.projects_with('properties.read'))::uuid[]));
create policy properties_public on public.properties for select to anon, authenticated using (is_published and archived_at is null and status <> 'blocked' and project_id = any((select app.published_projects())::uuid[]));
create policy properties_staff on public.properties for select to authenticated using (project_id = any((select app.projects_with('properties.read'))::uuid[]));
create policy properties_owner on public.properties for select to authenticated using (exists (select 1 from public.reservations r where r.property_id = properties.id and r.customer_id = (select auth.uid())));
create policy geometries_read on public.property_geometries for select to anon, authenticated using (exists (select 1 from public.properties p where p.id = property_id));
create policy media_read on public.property_media for select to anon, authenticated using (exists (select 1 from public.properties p where p.id = property_id));
create policy updates_read on public.project_updates for select to anon, authenticated using ((status = 'published' and publish_at <= now() and project_id = any((select app.published_projects())::uuid[])) or project_id = any((select app.projects_with('content.manage'))::uuid[]));
create policy progress_read on public.progress_reports for select to anon, authenticated using (is_official and project_id = any((select app.published_projects())::uuid[]) or project_id = any((select app.projects_with('content.manage'))::uuid[]));
create policy faq_read on public.faq_items for select to anon, authenticated using (is_published or project_id = any((select app.projects_with('content.manage'))::uuid[]));
create policy settings_read on public.app_settings for select to anon, authenticated using (is_public or project_id = any((select app.projects_with('settings.manage'))::uuid[]));
create policy flags_read on public.feature_flags for select to anon, authenticated using (true);

-- بيانات العملاء والموظفين
grant select on public.profiles, public.customers, public.reservations, public.reservation_events, public.verification_requests, public.verification_documents, public.contracts, public.contract_parties, public.contract_versions, public.contract_acceptances, public.contract_templates, public.payment_plans, public.installments,
  public.payments, public.payment_allocations, public.refunds, public.financial_adjustments, public.receipts, public.reconciliation_records, public.documents, public.document_versions, public.document_categories, public.document_access_logs, public.support_tickets, public.ticket_messages, public.ticket_attachments, public.notifications, public.notification_campaigns,
  public.audit_logs, public.roles, public.permissions, public.role_permissions, public.user_roles, public.price_history, public.property_status_history, public.price_change_batches, public.v_installments, public.v_contracts to authenticated;

create policy profiles_self on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_staff on public.profiles for select to authenticated using (app.can_read_customer(id));
create policy customers_read on public.customers for select to authenticated using (user_id = (select auth.uid()) or project_id = any((select app.projects_with('customers.read'))::uuid[]) or (assigned_to = (select auth.uid()) and project_id = any((select app.projects_with('customers.read_assigned'))::uuid[])));
create policy reservations_read on public.reservations for select to authenticated using (customer_id = (select auth.uid()) or project_id = any((select app.projects_with('reservations.read'))::uuid[]) or project_id = any((select app.projects_with('contracts.read'))::uuid[])
  or ((assigned_to = (select auth.uid()) or created_by = (select auth.uid())) and project_id = any((select app.projects_with('reservations.read_assigned'))::uuid[])));
create policy reservation_events_read on public.reservation_events for select to authenticated using (exists (select 1 from public.reservations r where r.id = reservation_id));
create policy verification_requests_read on public.verification_requests for select to authenticated using (customer_id = (select auth.uid()) or project_id = any((select app.projects_with('verification.read'))::uuid[]));
create policy verification_documents_read on public.verification_documents for select to authenticated using (exists (select 1 from public.verification_requests q where q.id = request_id));
-- العميل لا يرى المسودة قبل اعتمادها
create policy contracts_read on public.contracts for select to authenticated using ((customer_id = (select auth.uid()) and status not in ('draft','pending_approval')) or project_id = any((select app.projects_with('contracts.read'))::uuid[]));
do $$ declare t text; begin
  foreach t in array array['contract_parties','contract_versions','payment_plans','installments'] loop
    execute format('create policy %1$s_read on public.%1$I for select to authenticated using (exists (select 1 from public.contracts c where c.id = contract_id))', t);
  end loop; end $$;
create policy acceptances_read on public.contract_acceptances for select to authenticated using (exists (select 1 from public.contract_versions v where v.id = version_id));
create policy templates_read on public.contract_templates for select to authenticated using (project_id = any((select app.projects_with('contracts.read'))::uuid[]));
create policy payments_read on public.payments for select to authenticated using (customer_id = (select auth.uid()) or project_id = any((select app.projects_with('payments.read'))::uuid[]));
-- مجموع المدفوع يظهر لمن يرى العقد مع صلاحية مالية، أو لصاحبه
create policy allocations_read on public.payment_allocations for select to authenticated using (exists (select 1 from public.payments p where p.id = payment_id));
create policy refunds_read on public.refunds for select to authenticated using (exists (select 1 from public.payments p where p.id = payment_id));
create policy receipts_read on public.receipts for select to authenticated using (exists (select 1 from public.payments p where p.id = payment_id));
create policy adjustments_read on public.financial_adjustments for select to authenticated using (exists (select 1 from public.installments i join public.contracts c on c.id = i.contract_id where i.id = installment_id and c.project_id = any((select app.projects_with('payments.read'))::uuid[])));
create policy reconciliation_read on public.reconciliation_records for select to authenticated using (project_id = any((select app.projects_with('payments.read'))::uuid[]));
create policy documents_read on public.documents for select to authenticated using (project_id = any((select app.projects_with('documents.read'))::uuid[]) or (customer_id = (select auth.uid()) and status = 'approved' and category_key in (select key from public.document_categories where customer_visible)));
create policy document_versions_read on public.document_versions for select to authenticated using (exists (select 1 from public.documents d where d.id = document_id));
create policy document_categories_read on public.document_categories for select to authenticated using (true);
create policy document_logs_read on public.document_access_logs for select to authenticated using (project_id = any((select app.projects_with('audit.read'))::uuid[]));
create policy tickets_read on public.support_tickets for select to authenticated using (customer_id = (select auth.uid()) or project_id = any((select app.projects_with('tickets.read'))::uuid[]));
create policy ticket_messages_read on public.ticket_messages for select to authenticated using (exists (select 1 from public.support_tickets t where t.id = ticket_id and (not is_internal or t.project_id = any((select app.projects_with('tickets.read'))::uuid[]))));
create policy ticket_attachments_read on public.ticket_attachments for select to authenticated using (exists (select 1 from public.ticket_messages m where m.id = message_id));
create policy notifications_read on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy campaigns_read on public.notification_campaigns for select to authenticated using (project_id = any((select app.projects_with('notifications.send'))::uuid[]));
create policy audit_read on public.audit_logs for select to authenticated using (project_id = any((select app.projects_with('audit.read'))::uuid[]));
create policy roles_read on public.roles for select to authenticated using (true);
create policy permissions_read on public.permissions for select to authenticated using (true);
create policy role_permissions_read on public.role_permissions for select to authenticated using (cardinality((select app.projects_with('staff.manage'))::uuid[]) > 0);
create policy user_roles_read on public.user_roles for select to authenticated using (user_id = (select auth.uid()) or project_id = any((select app.projects_with('staff.manage'))::uuid[]) or project_id = any((select app.projects_with('customers.assign'))::uuid[]));
create policy price_history_read on public.price_history for select to authenticated using (exists (select 1 from public.properties p where p.id = property_id and p.project_id = any((select app.projects_with('properties.read'))::uuid[])));
create policy status_history_read on public.property_status_history for select to authenticated using (exists (select 1 from public.properties p where p.id = property_id and p.project_id = any((select app.projects_with('properties.read'))::uuid[])));
create policy price_batches_read on public.price_change_batches for select to authenticated using (project_id = any((select app.projects_with('prices.update'))::uuid[]));
-- بلا سياسة ولا منح (service_role فقط): payment_webhook_events, payment_attempts, notification_jobs, notification_deliveries, device_tokens, analytics_events, verification_reviews

-- ===== Views =====
create view public.v_map_properties with (security_invoker = true) as
select p.id, p.project_id, p.block_id, p.street_id, b.name as block_name, d.name as district_name, s.name as street_name, p.number, p.type_key, ty.name_ar as type_name, p.area_sqm, p.price_per_sqm, p.total_price, p.currency, p.direction, p.street_width_m, p.is_corner, p.view_note, p.nearby, p.features,
  p.status, p.is_published, p.is_demo, p.version, p.updated_at, extensions.st_asgeojson(g.geom, 7)::jsonb as geometry
from public.properties p join public.blocks b on b.id = p.block_id join public.districts d on d.id = b.district_id left join public.streets s on s.id = p.street_id join public.property_types ty on ty.key = p.type_key left join public.property_geometries g on g.property_id = p.id
where p.archived_at is null;
create view public.v_map_layers with (security_invoker = true) as
select id, project_id, 'block' as layer, name, null::text as kind, extensions.st_asgeojson(geom,7)::jsonb as geometry from public.blocks where geom is not null
union all select id, project_id, 'street', name, null, extensions.st_asgeojson(geom,7)::jsonb from public.streets where geom is not null
union all select id, project_id, 'facility', name, kind, extensions.st_asgeojson(geom,7)::jsonb from public.facilities;
create view public.v_reservations with (security_invoker = true) as
select r.*, p.number as property_number, b.name as block_name, s.name as street_name, p.area_sqm, pr.full_name as customer_name, pr.phone as customer_phone, st.full_name as assigned_name,
  c.id as contract_id, c.code as contract_code, c.status as contract_status
from public.reservations r join public.properties p on p.id = r.property_id join public.blocks b on b.id = p.block_id left join public.streets s on s.id = p.street_id
left join public.profiles pr on pr.id = r.customer_id left join public.profiles st on st.id = r.assigned_to left join public.contracts c on c.reservation_id = r.id and c.status <> 'cancelled';
create view public.v_payments with (security_invoker = true) as
select p.*, pr.full_name as customer_name, pp.number as property_number, b.name as block_name, c.code as contract_code, rc.number as receipt_number, rc.verify_token, rc.issued_at as receipt_issued_at, rc.snapshot as receipt_snapshot,
  coalesce(f.refunded,0)::bigint as refunded, (case when p.status in ('confirmed','refunded') then p.amount - coalesce(f.refunded,0) else 0 end)::bigint as net_amount
from public.payments p join public.reservations r on r.id = p.reservation_id join public.properties pp on pp.id = r.property_id join public.blocks b on b.id = pp.block_id left join public.profiles pr on pr.id = p.customer_id left join public.contracts c on c.id = p.contract_id left join public.receipts rc on rc.payment_id = p.id
left join lateral (select sum(amount) as refunded from public.refunds where payment_id = p.id and status = 'confirmed') f on true;
create view public.v_customers with (security_invoker = true) as
select c.project_id, c.user_id, c.assigned_to, c.created_at, p.full_name, p.phone, p.email, p.is_active, a.full_name as assigned_name, (select count(*) from public.reservations r where r.customer_id = c.user_id and r.project_id = c.project_id) as reservations, (select count(*) from public.contracts k where k.customer_id = c.user_id and k.project_id = c.project_id and k.status <> 'cancelled') as contracts
from public.customers c left join public.profiles p on p.id = c.user_id left join public.profiles a on a.id = c.assigned_to;
create view public.v_documents with (security_invoker = true) as
select d.*, k.name_ar as category_name, v.id as version_id, v.version_no, v.mime, v.size_bytes, v.created_at as version_at, c.code as contract_code, p.number as property_number, pr.full_name as customer_name
from public.documents d join public.document_categories k on k.key = d.category_key left join lateral (select * from public.document_versions where document_id = d.id order by version_no desc limit 1) v on true left join public.contracts c on c.id = d.contract_id left join public.properties p on p.id = d.property_id left join public.profiles pr on pr.id = d.customer_id;
create view public.v_staff with (security_invoker = true) as
select ur.project_id, ur.user_id, ur.role_key, r.name_ar as role_name, p.full_name, p.email, p.is_active from public.user_roles ur join public.roles r on r.key = ur.role_key left join public.profiles p on p.id = ur.user_id;
create view public.v_tickets with (security_invoker = true) as
select t.*, p.full_name as customer_name, a.full_name as assigned_name from public.support_tickets t left join public.profiles p on p.id = t.customer_id left join public.profiles a on a.id = t.assigned_to;
grant select on public.v_map_properties, public.v_map_layers to anon, authenticated;
grant select on public.v_reservations, public.v_payments, public.v_customers, public.v_documents, public.v_staff, public.v_tickets to authenticated;
grant select on all tables in schema public to service_role;
grant select, insert, update on public.device_tokens to service_role;

-- ===== RPC المتاحة =====
grant execute on function public.verify_receipt(uuid), public.track_property_view(uuid,text), public.server_now() to anon;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
    and not exists (select 1 from pg_depend dep where dep.objid = p.oid and dep.deptype = 'e')
    and p.proname not in ('process_payment_webhook','claim_notification_jobs','complete_notification_jobs') loop
    execute format('grant execute on function %s to authenticated', f.sig); end loop; end $$;
grant execute on function public.process_payment_webhook(text,text,uuid,text,text,bigint,text,jsonb), public.claim_notification_jobs(int), public.complete_notification_jobs(jsonb) to service_role;

-- ===== التخزين: الحاويات خاصة. رفع إلى مجلد المستخدم فقط، ولا قراءة مباشرة لأحد =====
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values
 ('verification','verification',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']),('documents','documents',false,26214400,array['image/jpeg','image/png','image/webp','application/pdf']),
 ('public-media','public-media',true,10485760,array['image/jpeg','image/png','image/webp']) on conflict (id) do nothing;
create policy verification_upload on storage.objects for insert to authenticated with check (bucket_id = 'verification' and split_part(name,'/',1) = (select auth.uid())::text);
create policy documents_upload on storage.objects for insert to authenticated with check (bucket_id = 'documents' and split_part(name,'/',1) = any((select app.projects_with('documents.create'))::text[]));
create policy media_upload on storage.objects for insert to authenticated with check (bucket_id = 'public-media' and split_part(name,'/',1) = any((select app.projects_with('content.manage'))::text[]));

-- ===== Realtime: يطبق RLS نفسها على كل مشترك =====
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.properties, public.reservations, public.contracts, public.payments, public.notifications, public.project_updates, public.ticket_messages;
  end if;
end $$;
-- ===== الجدولة =====
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('alghadeer-minutely', '* * * * *', 'select app.run_minutely()');
    perform cron.schedule('alghadeer-reminders', '0 6 * * *', 'select app.run_installment_reminders()'); -- 09:00 بغداد
  end if;
end $$;
