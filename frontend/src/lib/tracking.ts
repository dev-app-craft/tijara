export type TrackingConfig = {
  meta_pixel?: { id?: string };
  tiktok_pixel?: { id?: string };
  ga4?: { id?: string; measurement_id?: string };
  gtm?: { id?: string };
  consent_required?: boolean;
  consent_policy_version?: string;
  server_side_enabled?: boolean;
};

export type ConsentChoice = { analytics: boolean; marketing: boolean };

export type CanonicalEvent =
  | "PageView"
  | "ViewContent"
  | "AddToCart"
  | "InitiateCheckout"
  | "AddPaymentInfo"
  | "Lead"
  | "OrderCreated"
  | "OrderConfirmed"
  | "OrderShipped"
  | "OrderDelivered"
  | "Purchase";

export type TrackParams = {
  value?: number | string;
  currency?: string;
  content_ids?: Array<string | number>;
  content_name?: string;
  num_items?: number;
  order_id?: string | number;
  order_number?: string;
  [key: string]: unknown;
};

type TrackOptions = {
  eventId?: string;
  relay?: boolean;
  pagePath?: string;
};

declare global {
  interface Window {
    fbq?: any;
    _fbq?: any;
    ttq?: any;
    dataLayer?: any[];
    gtag?: any;
  }
}

const VISITOR_KEY = "tijara_visitor_id";
const CONSENT_PREFIX = "tijara_consent.";
const CONSENT_POLICY_VERSION = "1";
const LIFECYCLE_EVENTS = new Set<CanonicalEvent>(["OrderCreated", "OrderConfirmed", "OrderShipped", "OrderDelivered", "Purchase"]);

const META_EVENT: Record<CanonicalEvent, string> = {
  PageView: "PageView",
  ViewContent: "ViewContent",
  AddToCart: "AddToCart",
  InitiateCheckout: "InitiateCheckout",
  AddPaymentInfo: "AddPaymentInfo",
  Lead: "Lead",
  OrderCreated: "OrderCreated",
  OrderConfirmed: "OrderConfirmed",
  OrderShipped: "OrderShipped",
  OrderDelivered: "OrderDelivered",
  Purchase: "Purchase",
};

const TIKTOK_EVENT: Record<CanonicalEvent, string> = {
  PageView: "PageView",
  ViewContent: "ViewContent",
  AddToCart: "AddToCart",
  InitiateCheckout: "InitiateCheckout",
  AddPaymentInfo: "AddPaymentInfo",
  Lead: "Lead",
  OrderCreated: "PlaceAnOrder",
  OrderConfirmed: "OrderConfirmed",
  OrderShipped: "OrderShipped",
  OrderDelivered: "OrderDelivered",
  Purchase: "CompletePayment",
};

const GA4_EVENT: Record<CanonicalEvent, string> = {
  PageView: "page_view",
  ViewContent: "view_item",
  AddToCart: "add_to_cart",
  InitiateCheckout: "begin_checkout",
  AddPaymentInfo: "add_payment_info",
  Lead: "generate_lead",
  OrderCreated: "order_created",
  OrderConfirmed: "order_confirmed",
  OrderShipped: "order_shipped",
  OrderDelivered: "order_delivered",
  Purchase: "purchase",
};

const fired = new Set<string>();
const readyProviders = new Set<string>();

function safeId(value: unknown): string {
  const text = String(value ?? "").trim();
  return /^[A-Za-z0-9_-]{2,64}$/.test(text) ? text : "";
}

function ga4Id(config: TrackingConfig): string {
  const raw = config.ga4?.measurement_id || config.ga4?.id || "";
  return /^G-[A-Za-z0-9]{4,32}$/.test(raw) ? raw : "";
}

function gtmId(config: TrackingConfig): string {
  const raw = config.gtm?.id || "";
  return /^GTM-[A-Za-z0-9]{4,20}$/.test(raw) ? raw : "";
}

function metaPixelId(config: TrackingConfig): string {
  return safeId(config.meta_pixel?.id);
}

