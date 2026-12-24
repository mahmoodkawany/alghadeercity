-- بيانات تجريبية لخدمات ما بعد البيع. بعد seed.sql فقط، وعلى مشروع is_demo. الأسعار والشروط والأسماء هنا للعرض وليست سياسة معتمدة.
do $$ begin if current_setting('app.environment', true) = 'production' or not exists (select 1 from public.projects where id = '00000000-0000-4000-8000-000000000001' and is_demo) then raise exception 'seed_services.sql للبيئة التجريبية فقط'; end if; end $$;
create function pg_temp.act(p uuid) returns void language sql as $$ select set_config('request.jwt.claims', case when p is null then '' else jsonb_build_object('sub', p, 'role','authenticated','aal','aal1')::text end, true) $$;
-- كلمة المرور عشوائية ومجهولة ما لم تُمرر محلياً عبر app.demo_password
create function pg_temp.mkstaff(p_id uuid, p_name text, p_email text, p_role text) returns void language plpgsql as $$
begin
  insert into auth.users(instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated','authenticated', p_email, extensions.crypt(coalesce(nullif(current_setting('app.demo_password', true),''), encode(extensions.gen_random_bytes(24),'hex')), extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now(), '','','','');
  insert into auth.identities(provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at) values (p_id::text, p_id, jsonb_build_object('sub', p_id, 'email', p_email), 'email', now(), now(), now());
  insert into public.user_roles(user_id, project_id, role_key) values (p_id, '00000000-0000-4000-8000-000000000001', p_role);
end $$;
do $$
declare P uuid := '00000000-0000-4000-8000-000000000001'; gm uuid := '00000000-0000-4000-9000-000000000001'; acc uuid := '00000000-0000-4000-9000-000000000003'; sm uuid := '00000000-0000-4000-9000-000000000007'; tu uuid := '00000000-0000-4000-9000-000000000008';
  pol uuid; tm uuid[] := '{}'; tk uuid[] := '{}'; v uuid; u uuid; prop uuid; i int; x text[]; m int; mt uuid; rd numeric; per date; q uuid; b record; rid uuid; ago int; cat uuid; iss uuid; ti int; bk text; pay uuid; lab bigint; prt bigint;
  teams text[][] := array[['فريق الكهرباء','electricity,street_lighting,generators'],['فريق السباكة والصرف','plumbing,sewage,infrastructure'],['فريق التكييف','hvac'],['فريق الأعمال المدنية','cracks_moisture,doors_windows,roads'],['فريق الخدمات العامة','cleaning,gardens,pest_control,elevators,telecom,security,emergency']];
  techs text[][] := array[['حيدر علي','كهربائي','1'],['سيف مهدي','كهربائي','1'],['كرار حسن','سبّاك','2'],['ماجد كاظم','فني صرف صحي','2'],['ئاراس محمد','فني تكييف','3'],['رعد جبار','بنّاء ودهان','4'],['عادل سمير','نجار ألمنيوم','4'],['نبيل فاضل','خدمات عامة','5']];
  -- العميل، الخدمة، رقم العطل، قبل كم يوم، التغطية، المرحلة، الفريق، التقييم، الوصف
  reqs text[][] := array[
   ['1','plumbing','1','150','warranty','closed','2','5','تسرب مياه تحت مغسلة المطبخ'],['1','electricity','3','96','warranty','closed','1','4','مقبس غرفة الجلوس لا يعمل'],['1','hvac','1','40','out_of_warranty','closed','3','5','المكيف لا يبرّد في غرفة النوم الرئيسية'],['1','cracks_moisture','3','6','warranty','in_progress','4','','بقعة رطوبة تتوسع على جدار الممر'],['1','doors_windows','1','2','out_of_warranty','quote','4','','قفل الباب الرئيسي يعلق عند الفتح'],['1','street_lighting','1','1','free','received','','','عمود الإنارة أمام الدار مطفأ منذ يومين'],
   ['2','plumbing','3','120','warranty','closed','2','4','ضعف ضغط الماء في الطابق العلوي'],['2','sewage','1','60','warranty','closed','2','3','انسداد في صرف الحمام'],['2','electricity','2','3','warranty','team','1','','شرارة عند تشغيل السخان'],['3','cracks_moisture','1','110','warranty','closed','4','4','تشقق شعري في جدار الصالة'],['3','plumbing','1','75','warranty','closed','2','5','تسرب من خزان السطح'],['3','complaints','1','4','','review','','','ضوضاء أعمال البناء بعد منتصف الليل'],
   ['4','hvac','2','88','warranty','closed','3','5','المكيف يسرّب ماء داخل الغرفة'],['4','plumbing','1','20','warranty','await','2','','تسرب عند عداد الماء'],['5','electricity','4','130','warranty','closed','1','2','القاطع الرئيسي يفصل كل مساء'],['5','electricity','4','30','warranty','closed','1','4','القاطع يفصل مرة أخرى عند تشغيل المكيف'],['5','pest_control','1','9','out_of_warranty','quote','5','','صراصير في المطبخ'],['6','doors_windows','2','55','warranty','closed','4','4','نافذة المطبخ لا تُغلق'],
   ['6','cleaning','1','3','free','closed','5','5','لم تُجمع النفايات هذا الأسبوع'],['7','roads','1','25','free','closed','4','4','حفرة عند مدخل الزقاق'],['7','plumbing','2','1','warranty','received','','','انقطاع الماء منذ الصباح'],['8','emergency','2','0','free','review','','','رائحة احتراق من لوحة الكهرباء في الزقاق'],['8','electricity','1','45','warranty','closed','1','5','انقطاع الكهرباء عن نصف الدار'],['9','cracks_moisture','3','70','warranty','closed','4','3','رطوبة في سقف الحمام'],
   ['10','complaints','2','12','','closed','','4','نقترح زيادة مقاعد الحديقة'],['11','gardens','1','8','free','team','5','','الأشجار أمام الدار تحتاج سقياً'],['12','sewage','2','34','warranty','closed','2','4','طفح في المنهول أمام الدار'],['4','electricity','3','5','warranty','visit','1','','مفتاح إنارة الدرج لا يستجيب'],['9','hvac','4','2','warranty','diagnosed','3','','المكيف لا يعمل بعد انقطاع الكهرباء']];
begin
  perform pg_temp.mkstaff(sm, 'مدير خدمات تجريبي', 'services@demo.alghadeer.test', 'services_manager'); perform pg_temp.mkstaff(tu, 'حيدر علي', 'technician@demo.alghadeer.test', 'technician');
  perform pg_temp.act(gm);
  for i in 1..5 loop tm := tm || public.save_service_team(P, null, teams[i][1], '0770000010' || i, i = 3, true, array(select id from public.service_categories where project_id = P and key = any(string_to_array(teams[i][2],',')))); end loop;
  for i in 1..8 loop tk := tk || public.save_technician(P, null, techs[i][1], '0780000020' || i, techs[i][2], tm[techs[i][3]::int], case when i = 1 then tu end, true); end loop;
  pol := public.save_warranty_policy(P, null, 'ضمان الدور السكنية (نموذج تجريبي)', 24, E'نموذج تجريبي يتطلب اعتماد الإدارة ومراجعة قانونية.\n1. يشمل عيوب التنفيذ والمواد في الاستعمال العادي.\n2. لا يشمل سوء الاستعمال أو تعديلات الساكن أو الأجهزة التي ركّبها بنفسه.\n3. يُبلّغ عن العيب من التطبيق فور ظهوره.', true,
    (select jsonb_agg(jsonb_build_object('issue_type_id', t.id, 'covered', not (t.name_ar in ('عطل قفل','كسر زجاج','عطل حنفية أو خلاط','تقشر الطلاء','رائحة كريهة') or c.key = 'hvac' and t.name_ar = 'لا يبرّد'), 'months', case when c.key in ('hvac','doors_windows') then 12 end)) from public.service_issue_types t join public.service_categories c on c.id = t.category_id where c.project_id = P and c.billing = 'warranty'));
  perform public.save_utility_tariff(P, 'electricity', 120, 5000, (date_trunc('month', now()) - interval '2 years')::date); perform public.save_utility_tariff(P, 'water', 350, 3000, (date_trunc('month', now()) - interval '2 years')::date);
  for i in 1..12 loop
    u := ('00000000-0000-4000-a000-' || lpad(i::text,12,'0'))::uuid; select property_id into prop from public.contracts where customer_id = u and status in ('active','completed'); continue when prop is null;
    perform public.issue_property_warranty(prop, pol, current_date - 200 - i * 5);
    foreach bk in array array['electricity','water'] loop
      mt := public.save_utility_meter(prop, null, bk, case bk when 'electricity' then 'E-' else 'W-' end || (10400 + i), case bk when 'electricity' then 1200 + i * 37 else 80 + i * 3 end, true); rd := case bk when 'electricity' then 1200 + i * 37 else 80 + i * 3 end;
      for m in reverse 6..1 loop per := (date_trunc('month', now()) - make_interval(months => m))::date; rd := rd + case bk when 'electricity' then 310 + (i * 53 + m * 71) % 260 else 14 + (i * 5 + m * 7) % 15 end; perform public.record_utility_reading(mt, per, rd, (per + interval '1 month')::date, true, case when m = 1 then current_date + 7 else (per + interval '1 month 14 days')::date end); end loop;
    end loop;
  end loop;
  -- كل الفواتير مسددة عدا الأخيرة لكل عداد، وفواتير العميل الخامس متأخرة
  for b in select id, amount, property_id, period, customer_id from public.utility_bills where project_id = P and period < (date_trunc('month', now()) - interval '1 month')::date and not (customer_id = '00000000-0000-4000-a000-000000000005' and period >= (date_trunc('month', now()) - interval '3 months')::date) loop
    perform pg_temp.act(acc); pay := public.record_service_payment(null, b.id, b.amount, 'cash', null, 'بيانات تجريبية', gen_random_uuid()); perform pg_temp.act(gm); perform public.decide_service_payment(pay, true);
    update public.service_payments set created_at = b.period + interval '1 month 8 days', decided_at = b.period + interval '1 month 9 days' where id = pay; end loop;

  foreach x slice 1 in array reqs loop
    u := ('00000000-0000-4000-a000-' || lpad(x[1],12,'0'))::uuid; ago := x[4]::int; perform pg_temp.act(u); select id into cat from public.service_categories where project_id = P and key = x[2]; select id into iss from public.service_issue_types where category_id = cat and sort = x[3]::int; select property_id into prop from public.contracts where customer_id = u and status in ('active','completed'); continue when prop is null;
    rid := (public.create_service_request(prop, cat, iss, case when x[2] in ('plumbing','sewage') then 'المطبخ أو الحمام' when x[2] in ('hvac','cracks_moisture','electricity') then 'داخل الدار' else 'أمام الدار' end, x[9], case when ago % 3 = 0 then 'high' else 'normal' end, null, null, gen_random_uuid())->>'id')::uuid;
    -- الحد الساعي لا يخص البيانات التجريبية
    update public.service_requests set created_at = now() - make_interval(days => ago, hours => 3) where id = rid; ti := nullif(x[7],'')::int; perform pg_temp.act(sm);
    if x[6] <> 'received' then perform public.review_service_request(rid, 'start'); end if;
    if x[6] not in ('received','review') and x[2] <> 'complaints' then
      if x[5] = 'warranty' or (x[5] = 'out_of_warranty' and x[2] <> 'pest_control') then
        v := public.schedule_service_visit(rid, now() + make_interval(days => 1, hours => (random()*200)::int), 60, null, null);
        if x[6] <> 'visit' then perform public.finish_service_visit(v, true, 'عاين الفني الموقع وحدد سبب العطل.');
          if x[6] <> 'diagnosed' then perform public.decide_service_coverage(rid, x[5], case when public.service_warranty_check(rid)->>'result' not in ('covered','excluded') or (public.service_warranty_check(rid)->>'result' = 'excluded' and x[5] = 'warranty') then 'قرار الإدارة بعد المعاينة' end); end if; end if; end if;
      if x[5] = 'out_of_warranty' then lab := 35000 + ago * 500; prt := 60000 + ago * 1000; q := public.send_service_quote(rid, lab, prt, 'يشمل الأجور والمواد.'); if x[6] <> 'quote' then perform pg_temp.act(u); perform public.decide_service_quote(q, true); perform pg_temp.act(sm); end if; end if;
      if x[6] in ('team','in_progress','await','closed') then
        perform public.assign_service_team(rid, tm[ti], (select id from public.service_technicians where team_id = tm[ti] order by full_name limit 1), case when x[6] = 'team' then now() + interval '1 day 2 hours' + make_interval(hours => ti * 3) end, 90);
        if x[6] <> 'team' then perform public.start_service_work(rid); perform public.save_service_cost(rid, 'labor', 'أجور الفريق', 1 + ago % 3, 25000); perform public.save_service_cost(rid, 'part', (array['وصلة وأنبوب','قاطع كهربائي','غاز تبريد','مادة عازلة وطلاء','مواد متنوعة'])[ti], 1 + ago % 2, 18000 + (ago % 7) * 4000); end if;
        if x[6] in ('await','closed') then perform public.complete_service_work(rid, 'أُصلح العطل وفُحص التشغيل بحضور الساكن.'); end if; end if;
      if x[6] = 'closed' then perform pg_temp.act(u); perform public.confirm_service(rid, true, x[8]::int, case when x[8]::int <= 2 then 'عاد العطل بعد أيام' when x[8]::int = 5 then 'عمل سريع ونظيف' end); end if;
    elsif x[2] = 'complaints' and x[6] = 'closed' then perform public.complete_service_work(rid, 'شكراً على مقترحك. أُدرج ضمن خطة الحديقة.'); perform pg_temp.act(u); perform public.confirm_service(rid, true, x[8]::int); end if;
    update public.service_requests set is_demo = true, first_response_at = case when first_response_at is not null then created_at + make_interval(hours => 1 + ago % 9) end, completed_at = case when completed_at is not null then created_at + make_interval(hours => 14 + (ago * 7) % 90) end, closed_at = case when closed_at is not null then created_at + make_interval(hours => 30 + (ago * 7) % 90) end, rated_at = case when rated_at is not null then created_at + make_interval(hours => 30 + (ago * 7) % 90) end where id = rid;
  end loop;
  u := '00000000-0000-4000-a000-000000000001'; select property_id into prop from public.contracts where customer_id = u and status in ('active','completed');
  if prop is not null then perform pg_temp.act(u);
    v := public.request_visitor_pass(prop, 'عبد الله كريم', 3, 'أ 12345 كركوك', now() + interval '3 hours', now() + interval '9 hours', null); perform pg_temp.act(sm); perform public.decide_visitor_pass(v, true); perform pg_temp.act(u); perform public.request_visitor_pass(prop, 'مندوب توصيل الأثاث', 2, null, now() + interval '1 day', now() + interval '1 day 4 hours', 'شاحنة صغيرة');
    v := public.save_resident_vehicle(prop, 'ب 55210', 'سيدان بيضاء'); perform pg_temp.act(sm); perform public.decide_resident_vehicle(v, 'approved', 'A-14'); perform pg_temp.act('00000000-0000-4000-a000-000000000002'); perform public.save_resident_vehicle((select property_id from public.contracts where customer_id = '00000000-0000-4000-a000-000000000002' and status in ('active','completed')), 'ج 90817', 'دفع رباعي رمادية'); end if;
  perform pg_temp.act(sm); perform public.publish_maintenance_notice(P, (select id from public.service_categories where project_id = P and key = 'plumbing'), null, 'صيانة خط الماء الرئيسي (تجريبي)', 'ينقطع الماء خلال هذه المدة. خزّن حاجتك مسبقاً.', now() + interval '2 days', now() + interval '2 days 4 hours');
  perform pg_temp.act(null); update public.notification_jobs j set status = 'no_device' from public.notifications n where n.id = j.notification_id and n.kind = 'service' and j.status = 'queued';
end $$;
-- الزيارات المنجزة تقع بين تقديم الطلب وإنجازه، لا في المستقبل
update public.service_visits v set scheduled_at = date_trunc('hour', r.created_at) + interval '10 hours' from public.service_requests r where r.id = v.request_id and r.is_demo and v.status = 'done';
-- مواءمة تواريخ الخط الزمني التجريبي مع تواريخ الطلبات
alter table public.service_events disable trigger service_events_immutable;
update public.service_events e set created_at = r.created_at + (coalesce(r.closed_at, least(now(), r.created_at + interval '2 days')) - r.created_at) * (x.rn - 1) / greatest(x.n - 1, 1) from (select id, request_id, row_number() over (partition by request_id order by id) rn, count(*) over (partition by request_id) n from public.service_events) x, public.service_requests r where x.id = e.id and r.id = x.request_id and r.is_demo;
alter table public.service_events enable trigger service_events_immutable;
