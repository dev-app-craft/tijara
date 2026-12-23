# مرجع واجهات شركات الشحن الجزائرية

آخر تحديث: 2026-12-22. المصادر المجتمعية: `tkawen/shipping-dz` و`DZBuild-com/dzship`
(نسختان في `/tmp` أثناء الفحص). التحقق الرسمي تم عبر جلب صفحات التوثيق الرسمية
مباشرة في نفس اليوم.

## تصنيف الحالة

- `VERIFIED_OFFICIAL` — العقد والمصادقة مقروءان من توثيق الشركة الرسمي.
- `UNVERIFIED_FROM_COMMUNITY_REPO` — مأخوذ من كود/توثيق المستودعات المجتمعية فقط ولم يُطابق رسمياً.
- `BLOCKED_NEEDS_OFFICIAL_DOCS` — التوثيق الرسمي غير متاح/محجوب ويحتاج حساب تاجر أو وصولاً من المستخدم.

> لا تتضمن هذه الوثيقة أي endpoint أو حقل غير مذكور في أحد المصدرين أعلاه.

---

## 1. ZR Express

### 1.1 المنصة الجديدة — `VERIFIED_OFFICIAL`

المصدر الرسمي: <https://docs.zrexpress.app/docs/authentication> و
<https://docs.zrexpress.app/reference/createparcelendpoint> (وفهرس
<https://docs.zrexpress.app/llms.txt>). تاريخ الجلب: 2026-12-22.

- **Base URL:** `https://api.zrexpress.app`
- **إصدار المسار:** `/api/v{version}/...`؛ `version` افتراضياً `1`.
- **المصادقة (Headers):**
  - `X-Api-Key`: مفتاح API سري يُنشأ من البوابة: `API Rest → Token API`. صلاحية المفتاح تُختار من 7/30/90/180/365 يوماً، ويُعرض مرة واحدة فقط.
  - `X-Tenant`: معرف المستأجر (Tenant ID)، **مطلوب** في جميع endpoints الخاصة بالطرود.
  - مثال صفحة المصادقة الرسمي: `GET https://api.zrexpress.app/api/v1/users/profile` مع `X-Api-Key` فقط. صفحة الإنشاء تشترط `X-Tenant` و`X-Api-Key` معاً. رغم أن نص صفحة المصادقة يتحدث عن "Authorization header"، المثال الفعلي يستخدم `X-Api-Key` وليس `Authorization: Bearer`.
- **الأدوار المطلوبة لإنشاء/قراءة الطرود:** `SupplierAdminRole` أو `SupplierParcelsManagerRole`.

| العملية | Method + Path | Headers | ملاحظات موثقة رسمياً |
|---|---|---|---|
| إنشاء طرد | `POST /api/v{version}/parcels` | `X-Tenant`, `X-Api-Key` | Body إلزامي يتضمن: `customer` (`customerId` UUID، `name` بطول 2–100، `phone.number1` برقم دولي صالح)، `orderedProducts[]` (`productName`, `unitPrice`, `quantity`, `stockType`)، `deliveryType` (`pickup-point` أو `home` أو `return`)، `description` (2–250 حرفاً)، `amount` (≤ 150,000 DZD شاملاً التوصيل). `deliveryAddress` اختياري لكنه يتطلب `cityTerritoryId` و`districtTerritoryId`； `hubId` مطلوب عند `pickup-point`؛ `ExternalId` اختياري فريد بحد 100 حرف. |
| تتبع طرد | `GET /api/v{version}/parcels/{trackingNumber}` | `X-Tenant`, `X-Api-Key` | يرجع تفاصيل الطرد برقم التتبع. |
| قائمة الطرود | `POST /api/v{version}/parcels/search` | `X-Tenant`, `X-Api-Key` | يدعم الترقيم والفلترة (`advancedSearch`). |
| أسعار التوصيل | `GET /api/v{version}/delivery-pricing/rates` | حسب تعريف OpenAPI | يرجع الأسعار الفعلية لكل المناطق؛ أسعار المورّد لها أولوية على قوائم الأسعار. |

> فحص الحقول أعلاه جاء من جدول Body في صفحة إنشاء الطرد الرسمية؛ التفاصيل الكاملة للاستجابة والترقيم في نفس الصفحات.

### 1.2 عقد Procolis القديم — `UNVERIFIED_FROM_COMMUNITY_REPO`

المصدر: `src/Drivers/ProcolisDriver.php` في `shipping-dz` و`docs/couriers/zr-express.md` في `dzship`.
لم تظهر هذه المسارات في توثيق ZR الرسمي الذي تم جلبه، لذا لا يمكن اعتبارها مؤكدة:

- Base: `https://procolis.com/api_v1`
- Headers: `token` و`key`
- Endpoints: `GET /token` (اختبار الاتصال)، `POST /add_colis` (إنشاء، Body `{"Colis":[{...}]}`)، `POST /lire` (تتبع).
- الحقول المستخدمة في `add_colis`: `Tracking`, `TypeLivraison`, `TypeColis`, `Confrimee`, `Client`, `MobileA`, `MobileB`, `Adresse`, `IDWilaya`, `Commune`, `Total`, `Note`, `TProduit`, `id_Externe`, `Source`.

