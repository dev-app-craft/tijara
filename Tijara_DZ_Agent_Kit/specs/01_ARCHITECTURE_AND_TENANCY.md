# 01 — Architecture & Multi-Tenancy

الاتجاه المعتمد Modular Monolith: **Django 5.2 LTS** (أحدث تحديث تصحيحي متاح وقت التنفيذ) + Django REST Framework، **React + TypeScript + Vite + Tailwind CSS**، PostgreSQL، Redis + Celery، REST/OpenAPI، Docker، والنشر على Render كبداية. لا تستخدم Next.js + Prisma كبديل افتراضي. لا تغيّر stack قائماً قبل التدقيق؛ إذا كان المستودع الحالي يستخدم تقنية أخرى، قيّم الموجود وقدّم خطة انتقال مبررة واختبارات توافق قبل أي استبدال. راقب دورة دعم Django 5.2 LTS واعتمادات المشروع قبل تثبيت lockfiles.

Domains: identity, tenants/stores, catalog, storefront/funnels, cart/checkout, orders, inventory, shipping, returns, CRM, finance, promotions/reviews, integrations, subscriptions, analytics/security/audit. تجنب circular imports وحدد ملكية البيانات.

كل سجل تابع لتاجر يجب أن يحمل tenant scope موثوقاً. تحقق من عضوية المستخدم؛ لا تثق بـ tenant_id من العميل. فرض العزل في querysets/services/jobs/exports/MCP/webhooks. PostgreSQL RLS دفاع إضافي وليس بديلاً عن صلاحيات التطبيق. اختبر cross-tenant access في كل وحدة.

RBAC دقيق وserver-side وobject-level. موظف تأكيد الطلب لا يرث صلاحيات مالية. migrations قابلة للمراجعة، snapshots تاريخية، transactions/constraints/locking عند الحاجة، تخزين UTC.

أهداف اختبار وليست ضمانات: 10k تاجر، 5k متجر نشط، 10k زائر متزامن، 50k طلب يومياً. لا تعلن تحققها دون load tests ممثلة.