function tiktokPixelId(config: TrackingConfig): string {
  return safeId(config.tiktok_pixel?.id);
}

export function hasTracking(config: TrackingConfig | null | undefined): boolean {
  if (!config) return false;
  return Boolean(ga4Id(config) || gtmId(config) || metaPixelId(config) || tiktokPixelId(config));
}

export function isConsentRequired(config: TrackingConfig | null | undefined): boolean {
  return config?.consent_required !== false;
}

export function getVisitorId(): string {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id || !/^[A-Za-z0-9_.-]{6,64}$/.test(id)) {
      const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      id = `v_${random}`;
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return "v_anonymous";
  }
}

export function readConsent(slug: string): (ConsentChoice & { policyVersion: string; updatedAt: string }) | null {
  try {
    const raw = localStorage.getItem(CONSENT_PREFIX + slug);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.analytics !== "boolean" || typeof parsed?.marketing !== "boolean") return null;
    if ((parsed.policyVersion || CONSENT_POLICY_VERSION) !== CONSENT_POLICY_VERSION) return null;
    return {
      analytics: parsed.analytics,
      marketing: parsed.marketing,
      policyVersion: parsed.policyVersion || CONSENT_POLICY_VERSION,
      updatedAt: parsed.updatedAt || "",
    };
  } catch {
    return null;
  }
}

export function effectiveConsent(slug: string, config: TrackingConfig | null | undefined): ConsentChoice | null {
  if (!isConsentRequired(config)) return { analytics: true, marketing: true };
  const saved = readConsent(slug);
  if (!saved) return null;
  return { analytics: saved.analytics, marketing: saved.marketing };
}

function ensureDataLayer() {
  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = function gtag() {
      // Google expects the Arguments object in the dataLayer.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
  }
  return window.dataLayer!;
}

function consentModePayload(choice: ConsentChoice) {
  return {
    ad_storage: choice.marketing ? "granted" : "denied",
    ad_user_data: choice.marketing ? "granted" : "denied",
    ad_personalization: choice.marketing ? "granted" : "denied",
    analytics_storage: choice.analytics ? "granted" : "denied",
    functionality_storage: "granted",
    security_storage: "granted",
  };
}

function loadScript(provider: string, id: string, src: string) {
  const selector = `script[data-tj-provider="${provider}"][data-id="${id}"]`;
  if (document.querySelector(selector)) return;
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  script.setAttribute("data-tj-provider", provider);
  script.setAttribute("data-id", id);
  document.head.appendChild(script);
}

function ensureGtag(choice: ConsentChoice) {
  ensureDataLayer();
  if (!readyProviders.has("gtag-consent")) {
    window.gtag("consent", "default", consentModePayload(choice));
    window.gtag("consent", "update", consentModePayload(choice));
    readyProviders.add("gtag-consent");
  } else {
    window.gtag("consent", "update", consentModePayload(choice));
  }
}

function loadGtm(id: string, choice: ConsentChoice) {
  ensureGtag(choice);
  const key = `gtm:${id}`;
  if (readyProviders.has(key)) return;
  readyProviders.add(key);
  ensureDataLayer().push({ "gtm.start": Date.now(), event: "gtm.js" });
  loadScript("gtm", id, `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`);
}

function loadGa4(id: string, choice: ConsentChoice) {
  ensureGtag(choice);
  const key = `ga4:${id}`;
  if (readyProviders.has(key)) return;
  readyProviders.add(key);
  window.gtag("js", new Date());
  window.gtag("config", id, { send_page_view: false });
  loadScript("ga4", id, `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`);
}

function ensureFbq() {
  if (window.fbq) return window.fbq;
  const n: any = function fbq(...args: any[]) {
    if (n.callMethod) n.callMethod.apply(n, args);
    else n.queue.push(args);
  };
  window.fbq = n;
  if (!window._fbq) window._fbq = n;
  n.push = n;
  n.loaded = true;
  n.version = "2.0";
  n.queue = [];
  return n;
}

