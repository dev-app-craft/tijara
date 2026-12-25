# Tijara DZ — حالة التسليم / ذاكرة المشروع

آخر تحديث: 2026-12-25 (UTC). هذا الملف مكتوب من واقع الكود والاختبارات الفعلية في المستودع، وليس من الخطة.

## 1. نظرة سريعة

- **الستاك:** Django 5.2.20 + DRF 3.18.3 + PostgreSQL 15 + Redis 7 + Celery 5.7 (باكند)، React 18 + TypeScript 5.6 + Vite 6 + Tailwind 4 + lucide-react (فرونت)، Gunicorn + Nginx + Docker Compose.
- **الباكند (`backend/`):**
  - `config/` — `settings.py`، `settings_test.py`، `urls.py`.
  - `common/` — `access.py` (RBAC وصلاحيات المتجر)، `outbound.py` (حماية SSRF للطلبات الخارجية)، ملفات مشتركة أخرى.
  - `apps/` — `accounts`، `geo`، `catalog`، `orders`، `shipping`، `returns`، `crm`، `finance`، `webhooks`، `mcp`، `marketing`، `owner`، `storefront`، `funnels`.
  - كل تطبيق يحتوي `migrations/`، و`tests.py` (باستثناء `geo` و`shipping` و`funnels` لديها اختبارات في مواضع أخرى/ملفات محددة).
- **الفرونت (`frontend/`):** لوحة التاجر، `Funnel Studio`، المتجر العام `/s/:slug`، الصفحات `/s/:slug/p/:pageSlug`، تسجيل الدخول، لوحة المالك. المصادر في `frontend/src/`.
- **التشغيل المحلي:**
  - الباكند: `cd backend && ../.venv/bin/python manage.py runserver 127.0.0.1:8000` (مع متغيرات `DATABASE_URL`/`PG*` و`REDIS_URL`).
  - الفرونت: `cd frontend && pnpm dev` (منفذ 3000، proxy لـ `/api` نحو 8000).
- **الاختبارات:**
  - `cd backend && ../.venv/bin/python manage.py test --noinput`
  - `cd frontend && pnpm exec tsc -b && pnpm build`
  - `manage.py check` و`manage.py makemigrations --check --dry-run`.
- **Docker/CI:** `backend/Dockerfile`، `frontend/Dockerfile`، `frontend/nginx.conf`، `docker-compose.yml`، `.github/workflows/ci.yml` (jobs: backend tests/check/migrations، frontend typecheck/build، docker compose config + build images). تنفيذ Docker غير ممكن في بيئة التطوير هنا (لا daemon).

## 2. ما تم إنجازه وتنفيذه فعلاً

### المراحل 00–09 (مؤرشفة في `PROGRESS.md` و`docs/audits/`)
- **00:** تدقيق أساسي (`docs/audits/BASELINE_AUDIT.md`، `REQUIREMENTS_GAP_MATRIX.md`).
- **01:** الأساس وتعدد المستأجرين: `apps/accounts` (مستخدمون، تجار، متاجر، عضويات، RBAC، سجل تدقيق).
- **03:** الكتالوج والدفع:`apps/catalog` (أنواع المنتجات، المتغيرات، الخصومات، الكوبونات، المنتجات الرقمية مع ملفات خاصة وروابط تحميل موقعة بعد موافقة الدفع، رفض السلة المختلطة).
- **04:** الطلبات والمخزون والشحن: `apps/orders` (دورة حياة الطلب، حجز المخزون الذري، الشحنات، Mock adapter، ZR Express official adapter، Yalidine/Ecotrack adapters مؤجلة، webhooks للشحن).
- **05:** المرتجعات وCRM والمالية: `apps/returns`، `apps/crm`، `apps/finance` (فحص المرتجع قبل الإرجاع للمخزون، استبدال، استرداد، مراجعات وكوبونات، تسوية COD، KPIs، PDF مالي).
- **06:** MCP وWebhooks والتتبع التسويقي: `apps/webhooks` (outbox، توقيع، retries، DLQ)، `apps/mcp` (JSON-RPC، موافقات، rate limits، تدقيق)، `apps/marketing`.
- **07:** لوحة المالك والاشتراكات وفواتير CCP: `apps/owner` (MFA/TOTP، RBAC للمالك، أحداث وحوادث أمنية، خطط وحدود، مراجعة دفعات CCP، أكواد تفعيل، بوابة انتهاء الاشتراك).
- **02:** واجهة المتجر وFunnel Studio: `apps/storefront`، `apps/funnels`، `frontend/src/pages/Studio.tsx`، `Storefront.tsx`، `PageView.tsx`، `BlockRenderer.tsx` (قوالب، مسودات/إصدارات/نشر/rollback، تعقيم HTML/CSS، نطاقات مخصصة).
- **08:** نظام التصميم والحركة: `frontend/src/index.css` (tokens، فاتح/داكن، RTL/LTR، reduced-motion).
- **09:** بوابة الإصدار: `docs/release/RELEASE_GATE.md` (runbook، rollback، نسخ احتياطي/استعادة)، `docs/audits/PHASE_09_RELEASE_GATE.md`.

