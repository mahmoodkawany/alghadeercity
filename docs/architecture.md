# المعمارية

```mermaid
flowchart LR
  M[Expo: Android / iOS] -->|JWT المستخدم| R[PostgREST: Views + RPC]
  A[Next.js: لوحة الإدارة] -->|JWT المستخدم| R
  R --> DB[(PostgreSQL + PostGIS + RLS)]
  M & A --> F[Edge Functions]
  F -->|service_role| DB
  F --> S[(Storage خاص)]
  P[مزود الدفع] -->|webhook موقّع| F
  C[pg_cron] --> DB
  F --> E[Expo Push]
  DB -.Realtime + RLS.-> M & A
```

## المبادئ
1. **لا كتابة مباشرة**: `authenticated` يملك SELECT فقط. كل تغيير عبر RPC يتحقق من الصلاحية والحالة ضمن معاملة واحدة.
2. **مصدر مالي واحد**: `payment_allocations` دفتر إضافة فقط. المدفوع والمتبقي والمتأخر مشتقة منه، والاسترداد قيد سالب.
3. **ضد الحجز المزدوج** ثلاث طبقات: `SELECT … FOR UPDATE` على العقار، فهرس فريد جزئي `one_active_reservation_per_property`، ومفتاح idempotency.
4. **ترتيب أقفال ثابت**: العقار ← العقد ← الحجز ← الدفعة.
5. **الملفات الخاصة**: لا سياسة قراءة على Storage لأحد. `file-access` تستدعي `authorize_file_access` (تتحقق وتسجل حتى المرفوض) ثم توقع رابطاً لـ60 ثانية.
6. **الدفع الإلكتروني** لا يؤكده إلا webhook موقّع. عودة العميل من البوابة لا تغير شيئاً.
7. **Realtime إشارة لا بيانات**: الحدث يعيد الجلب عبر RLS، مع تحديث دوري احتياطي.

## حالات الحجز
```mermaid
stateDiagram-v2
  [*] --> temporary
  temporary --> under_review: إرسال المستمسكات
  under_review --> needs_changes
  needs_changes --> under_review
  under_review --> approved
  under_review --> rejected
  approved --> contracted: finalize_sale
  temporary --> expired
  needs_changes --> expired
  approved --> expired
  temporary --> cancelled
  under_review --> cancelled
  approved --> cancelled
  contracted --> cancelled: إلغاء العقد بعد الاسترداد
```

## ERD (الجداول الأساسية)
```mermaid
erDiagram
  projects ||--o{ districts : ""
  districts ||--o{ blocks : ""
  blocks ||--o{ streets : ""
  blocks ||--o{ properties : ""
  streets ||--o{ properties : ""
  properties ||--o| property_geometries : ""
  properties ||--o{ price_history : ""
  properties ||--o{ reservations : ""
  profiles ||--o{ reservations : ""
  profiles ||--o{ user_roles : ""
  roles ||--o{ role_permissions : ""
  roles ||--o{ user_roles : ""
  reservations ||--|| verification_requests : ""
  verification_requests ||--o{ verification_documents : ""
  reservations ||--o| contracts : ""
  contracts ||--o{ contract_versions : ""
  contract_versions ||--o| contract_acceptances : ""
  contracts ||--|| payment_plans : ""
  contracts ||--o{ installments : ""
  reservations ||--o{ payments : ""
  contracts ||--o{ payments : ""
  payments ||--o{ payment_allocations : ""
  installments ||--o{ payment_allocations : ""
  payments ||--o{ refunds : ""
  payments ||--o| receipts : ""
  contracts ||--o{ documents : ""
  documents ||--o{ document_versions : ""
  notification_campaigns ||--o{ notifications : ""
  notifications ||--|| notification_jobs : ""
  support_tickets ||--o{ ticket_messages : ""
```

## خريطة الشاشات
- **الموبايل**: الترحيب، الدخول وOTP، البيانات، الرئيسية، الخريطة (خريطة وقائمة ومرشحات)، تفاصيل القطعة وتأكيد الحجز، حالة الحجز والمستمسكات، العقد، المركز المالي، الدفع، الوصل، ملفي، الإشعارات، الإنجاز، المساعدة والتذاكر، حسابي.
- **اللوحة**: نظرة عامة، العقارات والخريطة، الحجوزات، العملاء، العقود، المالية (6 تبويبات)، الأرشيف، خريطة الطلب، الأخبار، الحملات، الدعم، الموظفون، التدقيق، الإعدادات، أمان الحساب.

## إضافة بوابة دفع
نفّذ `PaymentProvider` في `supabase/functions/_shared/providers.ts` (ثلاث دوال)، سجله في `providers`، وفعّل الطريقة من الإعدادات. لا يتغير شيء في قاعدة البيانات أو التطبيقين.
