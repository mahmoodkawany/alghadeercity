-- بيانات تجريبية موسومة (is_demo). لا تُشغّل على الإنتاج. لا أسعار ولا إحداثيات رسمية هنا.
do $$ begin if current_setting('app.environment', true) = 'production' then raise exception 'seed.sql ممنوع في الإنتاج'; end if; end $$;
insert into public.projects(id, slug, name, is_published, is_demo, is_georeferenced) values ('00000000-0000-4000-8000-000000000001','alghadeer','مدينة الغدير', true, true, false);
insert into public.app_settings(project_id, key, value, is_public, label_ar) select '00000000-0000-4000-8000-000000000001', k, v::jsonb, p, l from (values
 ('reservation.hold_minutes','30',true,'مدة الحجز المؤقت (دقيقة)'),('reservation.max_active_per_customer','2',true,'أقصى حجوزات قائمة للعميل'),('reservation.max_per_hour','5',false,'أقصى محاولات حجز في الساعة'),('reservation.max_manual_hours','72',false,'أقصى مدة للحجز اليدوي أو التمديد (ساعة)'),
 ('reservation.review_hours','48',true,'مهلة مراجعة الإدارة (ساعة)'),('reservation.fix_hours','24',true,'مهلة استكمال النواقص (ساعة)'),('reservation.contract_hours','168',true,'مهلة التعاقد بعد الموافقة (ساعة)'),('reservation.deposit_amount','0',true,'العربون قبل العقد (0 = معطل)'),
 ('verification.required_documents','["national_id_front","national_id_back","residence_card"]',true,'المستمسكات المطلوبة'),('contract.require_final_document','true',false,'اشتراط رفع العقد النهائي قبل البيع'),('finance.four_eyes','true',false,'اشتراط موظفَين مختلفين للتسجيل والاعتماد'),
 ('payments.online_methods','["sandbox"]',true,'قنوات الدفع الإلكتروني المفعلة'),('reminders.days_before','3',false,'التذكير قبل الاستحقاق (يوم)'),('reminders.overdue_every_days','7',false,'تكرار تنبيه المتأخر (يوم)'),('security.require_staff_mfa','false',false,'إلزام الموظفين بالتحقق الثنائي'),
 ('contact.phone','""',true,'هاتف الإدارة'),('contact.whatsapp','""',true,'رقم واتساب'),('contact.hours','""',true,'أوقات الدوام'),('legal.terms_version','"demo-1"',true,'إصدار الشروط')) x(k,v,p,l);
insert into public.feature_flags values ('00000000-0000-4000-8000-000000000001','resident_services',false,'خدمات السكان والصيانة'),('00000000-0000-4000-8000-000000000001','management_fees',false,'رسوم الإدارة'),('00000000-0000-4000-8000-000000000001','local_ads',false,'الإعلانات المحلية');

create function pg_temp.mkuser(p_id uuid, p_name text, p_email text, p_phone text) returns void language plpgsql as $$
begin
  insert into auth.users(instance_id, id, aud, role, email, phone, encrypted_password, email_confirmed_at, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated','authenticated', p_email, p_phone, case when p_email is not null then extensions.crypt('Demo-12345!', extensions.gen_salt('bf')) end, case when p_email is not null then now() end, case when p_phone is not null then now() end, '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now(), '','','','');
  if p_email is not null then insert into auth.identities(provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at) values (p_id::text, p_id, jsonb_build_object('sub', p_id, 'email', p_email), 'email', now(), now(), now()); end if;
  if p_phone is not null then insert into auth.identities(provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at) values (p_phone, p_id, jsonb_build_object('sub', p_id, 'phone', p_phone), 'phone', now(), now(), now()); end if;
end $$;
create function pg_temp.act(p uuid) returns void language sql as $$ select set_config('request.jwt.claims', case when p is null then '' else jsonb_build_object('sub', p, 'role','authenticated','aal','aal1')::text end, true) $$;

