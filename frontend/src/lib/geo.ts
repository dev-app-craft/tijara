import type { Locale } from "./i18n";

export type Wilaya = { code: string; name_ar: string; name_fr: string; name_en: string; phone_code?: string; region?: string };
export type Commune = { code: string; daira_code?: string; wilaya_code: string; name_ar: string; name_fr: string; name_en: string; post_code?: string };

let wilayaPromise: Promise<Wilaya[]> | null = null;
let communePromise: Promise<Commune[]> | null = null;
const byWilaya = new Map<string, Commune[]>();

export function loadWilayas(): Promise<Wilaya[]> {
  if (!wilayaPromise) {
    wilayaPromise = fetch("/geo/wilayas.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("geo"))))
      .catch((e) => {
        wilayaPromise = null;
        throw e;
      });
  }
  return wilayaPromise;
}

export function loadCommunes(): Promise<Commune[]> {
  if (!communePromise) {
    communePromise = fetch("/geo/communes.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("geo"))))
      .then((all: Commune[]) => {
        for (const c of all) {
          const list = byWilaya.get(c.wilaya_code) ?? [];
          list.push(c);
          byWilaya.set(c.wilaya_code, list);
        }
        return all;
      })
      .catch((e) => {
        communePromise = null;
        throw e;
      });
  }
  return communePromise;
}

export function communesOf(wilayaCode: string): Commune[] {
  return byWilaya.get(wilayaCode) ?? [];
}

export function wilayaName(code: string | null | undefined, locale: Locale, wilayas: Wilaya[]): string {
  if (!code) return "—";
  const w = wilayas.find((x) => x.code === code);
  if (!w) return code;
  return locale === "ar" ? w.name_ar : locale === "fr" ? w.name_fr || w.name_ar : w.name_en || w.name_fr || w.name_ar;
}

export function communeName(code: string | null | undefined, locale: Locale): string {
  if (!code) return "";
  const all = byWilaya.get(code.slice(0, 2)) ?? [];
  const c = all.find((x) => x.code === code || String(x.code) === String(code));
  if (!c) return code;
  return locale === "ar" ? c.name_ar : locale === "fr" ? c.name_fr || c.name_ar : c.name_en || c.name_fr || c.name_ar;
}