function loadMeta(id: string) {
  const fbq = ensureFbq();
  const key = `meta:${id}`;
  if (readyProviders.has(key)) return;
  readyProviders.add(key);
  fbq("init", id);
  loadScript("meta_pixel", id, "https://connect.facebook.net/en_US/fbevents.js");
}

function ensureTtq() {
  if (window.ttq) return window.ttq;
  const queue: any[] = [];
  const loaded: Record<string, boolean> = {};
  const ttq: any = function ttq(...args: any[]) {
    queue.push(args);
  };
  ttq.queue = queue;
  ttq._i = {};
  ttq.load = function (id: string) {
    if (!id || loaded[id]) return;
    loaded[id] = true;
    ttq._i[id] = [];
    loadScript("tiktok_pixel", id, `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(id)}&lib=ttq`);
  };
  ttq.instance = function (id: string) {
    return {
      track: (event: string, data?: Record<string, unknown>, options?: Record<string, unknown>) => {
        ttq.load(id);
        queue.push(["track", event, data || {}, options || {}, id]);
      },
    };
  };
  window.ttq = ttq;
  return ttq;
}

function loadTikTok(id: string) {
  const ttq = ensureTtq();
  const key = `tiktok:${id}`;
  if (readyProviders.has(key)) return;
  readyProviders.add(key);
  ttq.load(id);
}

export function initTracking(slug: string, config: TrackingConfig | null | undefined) {
  if (!config || !hasTracking(config)) return;
  const choice = effectiveConsent(slug, config);
  if (!choice) return;
  if (choice.analytics) {
    const gtm = gtmId(config);
    if (gtm) loadGtm(gtm, choice);
    const ga4 = ga4Id(config);
    if (ga4) loadGa4(ga4, choice);
  }
  if (choice.marketing) {
    const meta = metaPixelId(config);
    if (meta) loadMeta(meta);
    const tiktok = tiktokPixelId(config);
    if (tiktok) loadTikTok(tiktok);
  }
}