do $$
declare P uuid := '00000000-0000-4000-8000-000000000001'; d uuid; ph uuid; blk uuid[]; st uuid; cell int; bi int; c int; r int; w numeric[] := array[7.5,10,12.5,10,10,10]; x0 numeric; y0 numeric; x numeric; y numeric; m numeric := 0.000009;
  n int; pid uuid; g extensions.geometry; base bigint; nm text[] := array['A','B','C']; stn text;
  staff text[][] := array[['1','مدير عام تجريبي','gm','general_manager'],['2','مدير عمليات تجريبي','ops','operations_manager'],['3','محاسب تجريبي','accountant','accountant'],['4','دعم تجريبي','support','support'],['5','مبيعات تجريبي','sales','sales'],['6','مدقق تجريبي','auditor','auditor']];
  cust text[] := array['محمد أحمد','سارة خالد','علي حامد','أحمد حسن','عمر صالح','فهد سعيد','زينب كريم','يوسف ناصر','هدى جاسم','كاروان عزيز','نور عباس','مصطفى رعد'];
  s text[]; i int; u uuid; gm uuid := '00000000-0000-4000-9000-000000000001'; acc uuid := '00000000-0000-4000-9000-000000000003'; sup uuid := '00000000-0000-4000-9000-000000000004'; res uuid; con uuid; pay uuid; doc text; k int; months int; path text; ver record; docid uuid; target bigint; inst bigint;
  plots text[] := array['101','215','308','201','107','131','226','142','342','315','119','260']; paidn int[] := array[7,4,2,9,1,6,3,8,5,2,4,6];
