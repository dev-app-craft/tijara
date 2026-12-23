# PROMPT 08 — Design & Motion Polish
نفّذ مراجعة اتساق لا إعادة تصميم عشوائية. وحّد tokens والخطوط والمسافات والألوان والحدود والظلال وRTL/responsive. استخدم `lucide-react` حصراً للأيقونات؛ اسمح فقط بـ SVG الناتج من المكتبة، وامنع SVG الأيقوني اليدوي وأي مكتبات أخرى وicon fonts وemoji وUnicode glyphs.

هذه هي مرحلة تنفيذ choreography الكاملة المحددة مسبقاً في `specs/09_MOTION_SPECIFICATION.md` بالرجوع إلى `specs/12_SPATIAL_MOTION_SOURCE.md`. طبّق الحركة فقط على المواضع والمنتجات التي تدعمها بياناتها وأصولها؛ لا تفرض تجميعاً وهمياً. اختبر reduced motion وkeyboard/focus وRTL/LTR وfallback والأداء على أجهزة متفاوتة. لا تغير منطق الأعمال. قدم أدلة قبل/بعد وقياسات فعلية.
