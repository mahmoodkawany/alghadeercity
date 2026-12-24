# مدينة الغدير الرقمية — Al Ghadeer Digital City

نظام إدارة وتشغيل عقاري: تطبيق Android/iOS (Expo) ولوحة إدارة ويب (Next.js) على قاعدة بيانات واحدة (Supabase PostgreSQL + PostGIS).

| المسار | المحتوى |
|---|---|
| `apps/mobile` | تطبيق العملاء: Expo Router، RTL، MapLibre الأصلي |
| `apps/admin` | لوحة الإدارة: Next.js App Router، Tailwind، TanStack |
| `packages/shared` | الأنواع ورموز الأخطاء والتنسيق وطبقات الخريطة المشتركة |
| `supabase/migrations` | المخطط والقواعد والصلاحيات وRLS |
| `supabase/functions` | الملفات الخاصة، جلسات الدفع، webhook، إرسال الإشعارات، دعوة الموظفين |
| `tests` | قبول وأمان على PostgreSQL حقيقي، ورحلة كاملة عبر الواجهتين |
| `docs` | المتطلبات، المعمارية، API، دليل الإدارة، النشر، الحالة |

## التشغيل المحلي مع Supabase CLI (يحتاج Docker)

```bash
npm install
npx supabase start            # يطبق الهجرات وseed.sql ويطبع المفاتيح
cp apps/admin/.env.example apps/admin/.env.local      # ضع anon key
cp apps/mobile/.env.example apps/mobile/.env.local
cp supabase/functions/.env.example supabase/functions/.env
npx supabase functions serve --env-file supabase/functions/.env
npm run dev:admin             # http://localhost:3000
npm run android -w @alghadeer/mobile   # development build، ولا يكفي Expo Go بسبب MapLibre
```

## التشغيل بلا Docker

يحتاج PostgreSQL 16+ مع PostGIS (المستخدم `postgres` وكلمة المرور `postgres`، أو عبر `PGHOST/PGPASSWORD`).

```bash
npm run db:reset              # قاعدة alghadeer + البيانات التجريبية
npm run dev:gateway           # بوابة تحاكي واجهات Supabase على 54321 وتطبع ANON
npm run dev:admin
npm run web -w @alghadeer/mobile
```

البوابة للتطوير فقط: رمز OTP فيها ثابت `123456`، ولا تدعم Realtime، فتعمل الواجهتان بالتحديث الدوري.

## حسابات تجريبية (بيئة التطوير فقط)

كلمة المرور `Demo-12345!` والنطاق `@demo.alghadeer.test`: ‏`gm` المدير العام، `ops` العمليات، `accountant` المحاسب، `support` الدعم، `sales` المبيعات، `auditor` المدقق. عميل بأقساط قائمة: الهاتف `0770 000 0001` والرمز `123456`.

## الفحوص

```bash
npm run lint && npm run typecheck && npm run test:unit && npm run test:db
npm run build:admin && npm run export:web -w @alghadeer/mobile -- --output-dir dist-web
npm run test:e2e              # يحتاج البوابة وnext start
tests/local/backup-restore.sh # نسخ احتياطي واستعادة ومقارنة
```

- الأمن والزوار: انظر `docs/admin-guide.md`. تطبيق الحراس في `apps/security`.