begin
  insert into public.districts(project_id, name) values (P,'الحي الأول') returning id into d;
  insert into public.project_phases(project_id, name, sort) values (P,'المرحلة الأولى',1) returning id into ph;
  for bi in 1..3 loop insert into public.blocks(project_id, district_id, phase_id, name) values (P, d, ph, nm[bi]) returning id into u; blk := blk || u; end loop;
  for cell in 0..17 loop
    bi := cell / 6 + 1; x0 := ((bi-1)*2 + (cell % 6) % 2) * 78 - 230; y0 := 80 - ((cell % 6) / 2) * 58;
    if cell < 17 then
      stn := 'زقاق ' || ((cell + 4) % 17 + 1);
      insert into public.streets(project_id, block_id, name, width_m, geom) values (P, blk[bi], stn, 12, extensions.st_setsrid(extensions.st_makeline(extensions.st_makepoint((x0-6)*m,(y0-6-40)*m), extensions.st_makepoint((x0+66)*m,(y0-6-40)*m)),4326)) returning id into st;
      base := case bi when 1 then 500000 when 2 then 450000 else 400000 end;
      for r in 0..1 loop x := x0; for c in 1..6 loop
        n := bi*100 + (cell % 6)*12 + r*6 + c; y := y0 - r*20;
        insert into public.properties(project_id, block_id, street_id, type_key, number, area_sqm, price_per_sqm, direction, street_width_m, is_corner, nearby, is_published, is_demo, status)
        values (P, blk[bi], st, case when n % 23 = 0 then 'commercial' when n % 9 = 0 then 'house' else 'land' end, n::text, w[c]*20, case when c in (1,6) and n not in (101) then base*11/10 else base end, case r when 0 then 'شمالي' else 'جنوبي' end, 12, c in (1,6),
          case when n = 104 or n % 7 = 0 then array['مدرسة'] when n % 5 = 0 then array['حديقة'] else '{}' end, true, true, case when n in (265,266) then 'blocked' else 'available' end::public.property_status) returning id into pid;
        insert into public.property_geometries values (pid, extensions.st_setsrid(extensions.st_makepolygon(extensions.st_makeline(array[extensions.st_makepoint(x*m,y*m),extensions.st_makepoint((x+w[c])*m,y*m),extensions.st_makepoint((x+w[c])*m,(y-20)*m),extensions.st_makepoint(x*m,(y-20)*m),extensions.st_makepoint(x*m,y*m)])),4326));
        x := x + w[c];
      end loop; end loop;
    else
      insert into public.facilities(project_id, kind, name, geom) values (P,'park','حديقة (تجريبي)', extensions.st_makeenvelope(x0*m,(y0-40)*m,(x0+28)*m,y0*m,4326)),(P,'school','مدرسة (تجريبي)', extensions.st_makeenvelope((x0+31)*m,(y0-40)*m,(x0+47)*m,y0*m,4326)),(P,'mosque','مسجد (تجريبي)', extensions.st_makeenvelope((x0+50)*m,(y0-40)*m,(x0+60)*m,y0*m,4326));
    end if;
  end loop;
  update public.blocks b set geom = (select extensions.st_buffer(extensions.st_envelope(extensions.st_collect(g2.geom)), 2*m, 'join=mitre') from public.properties q join public.property_geometries g2 on g2.property_id = q.id where q.block_id = b.id);
  update public.projects set boundary = (select extensions.st_multi(extensions.st_buffer(extensions.st_envelope(extensions.st_collect(geom)), 8*m, 'join=mitre')) from public.blocks where project_id = P) where id = P;

  foreach s slice 1 in array staff loop
    u := ('00000000-0000-4000-9000-00000000000' || s[1])::uuid;
    perform pg_temp.mkuser(u, s[2], s[3] || '@demo.alghadeer.test', null);
    insert into public.user_roles(user_id, project_id, role_key) values (u, P, s[4]);
  end loop;
  insert into public.contract_templates(project_id, name, version, body) values (P,'عقد بيع أولي (نموذج تجريبي)',1, E'عقد بيع عقاري أولي — نموذج تجريبي يتطلب مراجعة قانونية قبل الاستعمال\n\nرقم العقد: {{contract_code}}\nالطرف الأول (البائع): إدارة {{project}}\nالطرف الثاني (المشتري): {{buyer}}\n\nأولاً: موضوع العقد\nالقطعة رقم {{property}}، القطاع {{block}}، {{street}}، بمساحة {{area}} متر مربع.\n\nثانياً: الثمن\nالثمن الإجمالي {{total}}، يُسدد وفق الجدول الآتي:\n{{schedule}}\n\nثالثاً: أحكام عامة\n1. هذا القبول الرقمي توثيق للموافقة على الشروط، ولا يُعد تسجيلاً للملكية ولا يغني عن الإجراءات الرسمية.\n2. لا ينتقل العقار إلى حالة البيع إلا بعد اعتماد الإدارة وتحصيل المبالغ المشترطة.');
  insert into public.faq_items(project_id, question, answer, sort) values (P,'كم يستمر الحجز المؤقت؟','تظهر المدة على شاشة التأكيد قبل الحجز وتحددها الإدارة. عند انتهائها دون إكمال المستمسكات تعود القطعة متاحة.',1),(P,'متى تصبح القطعة مباعة؟','بعد قبول العقد واعتماد الإدارة وتحصيل المبالغ المشترطة. الحجز وحده ليس بيعاً.',2),(P,'متى يصدر الوصل؟','بعد تأكيد استلام المبلغ فعلياً، ويحمل رمز QR للتحقق من صحته.',3);
  insert into public.project_updates(project_id, phase_id, title, body, status, publish_at, is_demo) values (P,ph,'بدء أعمال تبليط الزقاق 5 (خبر تجريبي)','مثال على خبر إنجاز. تستبدله الإدارة بأخبارها الرسمية.','published',now()-interval '2 days',true),(P,ph,'أعمال شبكات الخدمات (خبر تجريبي)','مثال توضيحي على تحديث مرحلي للمشروع.','published',now()-interval '9 days',true);
  insert into public.progress_reports(project_id, phase_id, title, percent, measured_on, is_official, is_demo) values (P,ph,'تهيئة الموقع',100,current_date-30,true,true),(P,ph,'شبكات الخدمات',75,current_date-9,true,true),(P,ph,'أعمال الطرق',20,current_date-9,true,true);

  for i in 1..12 loop
    u := ('00000000-0000-4000-a000-' || lpad(i::text,12,'0'))::uuid;
    perform pg_temp.mkuser(u, cust[i], case when i = 1 then 'customer@demo.alghadeer.test' when i = 2 then 'customer2@demo.alghadeer.test' end, '96477000000' || lpad(i::text,2,'0'));
    perform pg_temp.act(u); perform public.complete_profile(cust[i], null, 'demo-1', P);
    if i in (2,5) then update public.customers set assigned_to = '00000000-0000-4000-9000-000000000005' where user_id = u; end if;
    res := (public.create_reservation((select id from public.properties where number = plots[i]), gen_random_uuid())->>'id')::uuid;
    foreach doc in array array['national_id_front','national_id_back','residence_card'] loop
      path := u || '/' || res || '/' || doc || '.jpg';
      insert into storage.objects(bucket_id, name, metadata) values ('verification', path, '{"mimetype":"image/jpeg","size":"1000"}');
      perform public.register_verification_document(res, doc, path);
    end loop;
    perform public.submit_reservation(res, null);
    perform pg_temp.act(sup);
    perform public.review_document(vd.id, true) from public.verification_documents vd join public.verification_requests q on q.id = vd.request_id where q.reservation_id = res;
    perform public.review_reservation(res, 'approve');
    perform pg_temp.act('00000000-0000-4000-9000-000000000002'); -- مدير العمليات ينشئ، والمدير العام يعتمد
    con := public.create_contract(res, 'installments', (select price_snapshot/5/1000000*1000000 from public.reservations where id = res), 30, 1, current_date);
    perform public.submit_contract(con); perform pg_temp.act(gm); perform public.approve_contract(con);
    perform pg_temp.act(u); select id, sha256 into ver from public.contract_versions where contract_id = con; perform public.accept_contract(ver.id, ver.sha256);
    -- تاريخ سابق كي تظهر أقساط ماضية ومقبلة
    months := 8; update public.installments set due_date = (due_date - make_interval(months => months))::date + 9 where contract_id = con;
    k := 0;
    for target in select amount from public.installments where contract_id = con order by seq limit paidn[i] + 1 loop
      perform pg_temp.act(acc); pay := public.record_manual_payment(con, null, target, case when k % 3 = 0 then 'cash' when k % 3 = 1 then 'bank_transfer' else 'check' end::public.payment_method, case when k % 3 > 0 then 'DEMO-' || i || '-' || k end, 'بيانات تجريبية', gen_random_uuid());
      perform pg_temp.act(gm); perform public.decide_payment(pay, true);
      update public.payments set confirmed_at = now() - make_interval(months => greatest(8 - k, 0)) + interval '9 days' * (case when k = 8 then 0 else 1 end), created_at = now() - make_interval(months => greatest(8 - k, 0)) where id = pay;
      k := k + 1;
    end loop;
    insert into storage.objects(bucket_id, name, metadata) values ('documents', P || '/' || con || '/final.pdf', '{"mimetype":"application/pdf","size":"1000"}');
    docid := public.save_document(P, null, 'contract_final', 'العقد النهائي — قطعة ' || plots[i], P || '/' || con || '/final.pdf', con); perform public.decide_document(docid, 'approved');
    perform public.finalize_sale(con);
  end loop;
  -- حالات حجز متنوعة
  for i in 1..4 loop
    u := ('00000000-0000-4000-a000-' || lpad((i+5)::text,12,'0'))::uuid; perform pg_temp.act(u);
    res := (public.create_reservation((select id from public.properties where number = (array['103','112','232','320'])[i]), gen_random_uuid())->>'id')::uuid;
    if i <= 3 then
      foreach doc in array array['national_id_front','national_id_back','residence_card'] loop path := u || '/' || res || '/' || doc || '.jpg'; insert into storage.objects(bucket_id, name, metadata) values ('verification', path, '{"mimetype":"image/jpeg","size":"1000"}'); perform public.register_verification_document(res, doc, path); end loop;
      perform public.submit_reservation(res, null);
      if i = 3 then perform pg_temp.act(sup); perform public.review_reservation(res,'needs_changes','صورة بطاقة السكن غير واضحة'); end if;
    end if;
  end loop;
  perform pg_temp.act('00000000-0000-4000-a000-000000000003'); perform public.create_ticket(P,'finance','استفسار عن موعد القسط','هل يمكن تعديل يوم الاستحقاق الشهري؟');
  perform pg_temp.act(null);
  insert into public.analytics_events(project_id, kind, property_id, visitor_hash, day) select P, 'property_view', q.id, md5(q.number || z), current_date - (z % 28) from public.properties q, generate_series(1, 14) z where (hashtext(q.number || z) % 100 + 100) % 100 < case when q.number::int < 125 then 85 when q.number::int < 200 then 55 when q.number::int < 300 then 35 else 20 end;
  -- قيود البذر تبقى موسومة
  update public.notification_jobs set status = 'no_device';
end $$;