### الدفعات والتحسينات اللاحقة (غير مؤرشفة كلها في PROGRESS)
- **دفعة 1 (مبيعات/تشغيل):** بكسلات Meta/TikTok/GA4 (`frontend/src/lib/tracking.ts` سابقاً)، Google Sheets (`backend/apps/orders/sheets.py` + migration `orders/0005_order_sheets_sync.py`)، مفاتيح الشحن المشفرة (`backend/apps/shipping/crypto.py` + `management/commands/encrypt_shipping_credentials.py`، migration соответствующая)، تكاليف المنتجات، الخطط الشهرية الأربع (`backend/apps/owner/management/commands/seed_plans.py`).
- **دفعة 2:** PDF مالي حقيقي في `backend/apps/finance/` (`report.pdf`)، تحديثات الطلبات والمنتجات ووسائطها، رفع/حذف وسائط الفيديو/الروابط في الكتالوج.
- **Funnel Studio (المراحل 1–3):** نماذج `Funnel`/`FunnelVisit`، CRUD ونشر وصلاحيات وتسجيل زيارات وإحصاءات، ربط الطلب بالفانل وتحديث العدادات، باني أقسام بالسحب والإفلات، معاينة هاتف، صفحة شكر، صفحات عامة، خادم أسعار الشحن/العروض (`backend/apps/funnels/pricing.py`)، إخفاء الحقول غير المنفذة.
- **الاشتراكات والفوترة ولوحة المالك:** `apps/owner/billing_views.py`، `OwnerConsole.tsx`، الاعتماد على `is_superuser`، نقطة تحميل إيصال الدفع محمية (`owner/urls.py`, `billing_views.py`) وحجب `/media/` في `nginx.conf`.
- **Security & RBAC (جولة الإصلاح):**
  - `backend/common/access.py`: فصل `finance.read`/`finance.manage`، `require_merchant_wide`, عضوية شاملة للتاجر.
  - `backend/apps/finance/`، `orders/views.py`، `orders/services.py`: حماية KPI والتقارير وPDF، قصر إعادة إصدار رابط التحميل على `finance.manage` مع دفع معتمد.
  - `backend/apps/accounts/views.py`: عزل قائمة المتاجر/الإنشاء/الموظفين/سجل التدقيق ومنع تصعيد الأدوار.
  - `backend/common/outbound.py` + `webhooks/` + `orders/sheets.py`: منع SSRF (عناوين خاصة/محلية/metadata/بيانات دخول) وإعادة توجيه.
  - `orders/shipping_service.py`: ربط توقيع webhook الشحن بالمتجر ومنع تزوير شحن متجر آخر.
  - اختبارات عزل جديدة/موسعة في `accounts`, `catalog`, `crm`, `returns`, `mcp`, `webhooks`, `orders`, `finance`, `owner` (تفاصيل في `docs/audits/SECURITY_AUDIT.md`).
