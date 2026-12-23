# 09 — Spatial & Physics-Based Motion Specification

## المرجع والنطاق
تعتمد هذه الوثيقة الحركات الواردة في `12_SPATIAL_MOTION_SOURCE.md` وتدمجها مع نظام تصميم Tijara DZ. تطبق choreography الكاملة على المتجر وصفحات المنتجات والهبوط وتدفقات تخصيص المنتجات القابلة للتكوين. لا تفرض خطوات تجميع وهمية على المنتجات التي لا تحتوي طبقات فعلية، ولا تجعل حركات التسوق المعقدة تعيق لوحة الإدارة التشغيلية. تنفذ choreography الكاملة في `prompts/08_DESIGN_AND_MOTION_POLISH.md` بعد استقرار الوظائف الأساسية، ولا يُطلب من المستخدم مواصفات حركة إضافية؛ المرجع الأصلي محفوظ في `specs/12_SPATIAL_MOTION_SOURCE.md`.

## 1. المحور المكاني والشبكة
- نقطة التركيز الأساسية للعنصر أو المعاينة: `X: 50%`, `Y: 35%` من مساحة العرض، مع تكييفها حسب المحتوى وارتفاع الشاشة.
- على الهاتف، حافظ على المعاينة في المركز العلوي مع مساحة آمنة للتحكم وBottom Sheet.
- بطاقات الشبكة تفصل عن canvas بالتباين اللوني والارتفاع الناعم، لا بحدود صلبة كوسيلة الفصل الأساسية.
- Radius للبطاقات بين `16px` و`24px`.
- لا تسمح للمحور البصري بقص النصوص أو حجب عناصر التحكم.

## 2. لوحة الألوان والسطوح
اعتمد القيم المرجعية:
- `--bg-canvas`: `linear-gradient(180deg, #F2F0EE 0%, #EAE6E3 100%)`
- `--bg-card`: `#F7F6F5`
- inner highlight: `inset 0 1px 0 rgba(255,255,255,0.8)`
- `--accent-primary`: `#B38E7D`
- `--text-primary`: `#2C2C2C`
- `--text-secondary`: `#7A7A7A`

لا تستخدم الأبيض النقي كخلفية عامة للـ canvas. يمكن أن يكون الـ Bottom Sheet أبيض أو فاتحاً جداً مع الحفاظ على اتساق palette. يجب أن تبقى دلالات ألوان الحالة واضحة في الوضعين الفاتح والداكن.

## 3. الإضاءة والظلال
مرجع الإضاءة الافتراضي من أعلى بزاوية 90 درجة:
- إطار معاينة الجهاز عند الحاجة فقط: `0 30px 60px -15px rgba(0, 0, 0, 0.25)`.
- ظل تماس للعناصر الأساسية: `0 6px 12px rgba(0, 0, 0, 0.22)`.
- ظل محيطي: `0 20px 35px rgba(0, 0, 0, 0.14)`.
- تغليف خفيف: ظل بيضاوي أسفل القاعدة، blur `20px` وopacity `0.15`، دون ظلال جانبية حادة.
- الخيار المحدد: حلقة `2px solid #B38E7D` مع `outline-offset: 3px` وظل `0 4px 10px rgba(0, 0, 0, 0.12)`.
- الأزرار الأساسية: ظل محيطي دافئ `0 8px 20px rgba(179, 142, 125, 0.35)` عند الحاجة.
استخدم الظلال باعتدال، وخففها للأجهزة الضعيفة والوضع الداكن. لا تجعل الظل بديلاً عن التباين.

## 4. Stage 1 — Shared Element: Grid Card إلى Detail
عند اختيار بطاقة:
1. تتحول البطاقة المختارة إلى مساحة التفاصيل باستخدام shared-element transition أو FLIP.
2. المدة `550–650ms` والمنحنى `cubic-bezier(0.22, 1, 0.36, 1)`.
3. تتلاشى البطاقات الشقيقة وتصل إلى `scale(0.95)` و`opacity(0)`.
4. يكبر الأصل البصري للمنتج من `scale(1.0)` إلى `scale(1.55)` ويتحرك إلى المحور `(50%, 35%)`.
5. حافظ على استمرارية العنصر البصري دون وميض أو unmount مرئي.
6. يدخل العنوان والوصف وأدوات التخصيص من `translateY(30px)` إلى `0` مع `opacity 0 -> 1`.
7. Stagger بمقدار `50ms` بين العناصر.
حافظ على back navigation وfocus وscroll position وحالة المنتج.

