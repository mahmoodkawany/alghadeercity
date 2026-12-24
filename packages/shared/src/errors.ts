// رموز الأخطاء موحدة بين قاعدة البيانات والتطبيقين
const messages: Record<string, string> = {
  NOT_AUTHENTICATED: 'انتهت الجلسة. سجّل الدخول من جديد.', FORBIDDEN: 'لا تملك صلاحية لهذا الإجراء.', ACCOUNT_DISABLED: 'هذا الحساب معطّل. تواصل مع الإدارة.',
  NOT_FOUND: 'العنصر غير موجود أو لا يمكنك الوصول إليه.', REASON_REQUIRED: 'اكتب سبباً واضحاً (3 أحرف على الأقل).', INVALID_VALUE: 'قيمة غير صالحة.', STALE_VERSION: 'تغيّرت البيانات منذ فتحتها. حدّث الصفحة وراجعها ثم أعد المحاولة.',
  PROFILE_INCOMPLETE: 'أكمل بيانات حسابك ووافق على الشروط أولاً.', NAME_REQUIRED: 'اكتب الاسم الكامل.', TERMS_REQUIRED: 'يجب الموافقة على الشروط.', CANNOT_CHANGE_OWN_ROLE: 'لا يمكنك تغيير صلاحيات حسابك بنفسك.',
  PROPERTY_NOT_AVAILABLE: 'سبقك مستخدم آخر، القطعة لم تعد متاحة.', PROPERTY_LOCKED: 'لا يمكن تعديل عقار محجوز أو مباع بهذه الطريقة.', RESERVATION_LIMIT: 'بلغت الحد الأقصى للحجوزات القائمة.', RATE_LIMITED: 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
  RESERVATION_EXPIRED: 'انتهت مهلة الحجز.', INVALID_TRANSITION: 'لا يمكن تنفيذ هذا الإجراء في الحالة الحالية.', HAS_PENDING_MONEY: 'توجد دفعة معلقة أو غير مستردة. سوِّها أولاً.', CONTRACT_EXISTS: 'يوجد عقد قائم على هذا الحجز.',
  DOCUMENTS_MISSING: 'ارفع كل المستمسكات المطلوبة أولاً.', DOCUMENTS_NOT_ACCEPTED: 'اقبل كل المستمسكات المطلوبة قبل اعتماد الحجز.', DOCUMENT_ALREADY_ACCEPTED: 'هذا المستمسك مقبول مسبقاً.', FILE_NOT_UPLOADED: 'لم يكتمل رفع الملف. أعد المحاولة.', FILE_TYPE_NOT_ALLOWED: 'نوع الملف غير مدعوم. المسموح: JPG وPNG وWebP وPDF.', FILE_TOO_LARGE: 'حجم الملف أكبر من المسموح.',
  RESERVATION_NOT_APPROVED: 'اعتمد الحجز قبل إنشاء العقد.', NO_TEMPLATE: 'لا يوجد قالب عقد فعّال.', INVALID_PLAN: 'خطة الدفع غير صالحة. راجع المقدمة وعدد الأقساط وتاريخ أول قسط.', CONTRACT_NOT_ACCEPTED: 'العقد بانتظار قبول العميل.', DOWN_PAYMENT_REQUIRED: 'لم تُحصّل المقدمة كاملة بعد.', FINAL_DOCUMENT_REQUIRED: 'ارفع العقد النهائي واعتمده قبل إتمام البيع.', CONTRACT_NOT_PAYABLE: 'هذا العقد لا يقبل الدفع حالياً.',
  FOUR_EYES: 'يجب أن يعتمد العملية موظف آخر غير من سجّلها.', PROVIDER_CONFIRM_ONLY: 'الدفع الإلكتروني يؤكده مزود الدفع فقط.', INVALID_AMOUNT: 'اكتب مبلغاً صحيحاً.', AMOUNT_EXCEEDS_BALANCE: 'المبلغ أكبر من الرصيد المتاح (بما فيه الدفعات المعلقة).', METHOD_DISABLED: 'طريقة الدفع غير مفعّلة.', REFERENCE_REQUIRED: 'اكتب رقم الشيك أو مرجع التحويل.', DEPOSIT_DISABLED: 'العربون قبل العقد غير مفعّل.', IDEMPOTENCY_CONFLICT: 'أُرسل هذا الطلب سابقاً ببيانات مختلفة.', PROVIDER_NOT_CONFIGURED: 'بوابة الدفع غير مربوطة بعد.',
  NO_TARGETS: 'لا يوجد ما ينطبق عليه هذا الاختيار.', INVALID_PRICE: 'السعر الناتج غير صالح.', GEOMETRY_INVALID: 'شكل المضلع غير صالح.', GEOMETRY_NOT_POLYGON: 'الشكل ليس مضلعاً.', GEOMETRY_WRONG_CRS: 'نظام الإحداثيات غير صحيح. المطلوب WGS84 (EPSG:4326).', GEOMETRY_OVERLAP: 'المضلع يتداخل مع قطعة أخرى.',
  IMPORT_EMPTY: 'الملف فارغ.', IMPORT_TOO_LARGE: 'الملف كبير. الحد 5000 عقار في المرة.', IMPORT_HAS_ERRORS: 'يحتوي الملف على أخطاء. صححها قبل الاعتماد.', BLOCK_NOT_FOUND: 'القطاع غير معرّف', STREET_NOT_FOUND: 'الزقاق غير معرّف', NUMBER_INVALID: 'رقم القطعة غير صالح', DUPLICATE_IN_FILE: 'مكرر داخل الملف', ALREADY_EXISTS: 'موجود مسبقاً', AREA_INVALID: 'المساحة غير صالحة', PRICE_INVALID: 'سعر المتر غير صالح', TYPE_INVALID: 'نوع العقار غير معرّف', NO_GEOMETRY: 'بلا مضلع على الخريطة',
  MEDIA_TYPE: 'نوع الملف غير مدعوم. المسموح: صور JPG وPNG وفيديو MP4 وMOV.', MEDIA_TOO_LARGE: 'حجم الملف أكبر من 50 ميغابايت. صوّر مقطعاً أقصر.',
  NOT_RESIDENT: 'هذه الخدمة لمالك العقار وساكنيه المسجلين فقط.', SERVICE_DISABLED: 'هذه الخدمة غير متاحة حالياً.', ISSUE_REQUIRED: 'اختر نوع العطل.', DESCRIPTION_REQUIRED: 'اكتب وصفاً أوضح للمشكلة (5 أحرف على الأقل).', INVALID_DATE: 'التاريخ أو الوقت غير صالح.', TOO_MANY_FILES: 'بلغت الحد الأقصى للمرفقات (30).', QUOTE_EXPIRED: 'انتهت صلاحية العرض. اطلب من الإدارة عرضاً جديداً.', QUOTE_APPROVED: 'وافق الساكن على التكلفة، فلا تتغير التغطية.', QUOTE_NOT_APPROVED: 'لا يبدأ إصلاح مدفوع قبل موافقة الساكن على التكلفة.', RATING_REQUIRED: 'اختر تقييمك من 1 إلى 5.',
  COVERAGE_REQUIRED: 'حدد أولاً هل الطلب ضمن الضمان أم خارجه.', TECHNICIAN_BUSY: 'لدى الفني موعد آخر في هذا الوقت.', TECHNICIAN_NOT_IN_TEAM: 'هذا الفني ليس من الفريق المختار.', NO_WARRANTY: 'لا ضمان مسجل لهذا العقار. سجّل الاستلام والضمان أولاً.', WARRANTY_EXISTS: 'للعقار ضمان قائم. ألغِه قبل إصدار غيره.', NOT_SOLD: 'العقار بلا عقد نافذ.', RESIDENT_NOT_REGISTERED: 'لا حساب بهذا الرقم. يسجّل الساكن في التطبيق أولاً.', READING_TOO_LOW: 'القراءة أقل من القراءة السابقة.', READING_PERIOD_EXISTS: 'سُجلت قراءة لهذا الشهر أو لشهر بعده.', NO_TARIFF: 'لا تعرفة سارية لهذا الشهر. أضف التعرفة أولاً.', CAMERA_DENIED: 'الكاميرا غير مسموحة. اسمح بها من إعدادات الهاتف.',
  NOT_A_GUARD: 'هذا الحساب ليس حساب حارس.', SESSION_REVOKED: 'انتهت جلستك. سجّل الدخول من جديد.', NO_GATE: 'لم تُخصص لك بوابة. راجع الإدارة.', GATE_CLOSED: 'البوابة مغلقة إدارياً.', GATE_HOURS: 'خارج ساعات عمل البوابة.', OUTSIDE_SHIFT_HOURS: 'خارج وقت مناوبتك.', NOT_ON_SHIFT: 'ابدأ مناوبتك أولاً.',
  ALREADY_INSIDE: 'سُجل دخول هذا الزائر ولم يخرج بعد.', ALREADY_EXITED: 'سُجل خروج هذا الزائر سابقاً.', CANCELLED: 'التصريح ملغى.', REJECTED: 'رفضت الإدارة هذا التصريح.', EXPIRED: 'انتهت المهلة أو الصلاحية.', NOT_YET: 'لم يبدأ وقت التصريح بعد.', USED_UP: 'استُعمل التصريح.', WRONG_GATE: 'التصريح غير مسموح من هذه البوابة.', HOST_NOT_AUTHORIZED: 'صاحب التصريح لم يعد مخولاً.', BLOCKED: 'هذا الزائر محجوب. راجع الإدارة.', REVIEW: 'التصريح بانتظار مراجعة الإدارة.',
  APPROVAL_REQUIRED: 'لا دخول قبل موافقة الساكن.', NO_RESIDENT_ACCOUNT: 'لا حساب ساكن لهذا المنزل. اتصل بالإدارة.', ALREADY_DECIDED: 'سبق الرد على هذا الطلب.', INVITE_NOT_ALLOWED: 'حسابك غير مخول بإصدار تصاريح لهذا المنزل. راجع مالك العقار.', PASS_TOO_LONG: 'مدة التصريح أطول من المسموح.', MULTI_ENTRY_DISABLED: 'الدخول المتكرر غير متاح حالياً.', FEATURE_DISABLED: 'هذه الخدمة غير متاحة حالياً.',
  GUARD_ACCOUNT: 'حساب الحارس مخصص لتطبيق البوابة فقط.', INVALID_PHONE: 'رقم الهاتف غير صحيح. اكتبه بصيغة 07XXXXXXXXX.', WEAK_PASSWORD: 'كلمة المرور 8 خانات على الأقل، فيها حروف وأرقام.', PHONE_EXISTS: 'هذا الرقم مسجل لحساب آخر.', EMPLOYEE_NO_EXISTS: 'الرقم الوظيفي مستعمل.', invalid_phone_credentials: 'رقم الهاتف أو كلمة المرور غير صحيحة.',
  IMMUTABLE_RECORD: 'هذا السجل لا يُعدّل ولا يُحذف.', invalid_credentials: 'البريد أو كلمة المرور غير صحيحة.', otp_expired: 'الرمز غير صحيح أو انتهت صلاحيته.', over_sms_send_rate_limit: 'انتظر قبل طلب رمز جديد.',
};
export const OFFLINE = 'لا يوجد اتصال بالخادم. تحقق من الشبكة وأعد المحاولة.';
export function errorCode(e: unknown): string {
  if (typeof e === 'string') return e;
  const x = e as { message?: string; code?: string; error?: string } | null;
  if (x?.message && messages[x.message]) return x.message;
  if (x?.code && messages[x.code]) return x.code;
  if (x?.error && messages[x.error]) return x.error;
  if (x?.code === '42501') return 'FORBIDDEN';
  if (x?.code === '23505') return 'ALREADY_EXISTS';
  return x?.message ?? 'UNKNOWN';
}
export function errorMessage(e: unknown): string {
  const code = errorCode(e);
  if (messages[code]) return messages[code];
  if (/fetch|network|Failed to/i.test(code)) return OFFLINE;
  return 'تعذر إكمال العملية. أعد المحاولة، وإن تكررت تواصل مع الدعم.';
}
