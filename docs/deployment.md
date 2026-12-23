# النشر

## 1. Supabase (مشروع مستقل لكل من staging وproduction)
```bash
npx supabase link --project-ref <ref>
npx supabase db push                 # الهجرات فقط. لا تشغّل seed.sql على الإنتاج
npx supabase functions deploy
npx supabase secrets set ALLOWED_ORIGINS=https://<admin-domain> CRON_SECRET=<عشوائي> EXPO_ACCESS_TOKEN=<...>
```
- المصادقة: عطّل تسجيل البريد العام، فعّل الهاتف مع مزود SMS وCAPTCHA وحدود المعدل، وفعّل TOTP.
- مهمة كل دقيقة تستدعي `push-dispatch` بترويسة `x-cron-secret` (Supabase Cron + pg_net، والسر في Vault). مهام قاعدة البيانات الأخرى تنشئها الهجرة عبر pg_cron.
- أنشئ أول مدير: ادعُ المستخدم من لوحة Supabase، ثم نفّذ مرة واحدة `insert into user_roles(user_id, project_id, role_key) values (...,'general_manager')`.
- أدخل صف المشروع وإعداداته (انسخ مفاتيح `app_settings` من `seed.sql` بقيمكم)، وأزل `sandbox` من `payments.online_methods`.
- فعّل PITR أو النسخ اليومي، ونفّذ `tests/local/backup-restore.sh` على نسخة دورياً. ملفات Storage تحتاج نسخاً منفصلاً.

## 2. لوحة الإدارة
Vercel: الجذر `apps/admin`، والمتغيرات الثلاثة في `.env.example`. لا يوضع `service_role` في اللوحة إطلاقاً.

## 3. الموبايل
```bash
cd apps/mobile && npx eas init
npx eas build --profile preview --platform android    # APK للتجربة
npx eas build --profile production --platform all
npx eas submit --platform all
```
متغيرات `EXPO_PUBLIC_*` و`EAS_PROJECT_ID` في بيئات EAS. أضف بيانات FCM V1 وAPNs قبل اختبار الإشعارات. خطوط أرقام الخريطة تُخدم من `EXPO_PUBLIC_SITE_URL/map-fonts`.

## 4. فحص ما بعد النشر
OTP حقيقي، حجز من هاتفين معاً، تحديث لحظي، رفع من الكاميرا، إشعار على جهاز، webhook المزود في وضعه التجريبي، وMFA للموظفين. ثم Supabase Advisors.
