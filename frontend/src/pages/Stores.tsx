import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Globe, LogOut, Moon, Plus, Store as StoreIcon, Sun } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import { loadWilayas, wilayaName, type Wilaya } from "../lib/geo";
import { Button, Card, EmptyState, Field, Modal, PageHeader, Spinner, useToast } from "../components/ui";
import Logo from "../components/Logo";

function BrandChip({ dark }: { dark: boolean }) {
  return (
    <span className={`inline-flex items-center rounded-xl ${dark ? "bg-white px-2.5 py-1.5" : ""}`}>
      <Logo variant="horizontal" className="h-8 w-auto" onLight label="Tijara.dz" />
    </span>
  );
}

function Onboarding({ onDone }: { onDone: (id: number) => void }) {
  const { t, locale } = useI18n();
  const { refresh } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [wilaya, setWilaya] = useState("");
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [loadingWilayas, setLoadingWilayas] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    loadWilayas()
      .then((list) => { if (alive) setWilayas(list); })
      .catch(() => { if (alive) setWilayas([]); })
      .finally(() => { if (alive) setLoadingWilayas(false); });
    return () => { alive = false; };
  }, []);

  const previewSlug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError("");
    try {
      const settings: Record<string, string> = {};
      if (wilaya) settings.default_wilaya = wilaya;
      const created = await api<{ id: number }>("/api/v1/stores", {
        method: "POST",
        json: {
          name: name.trim(),
          slug: previewSlug || undefined,
          currency: "DZD",
          settings,
        },
      });
      await refresh();
      onDone(created.id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  const steps = [
    t("stores.onboarding.stepStore"),
    t("stores.onboarding.stepDone"),
  ];

  return (
    <div className="tj-stagger grid min-h-[calc(100vh-8rem)] gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-stretch">
      <section className="relative hidden overflow-hidden rounded-3xl p-8 text-white lg:flex lg:flex-col lg:justify-between" style={{ background: "linear-gradient(135deg, #4338CA 0%, #4F46E5 55%, #0F172A 140%)" }}>
        <div aria-hidden="true" className="pointer-events-none absolute -end-20 -top-24 h-72 w-72 rounded-full" style={{ background: "radial-gradient(circle, rgba(255,255,255,0.18), transparent 65%)" }} />
        <div>
          <span className="inline-flex items-center rounded-lg bg-white px-2.5 py-1.5">
            <Logo variant="horizontal" className="h-7 w-auto" onLight label="Tijara.dz" />
          </span>
          <p className="mt-8 text-xs font-bold uppercase tracking-[0.18em]" style={{ color: "rgba(255,255,255,0.72)" }}>{t("stores.onboarding.badge")}</p>
          <h2 className="mt-2 max-w-sm text-3xl font-extrabold leading-tight">{t("stores.onboarding.asideTitle")}</h2>
        </div>
        <ul className="mt-10 space-y-4">
          {["stores.onboarding.aside1", "stores.onboarding.aside2", "stores.onboarding.aside3"].map((key) => (
            <li key={key} className="flex items-start gap-3 text-sm font-medium" style={{ color: "rgba(255,255,255,0.9)" }}>
              <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden="true" style={{ color: "#C7D2FE" }} />
              <span>{t(key)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="tj-card flex flex-col justify-center p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-1.5 text-xs font-bold" style={{ color: "var(--tj-text-muted)" }}>
          <span className="rounded-full px-2.5 py-1" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}>1 · {steps[0]}</span>
          <span aria-hidden="true">—</span>
          <span>2 · {steps[1]}</span>
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight" style={{ color: "var(--tj-text)" }}>{t("stores.onboarding.title")}</h1>
        <p className="mt-1.5 text-sm" style={{ color: "var(--tj-text-secondary)" }}>{t("stores.onboarding.subtitle")}</p>

        <form onSubmit={submit} className="mt-6 space-y-5">
          <Field label={t("stores.name")} htmlFor="ob-name" required>
            <input id="ob-name" className="tj-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("stores.onboarding.namePlaceholder")} required maxLength={150} autoComplete="organization" autoFocus />
          </Field>

          <Field label={t("stores.slug")} htmlFor="ob-slug" hint={t("stores.onboarding.slugHint")}>
            <input id="ob-slug" className="tj-input" dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} maxLength={80} placeholder="my-store" />
            <div className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2 text-xs" style={{ background: "var(--tj-canvas, var(--tj-bg))", border: "1px dashed var(--tj-border)" }}>
              <Globe size={13} aria-hidden="true" style={{ color: "var(--tj-text-muted)" }} />
              <span style={{ color: "var(--tj-text-muted)" }}>{t("stores.onboarding.slugPreview")}:</span>
              <code className="truncate font-mono" dir="ltr" style={{ color: "var(--tj-accent)" }}>/s/{previewSlug || "…"}</code>
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("stores.currency")} htmlFor="ob-currency" hint={t("stores.onboarding.currencyHint")}>
              <input id="ob-currency" className="tj-input" value="DZD" readOnly dir="ltr" style={{ background: "var(--tj-canvas, var(--tj-bg))", cursor: "default" }} />
            </Field>
            <Field label={t("stores.onboarding.wilayaLabel")} htmlFor="ob-wilaya" hint={t("stores.onboarding.wilayaHint")}>
              <select id="ob-wilaya" className="tj-select" value={wilaya} onChange={(e) => setWilaya(e.target.value)} disabled={loadingWilayas}>
                <option value="">{loadingWilayas ? "…" : t("stores.onboarding.wilayaPlaceholder")}</option>
                {wilayas.map((w) => {
                  const label = wilayaName(w.code, locale, wilayas);
                  return <option key={w.code} value={w.code}>{w.code} — {label}</option>;
                })}
              </select>
            </Field>
          </div>

          {error ? <p role="alert" className="rounded-lg px-3 py-2 text-sm font-medium" style={{ background: "color-mix(in srgb, var(--tj-danger) 10%, transparent)", color: "var(--tj-danger)" }}>{error}</p> : null}

          <Button type="submit" variant="primary" loading={creating} className="w-full !min-h-12" icon={StoreIcon}>
            {creating ? t("stores.onboarding.creating") : t("stores.onboarding.submit")}
          </Button>
        </form>
      </section>
    </div>
  );
}

export default function StoresPage() {
  const { stores, memberships, loading, refresh, logout, user } = useAuth();
  const { t, locale, setLocale } = useI18n();
  const { dark, toggle } = useTheme();
  const navigate = useNavigate();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState("");

  async function createStore(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError("");
    try {
      const created = await api<{ id: number }>("/api/v1/stores", { method: "POST", json: { name, slug: slug || undefined, currency: "DZD" } });
      await refresh();
      setOpen(false);
      toast.push("success", t("common.created"));
      navigate(`/app/stores/${created.id}/dashboard`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  const onboarding = !loading && stores.length === 0;

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner size={28} /></div>;

  return (
    <div className="min-h-screen">
      <header className="tj-glass sticky top-0 z-30 border-b" style={{ borderColor: "var(--tj-border)" }}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4">
          <BrandChip dark={dark} />
          <div className="flex items-center gap-2">
            <select className="tj-select !min-h-[38px] !w-auto !py-1.5 text-xs font-bold" aria-label={t("common.language")} value={locale} onChange={(e) => setLocale(e.target.value as "ar" | "fr" | "en")}>
              <option value="ar">العربية</option><option value="fr">Français</option><option value="en">English</option>
            </select>
            <button type="button" className="tj-icon-btn" onClick={toggle} aria-label={dark ? t("common.lightMode") : t("common.darkMode")}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
            <span className="hidden text-sm sm:inline" style={{ color: "var(--tj-text-secondary)" }}>{user?.email}</span>
            <button type="button" className="tj-icon-btn" onClick={() => void logout()} aria-label={t("common.logout")} title={t("common.logout")}><LogOut size={18} /></button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        {onboarding ? (
          <Onboarding onDone={(id) => { toast.push("success", t("common.created")); navigate(`/app/stores/${id}/dashboard`); }} />
        ) : (
          <>
            <PageHeader title={t("stores.title")} subtitle={t("stores.subtitle")} actions={<Button variant="primary" icon={Plus} onClick={() => { setOpen(true); setError(""); }}>{t("stores.new")}</Button>} />
            {stores.length === 0 ? (
              <Card padded={false}><EmptyState icon={StoreIcon} title={t("stores.empty")} action={<Button variant="primary" icon={Plus} onClick={() => setOpen(true)}>{t("stores.new")}</Button>} /></Card>
            ) : (
              <div className="tj-stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {stores.map((s) => {
                  const role = memberships.find((m) => m.merchant === s.merchant && m.store === null)?.role ?? memberships.find((m) => m.merchant === s.merchant)?.role ?? "member";
                  return (
                    <Link key={s.id} to={`/app/stores/${s.id}/dashboard`} className="tj-card tj-tap group flex flex-col gap-4 p-5 hover:-translate-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}><StoreIcon size={22} aria-hidden="true" /></span>
                        <span className="tj-badge tj-badge-info">{role}</span>
                      </div>
                      <div>
                        <h2 className="truncate text-lg font-bold" style={{ color: "var(--tj-text)" }}>{s.name}</h2>
                        <p className="truncate text-xs" style={{ color: "var(--tj-text-muted)" }}>{s.slug} · {s.currency}</p>
                      </div>
                      <span className="mt-auto inline-flex items-center gap-1.5 text-sm font-bold" style={{ color: "var(--tj-accent)" }}>
                        {t("stores.open")} <ArrowRight size={16} className="rtl:rotate-180" aria-hidden="true" />
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
            <p className="mt-8 flex items-center justify-center gap-1.5 text-xs" style={{ color: "var(--tj-text-muted)" }}><Globe size={12} aria-hidden="true" /> Tijara.dz</p>
          </>
        )}
      </main>

      <Modal open={open} onClose={() => setOpen(false)} title={t("stores.createTitle")} size="sm" footer={<><Button onClick={() => setOpen(false)}>{t("common.cancel")}</Button><Button variant="primary" loading={creating} onClick={(e) => void createStore(e as unknown as FormEvent)}>{t("common.create")}</Button></>}>
        <form onSubmit={createStore} className="space-y-4" id="store-form">
          <Field label={t("stores.name")} htmlFor="st-name" required>
            <input id="st-name" className="tj-input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={150} />
          </Field>
          <Field label={t("stores.slug")} htmlFor="st-slug" hint="a-z, 0-9, hyphens (optional)">
            <input id="st-slug" className="tj-input" dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value)} maxLength={80} pattern="[a-z0-9-]*" />
          </Field>
          {error ? <p role="alert" className="text-sm font-medium" style={{ color: "var(--tj-danger)" }}>{error}</p> : null}
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>
    </div>
  );
}