**تعارض يحتاج قراراً:** يوجد عقدان لـ ZR Express (Procolis القديم بـ `token`/`key`، ومنصة `api.zrexpress.app` الرسمية بـ `X-Tenant`/`X-Api-Key`). التنفيذ الجديد يجب أن يستخدم العقد الرسمي المتحقق منه، ولا يُعتمد العقد القديم إلا بعد تأكيد من ZR Express.

---

## 2. Yalidine (وتربط اسم Guepex) — `BLOCKED_NEEDS_OFFICIAL_DOCS`

- **العقد والمصادقة:** `UNVERIFIED_FROM_COMMUNITY_REPO`.
- **سبب الحجب:** في 2026-12-22 أعاد `https://yalidine.com/fr/api/` الرمز 404، وأعاد
  `https://guepex.app/app/dev/docs/api` الرمز 403 من Cloudflare (تحدي متصفح)، ولم
  نتمكن من جلب التوثيق الرسمي. ما يلي مأخوذ من نسخة مجتمعية من التوثيق
  (`bighadj22/Wocart: cod-server/src/carriers/yalidine/guepex-api-docs.md`) ومن
  `shipping-dz`/`dzship`، ويحتاج تأكيداً رسمياً.

**العقد المجتمعي:**

- **Base URL (متعارض):**
  - النسخة المجتمعية المنقولة عن التوثيق: `https://api.guepex.app/v1/`
  - `shipping-dz` يستخدم: `https://api.yalidine.app` مع `/v1/...`
  - `dzship` لا يذكر Base URL رسمياً ويكتفي بوسيط `freeship.dzbuild.com`.
- **المصادقة (Headers):** `X-API-ID` و`X-API-TOKEN` (قيمتان تُنشآن من Developer Dashboard؛ للتواصل `developer@yalidine.com` حسب النسخة المنقولة). لا يوجد `Authorization` header في هذا العقد.
- **Endpoints المذكورة في النسخة المنقولة:**
  - `GET /v1/parcels/`، `POST /v1/parcels/`، `GET|PATCH|DELETE /v1/parcels/{tracking}`.
  - `GET /v1/histories/` و`GET /v1/histories/{tracking}`.
  - `GET /v1/wilayas/`، `GET /v1/communes/`، `GET /v1/centers/`، `GET /v1/fees/?from_wilaya_id=...&to_wilaya_id=...`.
  - `shipping-dz` يستخدم أيضاً `GET /v1/wilayas/?page_size=1` و`POST /v1/parcels/` و`DELETE /v1/parcels/{tracking}` و`GET /v1/parcels/{tracking}`.
- **حقول إنشاء طرد ظاهرة في المثال المنقول:** `order_id`, `from_wilaya_name`, `to_commune_name`, `product_list` (مع حقول أخرى في نفس المثال لم تُدرج هنا).
- **حدود المعدل (في النسخة المنقولة):** 5 طلبات/ثانية، 50/دقيقة، 1000/ساعة، 10000/يوم، مع رؤوس `x-second-quota-left`، `x-minute-quota-left`، `x-hour-quota-left`، `x-day-quota-left`، و`429 Too many requests` مع `Retry-After`.
- **الترقيم في النسخة المنقولة:** `page` و`page_size` (1–1000، الافتراضي 100)، واستجابة `has_more`, `total_data`, `data`, `links`.

**المطلوب منك:** توثيق رسمي من لوحة مطوّري Yalidine/Guepex أو تأكيد أي Base URL هو الصحيح (`api.guepex.app` أم `api.yalidine.app`) قبل اعتماد هذا التكامل.

---

## 3. Ecotrack وعائلاتها — `BLOCKED_NEEDS_OFFICIAL_DOCS`

- **العقد والمصادقة:** `UNVERIFIED_FROM_COMMUNITY_REPO`.
- **حالة التوثيق الرسمي:** `https://ecotrack.dz/` يستجيب 200 لكن لا يعرض رابطاً لتوثيق API في الصفحة الرئيسية؛ `https://ecotrack.dz/api` و`/documentation` يعيدان 404. كل شركة على منصة Ecotrack لها نطاق فرعي خاص.
- **العقد في `shipping-dz` (`EcotrackDriver.php`):**
  - Base: نطاق المستأجر، مثل `https://dhd.ecotrack.dz/` (يُمرَّر `domain`).
  - المصادقة: `Authorization: Bearer <token>`.
  - Endpoints: `GET /api/v1/get/wilayas`، `POST /api/v1/create/order`، `GET /api/v1/get/tracking/{tracking}`، `POST /api/v1/delete/order`.
  - حقول `create/order` المستخدمة: `reference`, `nom_client`, `telephone`, `adresse`, `commune`, `code_wilaya`, `montant`, `remarque`, `produit`, `type`, `stop_desk`.
  - قيد في الكود: `code_wilaya` من 1 إلى 58 فقط (الولايات 59–69 غير مدعومة في هذا المحرك).
