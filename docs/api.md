# واجهة البرمجة

القراءة: `GET /rest/v1/{view}` مع ترقيم `limit/offset` وRLS. الكتابة: `POST /rest/v1/rpc/{fn}`. الأخطاء `{code, message, details}`، و`message` رمز ثابت تُترجمه `packages/shared/src/errors.ts`.

| الغرض | RPC | الصلاحية |
|---|---|---|
| حجز | `create_reservation(p_property, p_idempotency_key)` | عميل |
| حجز يدوي | `create_manual_reservation(...)` | `reservations.create` |
| تمديد / إلغاء | `extend_reservation` / `cancel_reservation` | `reservations.extend` / `.cancel` أو صاحبه |
| مستمسك / إرسال | `register_verification_document` / `submit_reservation` | صاحب الحجز |
| مراجعة | `review_document` / `review_reservation` | `verification.review` / `reservations.approve` |
| عقد | `create_contract`، `revise_contract`، `submit_contract` | `contracts.create` |
| اعتماد وبيع | `approve_contract`، `finalize_sale` | `contracts.approve` |
| قبول | `accept_contract(p_version, p_sha256)` | المشتري |
| دفعة يدوية | `record_manual_payment` ثم `decide_payment` | `payments.create` ثم `payments.approve` |
| إثبات تحويل | `submit_transfer_proof` | المشتري |
| استرداد | `request_refund` ثم `decide_refund` | `payments.refund` ثم `payments.approve` |
| أسعار | `preview_price_change`، `apply_price_change` | `prices.update` |
| استيراد | `import_properties(p_project, p_features, p_commit)` | `properties.import` |
| مؤشرات / طلب | `get_dashboard` / `get_demand` | `dashboard.read` / `analytics.read` |
| حملة | `preview_campaign`، `create_campaign` | `notifications.send` |
| تحقق وصل | `verify_receipt(p_token)` | عام |

## Edge Functions
| الدالة | المصادقة | الوصف |
|---|---|---|
| `file-access` | مستخدم | `{kind, id, action}` ← رابط 60 ثانية |
| `payment-session` | مستخدم | `{contract_id, amount, method, idempotency_key}` ← `redirect_url` |
| `payment-webhook?provider=` | توقيع المزود | `confirmed`، `duplicate`، `amount_mismatch`… |
| `push-dispatch` | `x-cron-secret` | يفرغ طابور الإشعارات |
| `staff-invite` | `staff.manage` | دعوة ومنح دور |
| `sandbox-checkout` | رابط موقّع | يعمل مع `PAYMENTS_SANDBOX_ENABLED=true` فقط |
