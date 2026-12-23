# PROMPT 07 — Security, Owner & Subscriptions
نفّذ لوحة المالك المنفصلة وMFA والأدوار وSecurity Intelligence والاشتراكات وEntitlements وCCP manual review. الصلاحيات على الخادم. رفع وصل CCP لا يفعّل الاشتراك. انتهاء الاشتراك لا يحذف البيانات. اختبر privilege escalation وcross-tenant وإلغاء الجلسات والاعتمادات.


طبّق CCP manual verification للاشتراكات كما هو موضح في `specs/07_SECURITY_SUBSCRIPTIONS_OWNER.md`: pending verification، مراجعة بشرية، تفعيل من لوحة المالك أو رمز آمن، audit ومنع التكرار. لا تفعّل عند رفع الوصل. الدفع الإلكتروني مؤجل.
