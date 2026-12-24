import type { CSSProperties } from "react";

export type ThemeRadius = "sharp" | "sm" | "md" | "lg" | "xl";

export type ThemeConfig = {
  primary_color: string;
  cta_color: string;
  bg_color: string;
  text_color: string;
  font_family: string;
  radius: ThemeRadius;
  sticky_cta: boolean;
  header_footer: boolean;
  announcement_text: string;
};

export const DEFAULT_THEME: ThemeConfig = {
  primary_color: "#4338CA",
  cta_color: "#F97316",
  bg_color: "#FFFFFF",
  text_color: "#0F172A",
  font_family: "default",
  radius: "md",
  sticky_cta: true,
  header_footer: true,
  announcement_text: "توصيل لجميع الولايات | الدفع عند الاستلام",
};

export const THEME_FONTS: { id: string; label: string; stack: string }[] = [
  { id: "default", label: "خط النظام (سريع)", stack: '"Segoe UI", "Tahoma", "Noto Sans Arabic", system-ui, sans-serif' },
  { id: "cairo", label: "Cairo (عصري)", stack: '"Cairo", "Segoe UI", "Tahoma", sans-serif' },
  { id: "tajawal", label: "Tajawal (أنيق)", stack: '"Tajawal", "Cairo", "Segoe UI", sans-serif' },
  { id: "almarai", label: "Almarai (واضح)", stack: '"Almarai", "Tajawal", "Segoe UI", sans-serif' },
  { id: "ibm-plex", label: "IBM Plex Sans Arabic", stack: '"IBM Plex Sans Arabic", "Cairo", "Segoe UI", sans-serif' },
  { id: "noto-kufi", label: "Noto Kufi Arabic", stack: '"Noto Kufi Arabic", "Cairo", "Segoe UI", sans-serif' },
  { id: "amiri", label: "Amiri (كلاسيكي)", stack: '"Amiri", "Noto Naskh Arabic", Georgia, serif' },
  { id: "changa", label: "Changa (جريء)", stack: '"Changa", "Cairo", "Segoe UI", sans-serif' },
];

export const THEME_RADII: { id: ThemeRadius; label: string; px: number }[] = [
  { id: "sharp", label: "حاد (0px)", px: 0 },
  { id: "sm", label: "خفيف (8px)", px: 8 },
  { id: "md", label: "متوسط (14px)", px: 14 },
  { id: "lg", label: "دائري (20px)", px: 20 },
  { id: "xl", label: "كثير الدائرية (28px)", px: 28 },
];

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value.trim());
}

export function normalizeTheme(raw?: Partial<ThemeConfig> | Record<string, any> | null): ThemeConfig {
  const r = (raw || {}) as Record<string, any>;
  const radius = THEME_RADII.some((x) => x.id === r.radius) ? (r.radius as ThemeRadius) : DEFAULT_THEME.radius;
  const font = THEME_FONTS.some((x) => x.id === r.font_family) ? String(r.font_family) : DEFAULT_THEME.font_family;
  return {
    primary_color: isHexColor(r.primary_color) ? r.primary_color.trim() : DEFAULT_THEME.primary_color,
    cta_color: isHexColor(r.cta_color) ? r.cta_color.trim() : DEFAULT_THEME.cta_color,
    bg_color: isHexColor(r.bg_color) ? r.bg_color.trim() : DEFAULT_THEME.bg_color,
    text_color: isHexColor(r.text_color) ? r.text_color.trim() : DEFAULT_THEME.text_color,
    font_family: font,
    radius,
    sticky_cta: typeof r.sticky_cta === "boolean" ? r.sticky_cta : DEFAULT_THEME.sticky_cta,
    header_footer: typeof r.header_footer === "boolean" ? r.header_footer : DEFAULT_THEME.header_footer,
    announcement_text: typeof r.announcement_text === "string" ? r.announcement_text.slice(0, 120) : DEFAULT_THEME.announcement_text,
  };
}

export function radiusPx(radius: ThemeRadius): number {
  return THEME_RADII.find((r) => r.id === radius)?.px ?? 14;
}

export function fontStack(id: string): string {
  return THEME_FONTS.find((f) => f.id === id)?.stack ?? THEME_FONTS[0].stack;
}

export function themeStyle(theme: ThemeConfig): CSSProperties {
  const r = radiusPx(theme.radius);
  const font = fontStack(theme.font_family);
  return {
    ["--ftr-primary" as any]: theme.primary_color,
    ["--ftr-cta" as any]: theme.cta_color,
    ["--ftr-bg" as any]: theme.bg_color,
    ["--ftr-text" as any]: theme.text_color,
    ["--ftr-radius" as any]: `${r}px`,
    ["--ftr-radius-sm" as any]: `${Math.max(0, Math.round(r * 0.6))}px`,
    ["--ftr-font" as any]: font,
    fontFamily: font,
    color: theme.text_color,
    background: theme.bg_color,
  } as CSSProperties;
}

function scopeSelector(selector: string, scope: string): string {
  const sel = selector.trim();
  if (!sel) return scope;
  if (sel === ":root" || sel === "html" || sel === "body" || sel === "*") return scope;
  if (sel.startsWith(".funnel-scope")) return `${scope}${sel.slice(".funnel-scope".length)}`;
  if (sel.startsWith(scope)) return sel;
  return `${scope} ${sel}`;
}

/** Rewrites every selector in a stylesheet so it only applies inside `scope`. */
export function scopeCss(css: string | undefined, scope: string): string {
  const s = (css || "").trim();
  if (!s) return "";
  let i = 0;
  let out = "";

  function parseBlock(): void {
    let buf = "";
    while (i < s.length) {
      const ch = s[i];
      if (ch === "{") {
        const header = buf.trim();
        buf = "";
        i += 1;
        if (/^@(media|supports|container|layer)\b/i.test(header)) {
          out += `${header}{`;
          parseBlock();
          out += "}";
        } else if (/^@(keyframes|-webkit-keyframes|font-face|page)\b/i.test(header)) {
          const start = i;
          let depth = 1;
          while (i < s.length && depth > 0) {
            if (s[i] === "{") depth += 1;
            else if (s[i] === "}") depth -= 1;
            i += 1;
          }
          out += `${header}{${s.slice(start, i - 1)}}`;
        } else {
          const selectors = header.split(",").map((sel) => scopeSelector(sel, scope)).join(",");
          const start = i;
          let depth = 1;
          while (i < s.length && depth > 0) {
            if (s[i] === "{") depth += 1;
            else if (s[i] === "}") depth -= 1;
            i += 1;
          }
          out += `${selectors}{${s.slice(start, i - 1)}}`;
        }
      } else if (ch === "}") {
        i += 1;
        return;
      } else {
        buf += ch;
        i += 1;
      }
    }
  }

  parseBlock();
  return out;
}

export function relativeLuminance(hex: string): number {
  const h = isHexColor(hex) ? hex.trim() : "#000000";
  const full = h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(full.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Picks white or dark text so labels stay readable on any theme accent (WCAG 4.5:1). */
export function contrastText(bg: string, dark = "#0F172A"): string {
  const l = relativeLuminance(bg);
  const whiteContrast = 1.05 / (l + 0.05);
  const darkL = relativeLuminance(dark);
  const darkContrast = (Math.max(l, darkL) + 0.05) / (Math.min(l, darkL) + 0.05);
  return whiteContrast >= darkContrast ? "#FFFFFF" : dark;
}

export function formatDzd(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return `${n.toLocaleString("fr-DZ").replace(/\u202f|\u00a0/g, " ")} دج`;
}