- **العقد في `dzship`:** `credentials.token` مع `options.baseUrl=https://yourname.ecotrack.dz`، ويضم الكتالوج 83 شركة على منصة `ecotrack`.

**المطلوب منك:** توثيق Ecotrack الرسمي من الشركة/المستأجر، خاصة دعم الولايات 59–69.

---

## 4. شركات أخرى مدعومة في المستودعين — `UNVERIFIED_FROM_COMMUNITY_REPO`

جميعها من `DZBuild-com/dzship` (`data/couriers.json` + `docs/couriers/`) و/أو `tkawen/shipping-dz`، ولم تُطابق مع توثيق رسمي:

| الشركة | المنصة في `dzship` | بيانات الاعتماد / المصادقة | المصدر |
|---|---|---|---|
| Yalitec | `yalidine` | `apiId`, `apiToken`؛ و`shipping-dz` يذكر Base `https://api.yalitec.me` و`X-API-ID`/`X-API-TOKEN` | dzship + shipping-dz |
| Guepex، Easy & Speed، Economiqua، We Can Services | `yalidine` | `apiId`, `apiToken` | dzship |
| DHD Livraison | `ecotrack` | `token` فقط، مع Base ثابت `https://dhd.ecotrack.dz/` | shipping-dz |
| Maystro | `maystro` | `apiKey` | dzship |
| NOEST | `noest` | `apiToken`, `guid` (ملاحظة: تعليق في `ProcolisDriver` يقول إن Procolis تشغّل NOEST أيضاً) | dzship + shipping-dz |
| Osen Express | `osenexpress` | `token` يبدأ بـ `osn_` | dzship |
| Terminal Delivery | `terminaldelivery` | `token` | dzship |
| Zimou Express | `zimou` | `token` | dzship |
| Colivraison | `colivraison` | `publicKey`, `token` | dzship |
| Ecom Delivery | `ecomdelivery` | `apiKey`, `apiToken` | dzship |
| Elogistia | `elogistia` | `apiKey` | dzship |
| Near Delivery | `neardelivery` | `apiKey`, `apiSecret` | dzship |
| MDM Express | `mdm` | `apiKey`؛ ومرجع مجتمعي يذكر Swagger على `https://api.mdm.express/api/docs/swagger` | dzship |

- كتالوج `dzship` يضم **102** مدخلة شحن؛ منها **83** على منصة `ecotrack` و**6** على منصة `yalidine`، والباقي منصات مستقلة. لا توجد وثائق تفصيلية لكل هذه الشركات في المستودع (7 ملفات فقط تحت `docs/couriers/`).
- استدعاءات `dzship` نفسها تمر عبر وسيط `https://freeship.dzbuild.com/v1/orders` مع `credentials` لكل شركة، وليست بالضرورة هي الـ API المباشر للشركة.

---

## 5. نقاط تحتاج تأكيداً منك

1. اختيار عقد ZR Express: الرسمي الجديد (`api.zrexpress.app`، `X-Tenant` + `X-Api-Key`) هو الوحيد المتحقق منه؛ هل تريد تجاهل عقد Procolis القديم؟
2. Yalidine: تزويدنا بالتوثيق الرسمي/حساب المطوّر أو تأكيد Base URL الصحيح.
3. Ecotrack: توثيق رسمي وحالة دعم الولايات 59–69.
4. هل لديك حسابات تجار/مفاتيح API لهذه الشركات لاختبار endpoints حقيقية؟ الفحص الحالي لم يجرِ أي طلب مصادق عليه.

---

## 6. قرار التنفيذ للمرحلة 04

- **ZR Express**: يُعتمد العقد الرسمي الجديد فقط (`https://api.zrexpress.app/api/v1` مع `X-Tenant` و`X-Api-Key`) — `VERIFIED_OFFICIAL`. عقد Procolis القديم مرفوض ولا يُستخدم.
- **Yalidine** و**Ecotrack**: حالتاهما `BLOCKED_NEEDS_OFFICIAL_DOCS`؛ Adapters ترفع خطأ 424 (`shipping_provider_blocked`) دون أي طلب شبكة، ولا تُخترع endpoints أو حقول.
- **Mock**: `mock` بحالة `TEST_ONLY_MOCK`، للاختبار المحلي فقط (إنشاء شحنة، إلغاء، webhook موقّع بـ HMAC-SHA256 عبر `X-Tijara-Signature: sha256=...`).
- إلغاء الشحنة وتحديثها بالـ webhook غير معرّفَين في عقد ZR الرسمي المتوفر، لذلك يرفعان `AdapterNotSupported` (424) بدلاً من اختراع مسارات. هذا يحتاج تأكيداً من التوثيق الرسمي.
