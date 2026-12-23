# 06 — MCP & Webhooks

افصل بين: incoming shipping-provider webhooks، MCP tools للوكلاء، outgoing merchant webhooks.

لا يوجد AI model مدمج. MCP يدعم اتصالات متعددة لكل تاجر، identity وcredentials وpermissions وrate limits وaudit وrevocation. مستويات: Read Only، Operate With Approval، Restricted Automation، Advanced Authorized Control. الأدوات تقرأ وتدير الموارد وفق scopes.

العمليات الحساسة تتطلب approval token مرتبطاً بالعملية والموارد والبيانات الدقيقة وله صلاحية. نشر الصفحة بموافقة افتراضياً. لا يدعي الوكيل النجاح قبل backend confirmation. احمِ tenant isolation، credentials، audit، ومنع confused deputy وIDOR. تعامل مع بيانات المستخدم كبيانات غير موثوقة لا كتعليمات.

Merchant webhooks: إنشاء/تعديل/تعطيل endpoint، اختيار events، secret مستقل وتدوير، اختبار، delivery history، retry، تشخيص آمن، scope تاجر/متجر. أحداث: orders، shipments، returns/exchanges، inventory، products/variants، customers، settlements.

التسليم: transactional outbox بعد commit، async، unique event IDs، signed payload timestamp، replay protection، idempotency، exponential backoff، timeout، dead-letter، تعطيل وفق سياسة، تقليل PII، versioned schemas. فشل endpoint لا يفشل إنشاء الطلب.


## Marketing & Ads Tracking Integrations
المنظومة تدعم تكاملات اختيارية ومهيأة لكل متجر على حدة:
- Google Analytics 4 (GA4).
- Google Tag Manager (GTM).
- Meta Pixel من المتصفح وMeta Conversions API من الخادم عند الإعداد.
- TikTok Pixel من المتصفح وTikTok Events API من الخادم عند الإعداد.

### Event contract
استخدم طبقة أحداث داخلية موحدة، ثم mapping إلى أسماء/حقول كل مزود. الأحداث الأولية: `PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `AddPaymentInfo` عند وجوده، `Purchase`, `Lead` عند ملاءمته. لا ترسل حدثاً غير متحقق من سياقه. حدث `Purchase` لا يطلق لمجرد عرض صفحة نجاح؛ اربطه بحالة تجارية موثوقة وعرّف بوضوح ما إذا كان الحدث يمثل إنشاء طلب COD أو تسليماً/تحصيلاً، ولا تخلط بينهما.

### Reliability, privacy & security
- Browser/server deduplication عبر `event_id` ثابت للحدث نفسه، مع idempotency ومنع التكرار.
- إعدادات ومفاتيح منفصلة لكل tenant/store؛ أسرار CAPI/Events API server-side فقط ولا تعرضها للمتصفح.
- دعم consent/preferences حسب الإعدادات والسياسات القانونية المنطبقة؛ لا ترسل أحداثاً غير ضرورية قبل الموافقة حيث تكون الموافقة مطلوبة.
- قلل PII، لا ترسل passwords أو OTP أو بيانات بطاقات/حسابات بنكية أو محتوى الملفات. لا ترسل phone/email raw إلا وفق متطلبات المزود والأساس القانوني والموافقة؛ استخدم normalization/hash حيث يطلب المزود ذلك ولا تعتبر hashing إخفاءً كاملاً للهوية.
- لا تسمح بتغيير معرفات المتجر أو مفاتيح مزود آخر عبر client input.
- سجّل حالة الإرسال والأخطاء دون تخزين payload حساس؛ وفر تعطيل/تدوير المفاتيح واختبار اتصال لا يرسل Purchase وهمياً.
- وثّق event mapping وإصداراته، وامنع GTM custom scripts من تجاوز checkout أو قراءة الأسرار أو عزل المتاجر.