async function postConsent(slug: string, choice: ConsentChoice) {
  try {
    await fetch(`/api/v1/storefront/${encodeURIComponent(slug)}/tracking/consent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        visitor_id: getVisitorId(),
        analytics: choice.analytics,
        marketing: choice.marketing,
        policy_version: CONSENT_POLICY_VERSION,
        source: "banner",
      }),
    });
  } catch {
    // Consent is still stored locally; the server copy is retried on next save.
  }
}

export function saveConsent(slug: string, config: TrackingConfig | null | undefined, choice: ConsentChoice) {
  try {
    localStorage.setItem(
      CONSENT_PREFIX + slug,
      JSON.stringify({
        analytics: Boolean(choice.analytics),
        marketing: Boolean(choice.marketing),
        policyVersion: CONSENT_POLICY_VERSION,
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // Storage may be unavailable in private mode; consent still applies for this page view.
  }
  void postConsent(slug, choice);
  if (config && hasTracking(config)) {
    const normalized = { analytics: Boolean(choice.analytics), marketing: Boolean(choice.marketing) };
    if (normalized.analytics) {
      const gtm = gtmId(config);
      if (gtm) loadGtm(gtm, normalized);
      const ga4 = ga4Id(config);
      if (ga4) loadGa4(ga4, normalized);
    }
    if (normalized.marketing) {
      const meta = metaPixelId(config);
      if (meta) loadMeta(meta);
      const tiktok = tiktokPixelId(config);
      if (tiktok) loadTikTok(tiktok);
    }
    // Always initialize consent mode state even when only one category is allowed.
    ensureGtag(normalized);
  }
}

function numberValue(params: TrackParams): number | undefined {
  if (params.value === undefined || params.value === null || params.value === "") return undefined;
  const n = Number(params.value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
}

function contentIds(params: TrackParams): string[] {
  const raw = Array.isArray(params.content_ids) ? params.content_ids : params.content_ids !== undefined ? [params.content_ids] : [];
  return raw.map((v) => String(v)).filter(Boolean).slice(0, 20);
}

function baseParams(params: TrackParams, pagePath: string) {
  const value = numberValue(params);
  const currency = (params.currency || "DZD").toString().toUpperCase().slice(0, 3);
  const ids = contentIds(params);
  const orderRef = params.order_number || params.order_id;
  const out: Record<string, unknown> = { currency };
  if (value !== undefined) out.value = value;
  if (ids.length) out.content_ids = ids;
  if (params.content_name) out.content_name = String(params.content_name).slice(0, 120);
  if (params.num_items) out.num_items = Number(params.num_items);
  if (orderRef !== undefined && orderRef !== null && orderRef !== "") out.order_id = String(orderRef);
  if (pagePath) out.page_path = pagePath;
  return out;
}

function metaParams(base: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  for (const key of ["value", "currency", "content_ids", "content_name", "num_items", "order_id"]) {
    if (base[key] !== undefined) data[key] = base[key];
  }
  if (data.content_ids) data.content_type = "product";
  return data;
}

function tiktokParams(base: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  if (base.value !== undefined) data.value = base.value;
  data.currency = base.currency;
  if (base.content_ids) {
    data.contents = (base.content_ids as string[]).map((id) => ({ content_id: id, content_type: "product", quantity: 1 }));
    data.content_type = "product";
  }
  if (base.content_name) data.description = base.content_name;
  if (base.order_id) data.order_id = base.order_id;
  return data;
}

function ga4Params(base: Record<string, unknown>) {
  const data: Record<string, unknown> = {};
  if (base.value !== undefined) data.value = base.value;
  data.currency = base.currency;
  if (base.order_id) data.transaction_id = base.order_id;
  if (base.content_ids) {
    data.items = (base.content_ids as string[]).map((id) => ({ item_id: id, quantity: 1 }));
  }
  if (base.content_name) data.item_name = base.content_name;
  if (base.page_path) data.page_path = base.page_path;
  return data;
}

function newEventId(slug: string, name: CanonicalEvent) {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${slug}-${name}-${random}`.slice(0, 120);
}

export function trackEvent(
  slug: string,
  config: TrackingConfig | null | undefined,
  name: CanonicalEvent,
  params: TrackParams = {},
  options: TrackOptions = {},
) {
  if (!config) return;
  const choice = effectiveConsent(slug, config);
  if (!choice) return;
  const eventId = (options.eventId || newEventId(slug, name)).slice(0, 120);
  const dedupeKey = `${slug}:${eventId}:${name}`;
  if (fired.has(dedupeKey)) return;
  fired.add(dedupeKey);
  const pagePath = options.pagePath || (typeof window !== "undefined" ? window.location.pathname : "");
  const base = baseParams(params, pagePath);
  if (choice.analytics) {
    const gtm = gtmId(config);
    if (gtm) {
      ensureDataLayer().push({ event: name, event_id: eventId, ...base });
    }
    const ga4 = ga4Id(config);
    if (ga4 && !LIFECYCLE_EVENTS.has(name)) {
      ensureGtag(choice);
      window.gtag("event", GA4_EVENT[name], { ...ga4Params(base), send_to: ga4, event_id: eventId });
    }
  }
  if (choice.marketing) {
    const meta = metaPixelId(config);
    if (meta) {
      const fbq = ensureFbq();
      fbq("trackSingle", meta, META_EVENT[name], metaParams(base), { eventID: eventId });
    }
    const tiktok = tiktokPixelId(config);
    if (tiktok) {
      const ttq = ensureTtq();
      ttq.instance(tiktok).track(TIKTOK_EVENT[name], tiktokParams(base), { event_id: eventId });
    }
  }
  if (options.relay) {
    void fetch(`/api/v1/storefront/${encodeURIComponent(slug)}/tracking/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_name: name,
        event_id: eventId,
        visitor_id: getVisitorId(),
        payload: { ...params, currency: (params.currency || "DZD").toString().toUpperCase().slice(0, 3) },
      }),
    }).catch(() => {});
  }
}