- **Marketing Tracking & Consent (آخر عمل):**
  - `backend/apps/marketing/models.py` + `migrations/0002_consent_and_lifecycle_events.py`: `VisitorConsent` (فريد لكل متجر+زائر)، حقول `analytics_consent`/`marketing_consent`، أحداث دورة الحياة `OrderCreated/OrderConfirmed/OrderShipped/OrderDelivered`.
  - `backend/apps/marketing/services.py`: حجب PII، تحقق من معرفات GA4/GTM/Meta/TikTok، حل الموافقة من الخادم، منع تكرار بمعرف الحدث لكل متجر، `Purchase` فقط عند التسليم الفعلي أو اعتماد الدفع الرقمي، حمولات GA4 MP / Meta CAPI / TikTok Events API، عزل المتجر، `TRACKING_CONSENT_REQUIRED` كإعداد بيئة (افتراضي 1) في `config/settings.py` و`docker-compose.yml` و`.env.example`.
  - `backend/apps/marketing/views.py` + `urls.py`: `GET/POST /api/v1/storefront/<slug>/tracking/consent`، رفض الحقول/الأحداث غير المسموحة، وإرجاع حالة القبول/التكرار.
  - ربط الأحداث في `orders/services.py` (إنشاء الطلب/اعتماد الدفع الرقمي)، `orders/views.py` (تأكيد الطلب)، `orders/shipping_service.py` (الشحن والتسليم)، وإرجاع `tracking_event_id` في استجابات الدفع.
  - عرض الإعداد العام في `catalog/views.py`، `funnels/serializers.py`، `storefront/services.py` (GTM/GA4/Meta/TikTok + `consent_required` + `consent_policy_version`).
  - الفرونت: `frontend/src/lib/tracking.ts` (محرك موحد، لا تحميل سكربتات ولا إرسال أحداث قبل الموافقة، تحميل كسول لكل مزود ضمن فئته مع Google Consent Mode v2، عزل بمعرفات المتجر، منع تكرار محلي)، `frontend/src/components/ConsentBanner.tsx`، وتحديث `Storefront.tsx` و`PageView.tsx` (إطلاق `OrderCreated` بدلاً من `Purchase` عند إنشاء طلب COD، وربط المعاينات العامة)، وحذف `snapchat_pixel` غير المدعوم من `Integrations.tsx`.
  - التوثيق: `docs/audits/PHASE_06_MCP_WEBHOOKS_MARKETING.md` (قسم Production pass)، `docs/audits/SECURITY_AUDIT.md`.

## 3. أين توقفنا بالضبط

- **آخر نقطة عمل:** إغلاق فجوة Marketing Tracking & Consent، ثم إنشاء هذا الملف وحفظ الحالة في Git.
- **حالة قاعدة البيانات المحلية (`tijara`):**
  - المستخدمون: `admin@dz-ecommerce.com` (id 2، ليس superuser/staff)، `demo.merchant@tijara.dz` (id 1)؛ لا يوجد `is_superuser` حالياً ولا عضويات لوحة مالك (`OwnerMembership` = 0). لاستخدام لوحة المالك أنشئ superuser أو أضف عضوية.
  - المتاجر: `item` (id 1)، `nero` (id 5، الاسم `nero`). التجار: 2. الفانل المنشور: `kl` للمتجر 5.
  - الخطط: `free/starter/pro/ultra` موجودة (`seed_plans`)؛ `Subscription` = 0.
  - تكاملات التتبع التجريبية للمتجر 5: ids 5–8 (`gtm`=`GTM-TEST1234`، `ga4`=`G-TEST1234`، `meta_pixel`=`PIXEL-TEST1`، `tiktok_pixel`=`TT-TEST01`) لتفعيل بانر الموافقة على `/s/nero` و`/s/nero/p/kl`.
  - `VisitorConsent` = 6 (من فحوص المتصفح)، `MarketingEvent` = 0.
