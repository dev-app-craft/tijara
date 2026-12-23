# 08 — Design System (Lucide React Only)

الهدف واجهة SaaS حديثة وراقية واحترافية، متماسكة من لوحة التاجر إلى Funnel Studio والمتجر. Modern SaaS، Light افتراضي وDark اختياري، مساحات محسوبة، تسلسل بصري واضح، حدود وظلال ناعمة، Liquid Glass خفيف عند الحاجة، responsive وRTL أصيل.

## سياسة الأيقونات — Lucide React فقط
- المكتبة الوحيدة المسموحة لأيقونات الواجهة هي `lucide-react`.
- SVG الذي تولده مكونات Lucide React مسموح؛ يمنع رسم SVG أيقوني يدوياً أو إدراج حزم SVG icons خارج المكتبة.
- يمنع icon fonts وأي مكتبة أخرى مثل Material/Font Awesome، كما يمنع emoji وUnicode glyphs كبدائل للأيقونات.
- وحّد أحجام الأيقونات وسماكة stroke ومحاذاتها وألوانها عبر design tokens.
- الإجراءات الحساسة أو غير البديهية يجب أن تحمل تسمية نصية واضحة؛ لا تعتمد على أيقونة وحدها.
- لا تستخدم أحرفاً أو رموزاً نصية لإيهام المستخدم بأنها أيقونات.

أنشئ tokens للألوان والخطوط والمسافات والحواف والظلال والارتفاع وbreakpoints وfocus وmotion. وحّد buttons, forms, tables, filters, tabs, dialogs, drawers, badges النصية, status, empty/loading/error states, pagination.

الخط العربي واضح مع fallback فرنسي/إنجليزي، line-height مناسب، أوزان محدودة، أرقام مالية مقروءة. شبكة responsive، لا تكدس الجداول على الهاتف، ولا تجعل كل شيء بطاقة.

الرسوم تحمل عناوين ومحاور وقيم؛ لا تعتمد على اللون وحده، وقدم ملخصاً/جدولاً عند الحاجة. Accessibility: contrast، focus، keyboard، labels، touch targets مريحة 44–48px، reduced motion، RTL/LTR.

تجنب gradients العشوائية وblur الشامل والظلال الثقيلة والقوالب المنسوخة. كل شاشة لها loading/empty/error/success/permission states. لا تسلم أزراراً شكلية.
