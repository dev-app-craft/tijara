# PROMPT 06 — MCP, Webhooks & Marketing Tracking
نفّذ MCP بمستويات الصلاحية والموافقات وscopes وrate limits وaudit وrevocation وtenant isolation. نفّذ outgoing webhooks عبر transactional outbox وتوقيع وتوقيت وreplay protection وidempotency وretries وdead-letter وdelivery history. لا تخلطها مع incoming shipping webhooks.

أضف طبقة تكاملات تتبع إعلاني حسب `specs/06_MCP_WEBHOOKS_INTEGRATIONS.md`: GA4، GTM، Meta Pixel + Conversions API، TikTok Pixel + Events API. وفر إعدادات منفصلة لكل متجر، event mapping موحداً، browser/server event deduplication عبر event_id، إدارة consent، تقليل PII، عدم إرسال OTP/password/payment/bank data، وعدم إرسال Purchase إلا بعد تحقق الحالة التجارية المحددة. لا تضع أسرار server-side في المتصفح.

اختبر التوقيع والتكرار والفشل وانتهاء الموافقة وعزل المستأجرين وdeduplication وعدم تسريب البيانات. لا تدّعِ اتصالاً أو إرسالاً ناجحاً دون دليل من المزود أو بيئة الاختبار.
