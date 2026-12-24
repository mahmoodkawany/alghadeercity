-- بوابات تجريبية فقط. لا تُنشأ هنا أي حسابات حراس: ينشئها المسؤول من «إدارة الحراس».
do $$
declare pj uuid := '00000000-0000-4000-8000-000000000001'; box extensions.box2d;
begin
  if current_setting('app.environment', true) = 'production' or not exists (select 1 from public.projects where id = pj and is_demo) then raise exception 'seed_security.sql للبيئة التجريبية فقط'; end if;
  select extensions.st_extent(g.geom) into box from public.property_geometries g join public.properties p on p.id = g.property_id where p.project_id = pj;
  insert into public.compound_gates(project_id, name, number, kind, lng, lat, opens_at, closes_at) values
    (pj, 'البوابة الرئيسية', 1, 'main', (extensions.st_xmin(box) + extensions.st_xmax(box)) / 2, extensions.st_ymin(box), null, null),
    (pj, 'البوابة الشرقية', 2, 'secondary', extensions.st_xmax(box), (extensions.st_ymin(box) + extensions.st_ymax(box)) / 2, '06:00', '23:00'),
    (pj, 'بوابة الخدمات', 3, 'service', extensions.st_xmin(box), (extensions.st_ymin(box) + extensions.st_ymax(box)) / 2, '07:00', '17:00')
  on conflict (project_id, number) do nothing;
end $$;
