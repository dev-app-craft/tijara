export type TrackingConfig = {
  meta_pixel?: { id?: string };
  tiktok_pixel?: { id?: string };
  ga4?: { id?: string; measurement_id?: string };
};

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    ttq?: { track: (event: string, data?: Record<string, unknown>) => void; page?: () => void };
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

const loaded = new Set<string>();

function ensureScript(id: string, src: string, init: () => void) {
  if (loaded.has(id)) return;
  loaded.add(id);
  init();
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  s.dataset.tracking = id;
  document.head.appendChild(s);
}

export function loadTracking(config: TrackingConfig | null | undefined) {
  if (!config) return;
  const metaId = (config.meta_pixel?.id || "").trim();
  const tiktokId = (config.tiktok_pixel?.id || "").trim();
  const ga4Id = (config.ga4?.measurement_id || config.ga4?.id || "").trim();
  if (metaId) {
    ensureScript(`meta-${metaId}`, "https://connect.facebook.net/en_US/fbevents.js", () => {
      const fbq: any = function (...args: unknown[]) { (fbq.queue = fbq.queue || []).push(args); };
      window.fbq = fbq;
      fbq("init", metaId);
    });
  }
  if (tiktokId) {
    ensureScript(`tiktok-${tiktokId}`, `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(tiktokId)}&lib=ttq`, () => {
      const ttq: any = (window.ttq as any) || [];
      ttq.methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie", "holdConsent", "revokeConsent", "grantConsent"];
      ttq.setAndDefer = (target: any, method: string) => {
        target[method] = (...args: unknown[]) => target.push([method, ...args]);
      };
      for (const method of ttq.methods) ttq.setAndDefer(ttq, method);
      ttq._i = ttq._i || {};
      ttq._i[tiktokId] = [];
      ttq._t = ttq._t || {};
      ttq._t[tiktokId] = Date.now();
      ttq._o = ttq._o || {};
      ttq._o[tiktokId] = {};
      window.ttq = ttq;
    });
  }
  if (ga4Id) {
    ensureScript(`ga4-${ga4Id}`, `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`, () => {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function (...args: unknown[]) { window.dataLayer!.push(args); };
      window.gtag("js", new Date());
      window.gtag("config", ga4Id);
    });
  }
}

export function trackEvent(config: TrackingConfig | null | undefined, event: "PageView" | "ViewContent" | "Purchase" | "AddToCart", data: Record<string, unknown> = {}) {
  if (!config) return;
  if ((config.meta_pixel?.id || "").trim()) window.fbq?.("track", event, data);
  if ((config.tiktok_pixel?.id || "").trim()) window.ttq?.track(event, data);
  if ((config.ga4?.measurement_id || config.ga4?.id || "").trim()) window.gtag?.("event", event === "PageView" ? "page_view" : event.toLowerCase(), data);
}