- **آخر نتائج الاختبارات (2026-12-25، على نفس الكود الحالي):**
  - `manage.py test --noinput`: **101 اختباراً، OK** (مدة ~104 ثوانٍ). التوزيع: accounts 12، catalog 12، crm 2، finance 11، funnels 11، marketing 8، mcp 5، orders 14، owner 10، returns 2، storefront 8، webhooks 6.
  - `pnpm exec tsc -b`: exit 0. `pnpm build`: exit 0.
  - `manage.py check`: لا مشاكل. `makemigrations --check --dry-run`: No changes detected.
  - فحص المتصفح في 390px و1280px على `/s/nero` و`/s/nero/p/kl`: يظهر بانر «خصوصية الزوار والتتبع»؛ «قبول الكل» يحمّل 4 سكربتات، «رفض غير الضروري» لا يحمّل أي سكربت بلا طلبات شبكة فاشلة؛ لا overflow. ملاحظة: فشل تحميل السكربتات الخارجية في الفحص بسبب حجب الشبكة، وتبقى تباينات ألوان قديمة من قالب المتجر/الفانل (غير ناتجة عن البانر).
  - فحص محرك التتبع المترجم في Node: لا تحميل قبل الموافقة، فصل فئة التحليلات عن التسويق، حمولات Meta/TikTok بمعرفات أحداث، منع تكرار، وعزل متجر ثانٍ.

## 4. خارطة الطريق والنواقص المتبقية بالترتيب

