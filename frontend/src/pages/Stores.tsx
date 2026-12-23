import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Globe, LogOut, Moon, Plus, Store as StoreIcon, Sun } from "lucide-react";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import { Button, Card, EmptyState, Field, Modal, PageHeader, Spinner, useToast } from "../components/ui";
import Logo from "../components/Logo";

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
      const created = await api<{ id: number }>("/api/v1/stores", { method: "POST", json: { name, slug: slug || undefined } });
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

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner size={28} /></div>;

  return (
    <div className="min-h-screen">
      <header className="tj-glass sticky top-0 z-30 border-b" style={{ borderColor: "var(--tj-border)" }}>
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-4">
          <Logo variant="horizontal" className="h-9 w-auto" />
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
      <main className="mx-auto max-w-5xl px-4 py-8">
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
