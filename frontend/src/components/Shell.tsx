import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  BarChart3, ChevronDown, ExternalLink, Globe, LayoutDashboard, LayoutTemplate, LogOut, Menu, Moon, Package, RotateCcw, Settings, ShoppingCart, Store as StoreIcon, Sun, Truck, Users, Warehouse, Webhook, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth, type Store } from "../lib/auth";
import { useI18n, LOCALES, type Locale } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import { can } from "../lib/permissions";
import { useAsync } from "../lib/hooks";
import { Spinner } from "./ui";
import Logo from "./Logo";

type StoreCtxValue = {
  storeId: number;
  store: Store | null;
  role: string;
  can: (perm: string) => boolean;
  reloadStore: () => void;
};
const StoreCtx = createContext<StoreCtxValue | null>(null);

export function useStore() {
  const ctx = useContext(StoreCtx);
  if (!ctx) throw new Error("useStore outside shell");
  return ctx;
}

type NavItem = { to: string; key: string; icon: LucideIcon; perm: string };

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "nav.group.overview",
    items: [
      { to: "dashboard", key: "nav.dashboard", icon: LayoutDashboard, perm: "store.read" },
    ],
  },
  {
    group: "nav.group.operations",
    items: [
      { to: "orders", key: "nav.orders", icon: ShoppingCart, perm: "orders.read" },
      { to: "products", key: "nav.products", icon: Package, perm: "catalog.read" },
      { to: "inventory", key: "nav.inventory", icon: Warehouse, perm: "inventory.read" },
      { to: "studio", key: "nav.studio", icon: LayoutTemplate, perm: "funnels.read" },
      { to: "shipping", key: "nav.shipping", icon: Truck, perm: "shipping.read" },
      { to: "returns", key: "nav.returns", icon: RotateCcw, perm: "returns.read" },
    ],
  },
  {
    group: "nav.group.growth",
    items: [
      { to: "crm", key: "nav.crm", icon: Users, perm: "customers.read" },
      { to: "finance", key: "nav.finance", icon: BarChart3, perm: "finance.read" },
      { to: "integrations", key: "nav.integrations", icon: Webhook, perm: "webhooks.read" },
    ],
  },
  {
    group: "nav.group.system",
    items: [
      { to: "settings", key: "nav.settings", icon: Settings, perm: "store.read" },
    ],
  },
];

function BrandBlock({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/app" className="flex items-center gap-2.5 rounded-xl px-1 py-1" aria-label="Tijara.dz">
      {compact ? <Logo variant="horizontal" className="h-8 w-auto" /> : <><Logo variant="mark" className="h-9" /><span className="flex flex-col leading-tight"><span className="text-[15px] font-extrabold tracking-tight" style={{ color: "var(--tj-text)" }}>Tijara<span style={{ color: "var(--tj-accent)" }}>.dz</span></span></span></>}
    </Link>
  );
}