1. **المرحلة 2 — التتبع والتسويق (GTM / Consent / Purchase):** منفذة في الكود (انظر أعلاه). المتبقي: إثبات الإرسال الحقيقي إلى Meta/TikTok/GA4 يحتاج شبكة وبيانات اعتماد، إعداد حاويات GTM مسؤولية التاجر، الصفحات الثابتة المولدة من الخادم تفرض `script-src 'none'`، SDK تعدد بكسلات TikTok غير متحقق حياً، تحسين تباين ألوان قوالب المتجر/الفانل. الملفات: `backend/apps/marketing/*`، `frontend/src/lib/tracking.ts`، `frontend/src/components/ConsentBanner.tsx`، `Storefront.tsx`، `PageView.tsx`.
2. **المرحلة 3 — لوحة المالك وفرض باقة Free عند التسجيل:** لوحة المالك والاشتراكات موجودة، لكن التسجيل الجديد (`backend/apps/accounts/views.py::RegisterView`) لا يُنشئ اشتراك `free` تلقائياً ولا توجد اختبارات/تفعيل كامل لفرض حدود الباقة على كل مسارات الإنشاء. الملفات: `backend/apps/accounts/views.py`، `backend/apps/owner/services.py`، `seed_plans.py`، `frontend/src/pages/OwnerConsole.tsx`، `backend/apps/owner/tests.py`.
3. **المرحلة 4 — التجارة الرقمية:** الأساس منفذ في `catalog` (رفع رقمي، دفع يدوي، اعتماد/رفض، إعادة إصدار، تحميل موحد، حدود التنزيل) و`orders/services.py` و`orders/views.py`. المتبقي: مراجعة UX/حالات حافة وإضافة تغطية اختبارات إضافية إن ظهرت.
4. **المرحلة 5 — الطلبات والمخزون:** منفذة ومغطاة بـ `orders/tests.py` و`finance/tests.py`؛ المتبقي: استدعاءات المزودين الحقيقيين (ZR/Yalidine/Ecotrack) تحتاج بيانات اعتماد/توثيقاً رسمياً، ومراجعة DNS rebinding المحتملة نظرياً في `common/outbound.py`.
5. **المرحلة 6 — PostHog:** غير منفذ (`grep -r posthog` لا نتائج). يحتاج مفتاح مشروع PostHog وربط الأحداث والموافقة مع نفس منظومة consent.
6. **المرحلة 7 — Arabic PDF:** PDF الحالي في `backend/apps/finance/services.py` يستخدم ReportLab بخط Helvetica ولاتيني/أرقام فقط، مع تعليق صريح "Arabic shaping is not required". المطلوب: تضمين خط عربي (مثل DejaVu/Amiri) و shaping + RTL في PDF.
7. **المرحلة 8 — الأداء والتشغيل:** جزئية: CI وDocker config موجودة، لكن تنفيذ Docker محجوب هنا (لا daemon)، ولا اختبار E2E آلي شامل، ولا قياس أداء/تحميل موثق.
8. **المرحلة 9 — الترجمة وتجربة المستخدم:** i18n ar/fr/en وRTL/LTR وداكن/فاتح موجودة في `frontend/src/lib/i18n.tsx` و`index.css`؛ المتبقي: تدقيق شامل للترجمة/التباين على 390px/1280px ومراجعة حالات الشاشات المتبقية.
9. **المرحلة 10 — CI/CD والتوثيق:** CI موجود ويشمل backend/frontend/docker jobs؛ المتبقي: مزامنة بعض التقارير القديمة (مثل `PHASE_GATE_STATUS.md` و`REQUIREMENTS_GAP_MATRIX.md` لا تعكس كل التغييرات الأخيرة مثل 101 اختباراً وبكسلات/Consent)، وإضافة توثيق النشر النهائي.
10. **بقايا اختبارات المرحلة 1 (Security & RBAC):** أُغلق معظمها فعلياً في هذه الجلسة:
    - `reissue-download`: اختبارات في `backend/apps/catalog/tests.py` (`test_reissue_download_requires_approved_payment_and_finance_permission`، `test_reissue_download_is_store_isolated`، `test_reissue_blocked_for_rejected_or_non_digital_orders`، وتسلسل الدورة في `test_digital_payment_approval_and_download_lifecycle`).
    - عزل المتاجر أُضيف/وُسّع في `apps/mcp/tests.py` (`test_connection_cannot_read_or_write_another_store`)، `apps/webhooks/tests.py` (عزل صناديق الصادر والـ deliveries والـ retry، وحجب العناوين الخاصة)، `apps/crm/tests.py`، `apps/returns/tests.py`، `apps/orders/tests.py` (`test_mock_webhook_from_another_store_cannot_update_shipment`)، إضافة إلى اختبارات الملفات/الأدوات الأخرى.
    - ما يزال مفتوحاً من تدقيق الأمان: DNS rebinding نظرياً في `common/outbound.py`، عدم تشغيل ماسحات خارجية (Semgrep/pip-audit/Trivy)، HSTS/HTTPS redirect، تحديد معدل الدخول/التسجيل، ومفاتيح fallback غير الآمنة عند غياب متغيرات البيئة (`SECRET_KEY`/`DEBUG`).

## 5. تعليمات صارمة للوكيل القادم

- **لا تنفّذ `git commit` أو `git push` أو `deploy`** دون موافقة صريحة من المستخدم لهذه المهمة.
- **عالج فجوة واحدة فقط في كل مرة**، ثم قدّم تقريراً وانتظر الموافقة قبل الانتقال لأي فجوة أخرى.
- **لا تلمس البيانات الحقيقية:** ممنوع `flush`/`reset`/حذف بيانات المستخدمين أو المتاجر أو الطلبات أو الإعدادات؛ لا يوجد سوى بيانات التطوير المحلية.
- لا تنشئ/تعدّل أسراراً أو ملفات `.env`؛ الأسرار من متغيرات البيئة/Vault فقط، و`.env` و`.mlai/` مستبعدان من Git.
- حافظ على التغييرات المحلية السابقة؛ لا تستبدل عملاً قائماً دون سبب مثبت موثق.
- لا تستخدم `sudo` إلا لضرورات الحزم إن لزم وضمن التعليمات؛ ولا تدّعِ نجاح أي فحص أو إرسال خارجي لم يُنفّذ فعلياً.