## 5. Stage 2 — Sequential Multi-Layer Assembly
تدفق التخصيص متعدد الخطوات مثالياً:
- Step 1: Base / Accessory.
- Step 2: Primary Enclosure.
- Step 3: Outer Carrier / Finalization.
الأسماء أمثلة؛ اربط الخطوات بعناصر المنتج الحقيقية عبر configuration واحدة.

### Layer 1 — Backing / Base Accessory
- تظهر من خلف العنصر مع `z-index` أقل.
- `scale(0.6) -> scale(1.0)` و`opacity(0) -> opacity(1)`.
- تغيير اللون/المتغير cross-dissolve لمدة `250ms`.
- نبضة لمسية `scale(0.97) -> scale(1.0)`.

### Layer 2 — 3D Perspective Enclosure / Folding
- `perspective: 1000px`.
- `transform-style: preserve-3d`.
- تفتح الجدران/الألسنة للخارج خلف العنصر، ثم تطوى حوله عبر `rotateX` و`rotateY`.
- ينزلق الغطاء من أعلى/جانب باستخدام `translateY` أو `translateZ`.
- لا تدّعِ 3D حقيقياً إذا كانت الأصول 2D فقط؛ استخدم CSS 3D/2.5D وفallback ثنائي الأبعاد عند الحاجة.

### Layer 3 — Outer Carrier / Final Packaging
- يصغر الغلاف المغلق `scale(1.0) -> scale(0.55)`.
- يظهر الغلاف الخارجي من الخلف ويلتف للأمام.
- تظهر علامة المتجر `scale(0.9) -> scale(1.0)` و`opacity(0) -> opacity(1)`.
- لا تعرض علامة تجارية افتراضية إن لم يحدد المتجر علامة.

## 6. Stage 3 — Bottom Sheet وCart Drop
عند اكتمال التخصيص أو الإضافة للسلة:
1. يصعد Bottom Sheet من `translateY(100%) -> 0`.
2. سطحه فاتح ومتناسق مع palette.
3. تسقط صورة مصغرة للعنصر من `translateY(-40px) -> 0` و`scale(1.2) -> scale(1.0)` بإحساس جاذبية مخمد دون ارتداد مبالغ.
4. Beat تأكيدي مرجعي `400ms`.
5. يتقلص drawer أفقياً ويتحول إلى Action Pill عائم لإجراء واضح مثل «متابعة» أو «إتمام الطلب».
6. لا تستخدم أيقونة في الـ pill؛ استخدم نصاً واضحاً.
7. لا تخفِ السعر أو الكمية أو الإجراء الأساسي، ولا تؤخر حفظ السلة حتى تنتهي الحركة.

## 7. Stage 4 — Tactile Micro-interactions
- Ripple شعاعي مرجعي `rgba(0, 0, 0, 0.18)` عند ملاءمته.
- ضغط تفاعلي `scale(0.96)`.
- Step ticker: النص القديم `translateY(0 -> -15px)` و`opacity 1 -> 0`، والجديد `translateY(15px -> 0)` و`opacity 0 -> 1`.
- مدة tickers/swatches/micro-interactions `250–350ms`.
- يمكن إظهار إجراء عائم دائري أسفل منتصف صفحات الكتالوج أثناء التمرير، يتغير بين لون محايد و`#B38E7D`. يجب أن يحمل تسمية نصية واضحة ولا يحجب عناصر النظام أو checkout.

## 8. التوقيت والفيزياء — ثوابت
| النوع | المنحنى/الفيزياء | المدة |
|---|---|---|
| Spatial morphing / card expansion | `cubic-bezier(0.22, 1, 0.36, 1)` | `550–650ms` |
| 3D folding / assembly | spring: `stiffness: 260`, `damping: 28`, `mass: 1` | spring-driven |
| Text ticker / swatches / micro | `cubic-bezier(0.4, 0, 0.2, 1)` | `250–350ms` |
| Variant cross-dissolve | micro-interaction curve | `250ms` |
| Drawer confirmation beat | pause | `400ms` |