function LanguageMenu() {
  const { locale, setLocale, t } = useI18n();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);
  const current = LOCALES.find((l) => l.code === locale)!;
  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="tj-icon-btn gap-1 !px-2" aria-label={t("common.language")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Globe size={18} aria-hidden="true" />
        <span className="hidden text-xs font-bold sm:inline">{current.code.toUpperCase()}</span>
      </button>
      {open ? (
        <div role="menu" className="tj-card absolute end-0 top-12 z-40 w-40 overflow-hidden p-1" style={{ boxShadow: "var(--tj-shadow-pop)" }}>
          {LOCALES.map((l) => (
            <button key={l.code} type="button" role="menuitemradio" aria-checked={l.code === locale} onClick={() => { setLocale(l.code as Locale); setOpen(false); }} className="tj-tap flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold" style={{ background: l.code === locale ? "var(--tj-accent-soft)" : "transparent", color: l.code === locale ? "var(--tj-accent)" : "var(--tj-text)" }}>
              <span>{l.native}</span>
              <span className="text-[10px] uppercase" style={{ color: "var(--tj-text-muted)" }}>{l.dir}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);
  const initials = (user?.full_name || user?.email || "?").trim().slice(0, 1).toUpperCase();
  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label={t("common.profile")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-[40px] items-center gap-2 rounded-xl border px-1.5 py-1" style={{ borderColor: "var(--tj-border)", background: "var(--tj-card)" }}>
        <span className="flex h-8 w-8 items-center justify-center rounded-lg text-sm font-extrabold" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}>{initials}</span>
        <span className="hidden max-w-[140px] truncate text-sm font-semibold md:block" style={{ color: "var(--tj-text)" }}>{user?.full_name || user?.email}</span>
        <ChevronDown size={16} style={{ color: "var(--tj-text-muted)" }} aria-hidden="true" />
      </button>
      {open ? (
        <div role="menu" className="tj-card absolute end-0 top-12 z-40 w-64 overflow-hidden p-2" style={{ boxShadow: "var(--tj-shadow-pop)" }}>
          <div className="border-b px-2 pb-2" style={{ borderColor: "var(--tj-border)" }}>
            <p className="truncate text-sm font-bold" style={{ color: "var(--tj-text)" }}>{user?.full_name || t("common.profile")}</p>
            <p className="truncate text-xs" style={{ color: "var(--tj-text-secondary)" }}>{user?.email}</p>
          </div>
          <button type="button" role="menuitem" className="tj-btn tj-btn-ghost mt-2 w-full !justify-start" onClick={async () => { await logout(); navigate("/"); }}>
            <LogOut size={16} aria-hidden="true" /> {t("common.logout")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function SidebarContent({ storeId, store, role, onNavigate }: { storeId: number; store: Store | null; role: string; onNavigate?: () => void }) {
  const { t } = useI18n();
  const base = `/app/stores/${storeId}/`;
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <BrandBlock />
      </div>
      <div className="mx-3 mb-2 rounded-xl px-3 py-2.5" style={{ background: "var(--tj-accent-soft)" }}>
        <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--tj-accent)" }}>{t("stores.role")} · {role}</p>
        <p className="truncate text-sm font-bold" style={{ color: "var(--tj-text)" }}>{store?.name ?? `#${storeId}`}</p>
      </div>
      <nav aria-label="Main" className="tj-scroll flex-1 overflow-y-auto px-3 pb-4">
        {NAV.map((group) => {
          const items = group.items.filter((i) => can(role, i.perm));
          if (items.length === 0) return null;
          return (
            <div key={group.group} className="mt-4 first:mt-1">
              <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--tj-text-muted)" }}>{t(group.group)}</p>
              <ul className="space-y-0.5">
                {items.map((item) => (
                  <li key={item.to}>
                    <NavLink to={base + item.to} onClick={onNavigate} className={({ isActive }) => `tj-tap flex min-h-[42px] items-center gap-2.5 rounded-xl px-3 text-sm font-semibold ${isActive ? "" : "hover:opacity-100"}`} style={({ isActive }) => ({ background: isActive ? "var(--tj-accent-soft)" : "transparent", color: isActive ? "var(--tj-accent)" : "var(--tj-text-secondary)" })}>
                      {({ isActive }) => (
                        <>
                          <item.icon size={18} aria-hidden="true" strokeWidth={isActive ? 2.4 : 2} />
                          <span className="truncate">{t(item.key)}</span>
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      {store?.slug ? (
        <div className="border-t p-3" style={{ borderColor: "var(--tj-border)" }}>
          <a href={`/s/${store.slug}`} target="_blank" rel="noreferrer" className="tj-btn tj-btn-ghost w-full !justify-between">
            <span className="flex items-center gap-2"><StoreIcon size={16} aria-hidden="true" /> {t("nav.storefront")}</span>
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>
      ) : null}
    </div>
  );
}

export default function Shell() {
  const params = useParams();
  const storeId = Number(params.storeId);
  const { stores, memberships, user } = useAuth();
  const { t, dir } = useI18n();
  const { dark, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);

  const storeRes = useAsync(() => (Number.isFinite(storeId) && storeId > 0 ? import("../lib/api").then((m) => m.api<Store>(`/api/v1/stores/${storeId}`)) : Promise.reject(new Error("invalid"))), [storeId]);
  const store = storeRes.data;
  const role = useMemo(() => {
    const scoped = memberships.find((m) => m.store === storeId);
    const merchantWide = store ? memberships.find((m) => m.store === null && m.merchant === store.merchant) : undefined;
    const fallback = memberships.find((m) => m.store === null) ?? memberships[0];
    return scoped?.role ?? merchantWide?.role ?? fallback?.role ?? "viewer";
  }, [memberships, storeId, store]);

  useEffect(() => setDrawer(false), [location.pathname]);

  const switchStore = useCallback((id: number) => {
    const section = location.pathname.split("/")[4] || "dashboard";
    navigate(`/app/stores/${id}/${section}`);
  }, [location.pathname, navigate]);

  const ctx = useMemo<StoreCtxValue>(() => ({ storeId, store, role, can: (p) => can(role, p), reloadStore: storeRes.reload }), [storeId, store, role, storeRes.reload]);

  return (
    <StoreCtx.Provider value={ctx}>
      <a href="#tj-main" className="tj-sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:px-3 focus:py-2" style={{ background: "var(--tj-accent)", color: "var(--tj-on-accent)" }}>{t("common.overview")}</a>
      <div className="flex min-h-screen">
        {/* Desktop sidebar */}
        <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 border-e lg:block" style={{ background: "var(--tj-sidebar)", borderColor: "var(--tj-border)" }}>
          <SidebarContent storeId={storeId} store={store} role={role} />
        </aside>

        {/* Mobile drawer */}
        {drawer ? (
          <div className="fixed inset-0 z-50 bg-black/45 lg:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) setDrawer(false); }}>
            <div role="dialog" aria-modal="true" aria-label={t("common.selectStore")} className="tj-drawer h-full w-[280px] max-w-[85vw]" style={{ background: "var(--tj-sidebar)", boxShadow: "var(--tj-shadow-ambient)" }}>
              <button type="button" className="tj-icon-btn absolute end-3 top-3 z-10" aria-label={t("common.close")} onClick={() => setDrawer(false)}><X size={18} /></button>
              <SidebarContent storeId={storeId} store={store} role={role} onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="tj-glass sticky top-0 z-40 border-b" style={{ borderColor: "var(--tj-border)" }}>
            <div className="flex h-16 items-center gap-2 px-3 sm:px-5">
              <button type="button" className="tj-icon-btn lg:hidden" aria-label={t("common.selectStore")} onClick={() => setDrawer(true)}><Menu size={20} /></button>
              <div className="lg:hidden"><Logo variant="mark" className="h-8" /></div>
              <div className="min-w-0 flex-1">
                {stores.length > 1 ? (
                  <label className="inline-flex max-w-full items-center gap-2">
                    <span className="tj-sr-only">{t("common.selectStore")}</span>
                    <select className="tj-select !min-h-[38px] !w-auto max-w-[52vw] !py-1.5 text-sm font-semibold" value={storeId} onChange={(e) => switchStore(Number(e.target.value))} aria-label={t("common.selectStore")}>
                      {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                ) : (
                  <span className="hidden truncate text-sm font-semibold sm:block" style={{ color: "var(--tj-text-secondary)" }}>{store?.name ?? user?.email}</span>
                )}
              </div>
              <LanguageMenu />
              <button type="button" className="tj-icon-btn" onClick={toggle} aria-label={dark ? t("common.lightMode") : t("common.darkMode")} title={dark ? t("common.lightMode") : t("common.darkMode")}>
                {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
              </button>
              <UserMenu />
            </div>
          </header>
          <main id="tj-main" className="mx-auto w-full max-w-[1400px] flex-1 px-3 pb-24 pt-5 sm:px-6 sm:pt-7 lg:pb-7" dir={dir}>
            {storeRes.error && !store && Number.isFinite(storeId) ? (
              <div className="tj-card p-6 text-sm" role="alert" style={{ color: "var(--tj-danger)" }}>{storeRes.error}</div>
            ) : storeRes.loading && !store ? (
              <div className="flex items-center gap-2 p-6 text-sm" style={{ color: "var(--tj-text-secondary)" }}><Spinner /> {t("common.loading")}</div>
            ) : (
              <Outlet />
            )}
          </main>
          <footer className="border-t px-5 py-4 text-xs" style={{ borderColor: "var(--tj-border)", color: "var(--tj-text-muted)" }}>
            <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-2">
              <span>Tijara.dz — {t("brand.tagline")}</span>
            </div>
          </footer>
        </div>
      </div>
      <nav aria-label={t("common.navigation")} className="tj-glass fixed inset-x-0 bottom-0 z-40 border-t lg:hidden" style={{ borderColor: "var(--tj-border)", paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="grid grid-cols-5">
          {([
            { to: "dashboard", key: "nav.dashboard", icon: LayoutDashboard, perm: "store.read" },
            { to: "orders", key: "nav.orders", icon: ShoppingCart, perm: "orders.read" },
            { to: "products", key: "nav.products", icon: Package, perm: "catalog.read" },
            { to: "finance", key: "nav.finance", icon: BarChart3, perm: "finance.read" },
          ] as NavItem[]).filter((it) => can(role, it.perm)).map((it) => {
            const Icon = it.icon;
            return (
              <NavLink key={it.to} to={`/app/stores/${storeId}/${it.to}`} className="flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold" style={({ isActive }) => ({ color: isActive ? "var(--tj-accent)" : "var(--tj-text-secondary)" })}>
                {({ isActive }) => <><span className="rounded-xl px-3 py-1" style={{ background: isActive ? "var(--tj-accent-soft)" : "transparent" }}><Icon size={20} aria-hidden="true" /></span><span>{t(it.key)}</span></>}
              </NavLink>
            );
          })}
          <button type="button" onClick={() => setDrawer(true)} className="flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold" style={{ color: "var(--tj-text-secondary)" }} aria-label={t("common.menu")}>
            <span className="rounded-xl px-3 py-1"><Menu size={20} aria-hidden="true" /></span>
            <span>{t("common.more")}</span>
          </button>
        </div>
      </nav>
    </StoreCtx.Provider>
  );
}