عند استخدام مكتبة حركة، حوّل قيم spring وفق API الفعلي ووثق ذلك. لا تضف مكتبة جديدة إن كانت البنية الحالية توفر حلاً مناسباً.

## 9. State Machine وConfiguration
التدفق المرجعي:
`GRID_VIEW -> CUSTOMIZE_STEP_1 -> CUSTOMIZE_STEP_2 -> PACKAGING_FINAL -> ACTION_READY`

اجعله قابلاً للتكيف مع عدد الخطوات الفعلي، مع حالات loading/error/transitioning. يجب أن تأتي صور المنتج وطبقاته وخياراته من configuration/data model موحد، لا من شروط متفرقة.

مثال توضيحي:
```ts
type ConfigurableLayer = {
  id: string;
  assetUrl?: string;
  zIndex: number;
  transformOrigin?: string;
  visible: boolean;
  selectedOptionId?: string;
};

type ProductMotionConfig = {
  productId: string;
  focalAnchor: { x: 50; y: 35 };
  layers: ConfigurableLayer[];
  steps: Array<{ id: string; title: string }>;
  supports3D: boolean;
};
```
هذا مثال هندسي وليس schema إلزامياً لقاعدة البيانات.

## 10. الأداء
- استهدف 60fps على الأجهزة المدعومة، وقس الأداء على أجهزة متوسطة ومنخفضة.
- فضّل `transform`, `opacity`, و`clip-path`.
- تجنب تحريك `top`, `left`, `width`, `height` مباشرة إذا تسبب في layout thrashing.
- إذا احتجت auto-width morph للزر، استخدم FLIP أو transform/clip/mask مع قياس مسبق، لا تحديث layout في كل frame.
- استخدم `will-change` باعتدال.
- قلل طبقات preserve-3d والظلال الكبيرة على الهاتف.
- لا تحرك blur ثقيل أو صوراً كبيرة في كل frame.
- الحركة لا تؤخر حفظ البيانات أو تأكيد الطلب.

## 11. الوصول والاستجابة
- احترم `prefers-reduced-motion: reduce`؛ أوقف morphs الكبيرة واستبدلها بتبديل مباشر أو انتقال بسيط.
- حافظ على focus order وأعلن تغير الخطوة والحالة لقارئات الشاشة.
- لا تعتمد على اللون أو الحركة وحدهما.
- دعم RTL/LTR دون افتراض اتجاه أفقي ثابت.
- احترم safe-area على الهاتف.
- عند ضعف الأداء أو غياب دعم 3D استخدم cross-fade/scale ثنائي الأبعاد.
- اختبر portrait وlandscape وtablet وdesktop.

## 12. تكامل الحركة مع سياسة الأيقونات
قاعدة Tijara DZ: `lucide-react` هي مكتبة الأيقونات الوحيدة المسموحة. SVG الذي تولده المكتبة مسموح؛ يمنع SVG الأيقوني اليدوي وأي مكتبة أخرى وicon fonts وemoji وUnicode glyphs البديلة. يجب أن تحمل FABs وAction Pills أفعالاً نصية واضحة، ولا تعتمد الإجراءات المهمة على الأيقونة وحدها. يمكن استخدام عناصر هندسية زخرفية غير وظيفية.

## 13. معايير القبول
- [ ] التسلسل مطابق للمراحل المناسبة للمنتج.
- [ ] لا flicker أو jump أو انقطاع للعنصر المشترك.
- [ ] التوقيت والمنحنيات موحدة.
- [ ] 3D fallback يعمل.
- [ ] لا layout thrashing ملحوظ.
- [ ] الحركة لا تؤخر العمليات.
- [ ] reduced motion يعمل.
- [ ] RTL/LTR يعملان.
- [ ] الهاتف والشاشات الكبيرة مختبرة.
- [ ] كل أيقونات الواجهة من `lucide-react` حصراً؛ لا emoji أو مكتبات أخرى أو SVG أيقوني يدوي.
- [ ] loading/error/back navigation سليمة.
- [ ] الأداء مقاس وموثق.
لا تعلن الاكتمال من الانطباع البصري وحده؛ أرفق خطوات إعادة الإنتاج ولقطات/تسجيل أو profiling متاحاً.
