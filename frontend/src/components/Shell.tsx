import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  BarChart3, Check, ChevronDown, Clock3, Copy, ExternalLink, Globe, LayoutDashboard, LayoutTemplate, LogOut, Menu, Moon, Package, PanelLeftClose, PanelLeftOpen, RotateCcw, Settings, ShieldCheck, ShoppingCart, Store as StoreIcon, Sun, Truck, Users, Webhook, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAuth, type Store } from "../lib/auth";
import { useI18n, LOCALES, type Locale } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import { can } from "../lib/permissions";
import { useAsync } from "../lib/hooks";
import { Spinner, useToast } from "./ui";
import Logo from "./Logo";
import { GlobalSearch, NotificationsMenu } from "./TopbarTools";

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
type NavLeaf = { key: string; perm: string; to?: string; soon?: boolean };
type NavEntry = { id: string; key: string; icon: LucideIcon; perm: string; to?: string; children?: NavLeaf[]; dividerAfter?: boolean };

const NAV_ENTRIES: NavEntry[] = [
  { id: "dashboard", key: "nav.group.dashboard", icon: LayoutDashboard, perm: "store.read", to: "dashboard" },
  {
    id: "orders",
    key: "nav.group.orders",
    icon: ShoppingCart,
    perm: "orders.read",
    children: [
      { key: "nav.orders.all", perm: "orders.read", to: "orders" },
      { key: "nav.orders.abandoned", perm: "orders.read", soon: true },
      { key: "nav.orders.noisy", perm: "orders.read", soon: true },
      { key: "nav.orders.archived", perm: "orders.read", soon: true },
      { key: "nav.orders.trash", perm: "orders.read", soon: true },
      { key: "nav.orders.stats", perm: "orders.read", soon: true },
      { key: "nav.orders.events", perm: "orders.read", soon: true },
    ],
  },
  {
    id: "products",
    key: "nav.group.products",
    icon: Package,
    perm: "catalog.read",
    children: [
      { key: "nav.products.list", perm: "catalog.read", to: "products" },
      { key: "nav.inventory", perm: "inventory.read", to: "inventory" },
      { key: "nav.products.categories", perm: "catalog.read", soon: true },
      { key: "nav.products.stats", perm: "catalog.read", soon: true },
      { key: "nav.products.coupons", perm: "catalog.read", soon: true },
      { key: "nav.products.orderForm", perm: "catalog.read", soon: true },
    ],
  },
  { id: "studio", key: "nav.group.studio", icon: LayoutTemplate, perm: "funnels.read", to: "studio" },
  { id: "shipping", key: "nav.group.shipping", icon: Truck, perm: "shipping.read", to: "shipping", dividerAfter: true },
  { id: "returns", key: "nav.group.returns", icon: RotateCcw, perm: "returns.read", to: "returns" },
  { id: "crm", key: "nav.group.crm", icon: Users, perm: "customers.read", to: "crm" },
  { id: "finance", key: "nav.group.finance", icon: BarChart3, perm: "finance.read", to: "finance", dividerAfter: true },
  { id: "integrations", key: "nav.group.integrations", icon: Webhook, perm: "webhooks.read", to: "integrations" },
  { id: "settings", key: "nav.group.settings", icon: Settings, perm: "store.read", to: "settings" },
];

const SIDEBAR_COLLAPSED_KEY = "tj.sidebarCollapsed";
const SIDEBAR_GROUPS_KEY = "tj.sidebarGroups";

function readOpenGroups(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function BrandBlock({ variant = "horizontal" }: { variant?: "horizontal" | "mark" }) {
  const { dark } = useTheme();
  return (
    <Link to="/app" className="flex items-center rounded-xl py-1" aria-label="Tijara.dz">
      <span className={`flex items-center justify-center rounded-xl ${dark ? "bg-white px-2 py-1.5" : ""}`}>
        <Logo variant={variant} className={variant === "horizontal" ? "h-7 w-auto" : "h-8"} onLight label="Tijara.dz" />
      </span>
    </Link>
  );
}

function StoreSwitcher({
  stores, store, storeId, role, collapsed, onExpand,
}: {
  stores: Store[]; store: Store | null; storeId: number; role: string; collapsed: boolean; onExpand: () => void;
}) {
  const { t } = useI18n();
  const { push } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const section = location.pathname.split("/")[4] || "dashboard";
  const storeSlug = store?.slug ?? "";
  const storeUrl = storeSlug ? `${window.location.origin}/s/${storeSlug}` : "";
  const switchTo = (id: number) => {
    localStorage.setItem("tj.activeStore", String(id));
    setOpen(false);
    if (id !== storeId) navigate(`/app/stores/${id}/${section}`);
  };
  const copyLink = async () => {
    if (!storeUrl) return;
    try {
      await navigator.clipboard.writeText(storeUrl);
      push("success", t("nav.storeLinkCopied"));
    } catch {
      push("error", t("common.copyFailed"));
    }
  };

  return (
    <div ref={ref} className="relative mx-3 mb-2">
      <button
        type="button"
        className="tj-tap flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start"
        style={{ background: "var(--tj-accent-soft)", border: "1px solid color-mix(in srgb, var(--tj-accent) 18%, transparent)" }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("nav.switchStore")}
        title={collapsed ? (store?.name ?? t("nav.switchStore")) : undefined}
        onClick={() => { if (collapsed) onExpand(); setOpen((v) => !v); }}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--tj-card)", color: "var(--tj-accent)" }}>
          <StoreIcon size={16} aria-hidden="true" />
        </span>
        {collapsed ? null : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold" style={{ color: "var(--tj-text)" }}>{store?.name ?? `#${storeId}`}</span>
              <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--tj-accent)" }}>{t("stores.role")} · {role}</span>
            </span>
            <ChevronDown size={15} aria-hidden="true" style={{ color: "var(--tj-text-muted)", transform: open ? "rotate(180deg)" : undefined, transition: "transform 160ms" }} />
          </>
        )}
      </button>
      {!collapsed && storeUrl ? (
        <div className="mt-1.5 flex items-center gap-1.5">
          <a href={`/s/${storeSlug}`} target="_blank" rel="noreferrer" className="tj-tap flex min-h-[34px] min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold" style={{ color: "var(--tj-text-secondary)", border: "1px solid var(--tj-border)" }} title={t("nav.openStorefront")}>
            <ExternalLink size={14} aria-hidden="true" />
            <span className="truncate" dir="ltr">/s/{storeSlug}</span>
          </a>
          <button type="button" className="tj-icon-btn !h-8 !w-8 !min-h-8" onClick={copyLink} aria-label={t("nav.copyStoreLink")} title={t("nav.copyStoreLink")}>
            <Copy size={14} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {open ? (
        <div role="menu" className="tj-card absolute start-0 top-[calc(100%+6px)] z-50 w-64 overflow-hidden p-1.5" style={{ boxShadow: "var(--tj-shadow-pop)", background: "var(--tj-card)" }}>
          <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: "var(--tj-text-muted)" }}>{t("nav.switchStore")}</p>
          <div className="max-h-56 overflow-y-auto tj-scroll">
            {stores.map((s) => (
              <button key={s.id} type="button" role="menuitemradio" aria-checked={s.id === storeId} onClick={() => switchTo(s.id)} className="tj-tap flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm font-semibold" style={{ background: s.id === storeId ? "var(--tj-accent-soft)" : "transparent", color: s.id === storeId ? "var(--tj-accent)" : "var(--tj-text)" }}>
                <StoreIcon size={15} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                {s.id === storeId ? <Check size={15} aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
          <div className="my-1 border-t" style={{ borderColor: "var(--tj-border)" }} />
          <Link to="/app/stores" role="menuitem" onClick={() => setOpen(false)} className="tj-tap flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-semibold" style={{ color: "var(--tj-text-secondary)" }}>
            <StoreIcon size={15} aria-hidden="true" /> {t("nav.manageStores")}
          </Link>
          {storeUrl ? (
            <>
              <a href={`/s/${storeSlug}`} target="_blank" rel="noreferrer" role="menuitem" onClick={() => setOpen(false)} className="tj-tap flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-semibold" style={{ color: "var(--tj-text-secondary)" }}>
                <ExternalLink size={15} aria-hidden="true" /> {t("nav.openStorefront")}
              </a>
              <button type="button" role="menuitem" onClick={copyLink} className="tj-tap flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-sm font-semibold" style={{ color: "var(--tj-text-secondary)" }}>
                <Copy size={15} aria-hidden="true" /> {t("nav.copyStoreLink")}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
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
          {user?.is_superuser ? (
            <button type="button" role="menuitem" className="tj-btn tj-btn-ghost mt-2 w-full !justify-start" onClick={() => { setOpen(false); navigate("/owner-console"); }}>
              <ShieldCheck size={16} aria-hidden="true" /> {t("owner.title")}
            </button>
          ) : null}
          <button type="button" role="menuitem" className="tj-btn tj-btn-ghost mt-2 w-full !justify-start" onClick={async () => { await logout(); navigate("/"); }}>
            <LogOut size={16} aria-hidden="true" /> {t("common.logout")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function MobilePrefs({ onNavigate }: { onNavigate: () => void }) {
  const { locale, setLocale, t } = useI18n();
  const { dark, toggle } = useTheme();
  return (
    <div className="border-t px-3 py-2.5 lg:hidden" style={{ borderColor: "var(--tj-border)" }}>
      <div className="flex items-center justify-between gap-2">
        <div role="group" aria-label={t("common.language")} className="flex items-center gap-1">
          {LOCALES.map((l) => (
            <button
              key={l.code}
              type="button"
              aria-pressed={l.code === locale}
              onClick={() => { setLocale(l.code as Locale); onNavigate(); }}
              className="tj-tap min-h-[36px] rounded-lg px-2.5 text-xs font-bold"
              style={{ background: l.code === locale ? "var(--tj-accent-soft)" : "transparent", color: l.code === locale ? "var(--tj-accent)" : "var(--tj-text-secondary)" }}
            >
              {l.code.toUpperCase()}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={toggle}
          className="tj-tap inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold"
          style={{ color: "var(--tj-text-secondary)" }}
          aria-label={dark ? t("common.lightMode") : t("common.darkMode")}
        >
          {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
          <span>{dark ? t("common.lightMode") : t("common.darkMode")}</span>
        </button>
      </div>
    </div>
  );
}

function SidebarContent({
  storeId, store, stores, role, collapsed = false, onToggleCollapse, onExpand, onNavigate,
}: {
  storeId: number; store: Store | null; stores: Store[]; role: string; collapsed?: boolean;
  onToggleCollapse?: () => void; onExpand?: () => void; onNavigate?: () => void;
}) {
  const { t, dir } = useI18n();
  const location = useLocation();
  const base = `/app/stores/${storeId}/`;
  const [openGroups, setOpenGroups] = useState<string[]>(() => readOpenGroups());

  const isActive = (to: string) => location.pathname === base + to || location.pathname.startsWith(`${base}${to}/`);
  const activeGroup = NAV_ENTRIES.find((e) => e.children?.some((c) => c.to && isActive(c.to)))?.id;

  useEffect(() => {
    if (!activeGroup) return;
    setOpenGroups((prev) => (prev.includes(activeGroup) ? prev : [...prev, activeGroup]));
  }, [activeGroup]);

  useEffect(() => {
    localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(openGroups));
  }, [openGroups]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const expand = () => {
    if (collapsed && onExpand) onExpand();
  };

  return (
    <div className="flex h-full min-w-0 flex-col overflow-x-hidden">
      <div className={`flex items-center pb-2 pt-4 ${collapsed ? "justify-center px-2" : "justify-between px-4"}`}>
        <BrandBlock variant={collapsed ? "mark" : "horizontal"} />
      </div>
      <StoreSwitcher stores={stores} store={store} storeId={storeId} role={role} collapsed={collapsed} onExpand={() => expand()} />
      <nav aria-label="Main" className="tj-scroll min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-3" data-dir={dir}>
        <ul className="space-y-0.5">
          {NAV_ENTRIES.map((entry) => {
            const children = entry.children?.filter((c) => can(role, c.perm)) ?? [];
            const visible = entry.children ? children.length > 0 || can(role, entry.perm) : can(role, entry.perm);
            if (!visible) return null;

            if (!entry.children) {
              const to = base + (entry.to ?? entry.id);
              const active = isActive(entry.to ?? entry.id);
              return (
                <li key={entry.id}>
                  <NavLink
                    to={to}
                    end
                    onClick={onNavigate}
                    title={collapsed ? t(entry.key) : undefined}
                    aria-label={collapsed ? t(entry.key) : undefined}
                    className={`tj-tap flex min-h-[40px] items-center rounded-xl text-sm font-semibold ${collapsed ? "justify-center px-0" : "gap-2.5 px-3"}`}
                    style={{ background: active ? "var(--tj-accent-soft)" : "transparent", color: active ? "var(--tj-accent)" : "var(--tj-text-secondary)" }}
                  >
                    <entry.icon size={18} aria-hidden="true" strokeWidth={active ? 2.4 : 2} />
                    {collapsed ? null : <span className="truncate">{t(entry.key)}</span>}
                  </NavLink>
                </li>
              );
            }

            const groupActive = entry.children.some((c) => c.to && isActive(c.to));
            const expanded = openGroups.includes(entry.id);
            return (
              <li key={entry.id} className={entry.dividerAfter ? "pb-1.5" : undefined}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={`tj-nav-${entry.id}`}
                  title={collapsed ? t(entry.key) : undefined}
                  aria-label={t(entry.key)}
                  onClick={() => { expand(); if (!expanded) toggleGroup(entry.id); }}
                  className={`tj-tap flex min-h-[40px] w-full items-center rounded-xl text-sm font-semibold ${collapsed ? "justify-center px-0" : "gap-2.5 px-3"}`}
                  style={{ background: groupActive && (!expanded || collapsed) ? "var(--tj-accent-soft)" : "transparent", color: groupActive ? "var(--tj-accent)" : "var(--tj-text-secondary)" }}
                >
                  <entry.icon size={18} aria-hidden="true" strokeWidth={groupActive ? 2.4 : 2} />
                  {collapsed ? null : (
                    <>
                      <span className="min-w-0 flex-1 truncate text-start">{t(entry.key)}</span>
                      <ChevronDown size={15} aria-hidden="true" style={{ color: "var(--tj-text-muted)", transform: expanded ? undefined : dir === "rtl" ? "rotate(90deg)" : "rotate(-90deg)", transition: "transform 160ms" }} />
                    </>
                  )}
                </button>
                {!collapsed && expanded ? (
                  <ul id={`tj-nav-${entry.id}`} className="relative ms-[21px] mt-0.5 min-w-0 space-y-0.5 border-s ps-2.5" style={{ borderColor: "var(--tj-border)" }}>
                    {children.map((child) => {
                      const childActive = child.to ? isActive(child.to) : false;
                      if (child.soon || !child.to) {
                        return (
                          <li key={child.key}>
                            <div aria-disabled="true" className="flex min-h-[36px] cursor-not-allowed items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium" style={{ color: "var(--tj-text-muted)", opacity: 0.72 }}>
                              <Clock3 size={14} aria-hidden="true" />
                              <span className="min-w-0 flex-1 truncate">{t(child.key)}</span>
                              <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[9px] font-bold" style={{ background: "color-mix(in srgb, var(--tj-text-muted) 14%, transparent)", color: "var(--tj-text-muted)" }}>{t("nav.comingSoon")}</span>
                            </div>
                          </li>
                        );
                      }
                      return (
                        <li key={child.key}>
                          <NavLink
                            to={base + child.to}
                            end
                            onClick={onNavigate}
                            className="tj-tap flex min-h-[36px] items-center gap-2 rounded-lg px-2.5 text-[13px] font-semibold"
                            style={{ background: childActive ? "var(--tj-accent-soft)" : "transparent", color: childActive ? "var(--tj-accent)" : "var(--tj-text-secondary)" }}
                          >
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: childActive ? "var(--tj-accent)" : "var(--tj-text-muted)", opacity: childActive ? 1 : 0.55 }} aria-hidden="true" />
                            <span className="truncate">{t(child.key)}</span>
                          </NavLink>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {entry.dividerAfter ? <div className="mt-1.5 border-t" style={{ borderColor: "var(--tj-border)" }} /> : null}
              </li>
            );
          })}
        </ul>
      </nav>
      {onNavigate ? <MobilePrefs onNavigate={onNavigate} /> : null}
      {onToggleCollapse ? (
        <div className="hidden border-t px-2 py-2 lg:block" style={{ borderColor: "var(--tj-border)" }}>
          <button
            type="button"
            onClick={onToggleCollapse}
            className={`tj-tap flex min-h-[38px] w-full items-center rounded-lg text-xs font-semibold ${collapsed ? "justify-center" : "gap-2 px-2.5"}`}
            style={{ color: "var(--tj-text-secondary)" }}
            aria-label={collapsed ? t("nav.expand") : t("nav.collapse")}
            title={collapsed ? t("nav.expand") : t("nav.collapse")}
          >
            {collapsed ? <PanelLeftOpen size={17} aria-hidden="true" /> : <><PanelLeftClose size={17} aria-hidden="true" /><span>{t("nav.collapse")}</span></>}
          </button>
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
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
  const setCollapsedPersisted = useCallback((value: boolean) => {
    setCollapsed(value);
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, value ? "1" : "0");
  }, []);

  const storeRes = useAsync(() => (Number.isFinite(storeId) && storeId > 0 ? import("../lib/api").then((m) => m.api<Store>(`/api/v1/stores/${storeId}`)) : Promise.reject(new Error("invalid"))), [storeId]);
  const store = storeRes.data;
  const role = useMemo(() => {
    const scoped = memberships.find((m) => m.store === storeId);
    const merchantWide = store ? memberships.find((m) => m.store === null && m.merchant === store.merchant) : undefined;
    const fallback = memberships.find((m) => m.store === null) ?? memberships[0];
    return scoped?.role ?? merchantWide?.role ?? fallback?.role ?? "viewer";
  }, [memberships, storeId, store]);

  useEffect(() => setDrawer(false), [location.pathname]);
  useEffect(() => {
    if (Number.isFinite(storeId) && storeId > 0) localStorage.setItem("tj.activeStore", String(storeId));
  }, [storeId]);

  const switchStore = useCallback((id: number) => {
    localStorage.setItem("tj.activeStore", String(id));
    const section = location.pathname.split("/")[4] || "dashboard";
    navigate(`/app/stores/${id}/${section}`);
  }, [location.pathname, navigate]);

  const ctx = useMemo<StoreCtxValue>(() => ({ storeId, store, role, can: (p) => can(role, p), reloadStore: storeRes.reload }), [storeId, store, role, storeRes.reload]);

  return (
    <StoreCtx.Provider value={ctx}>
      <a href="#tj-main" className="tj-sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[70] focus:rounded-lg focus:px-3 focus:py-2" style={{ background: "var(--tj-accent)", color: "var(--tj-on-accent)" }}>{t("common.overview")}</a>
      <div className="flex min-h-screen flex-col">
        <div className="flex min-w-0 flex-1">
        {/* Desktop sidebar */}
        <aside
          className="sticky top-0 hidden h-screen shrink-0 border-e transition-[width] duration-200 lg:block"
          style={{ background: "var(--tj-sidebar)", borderColor: "var(--tj-border)", width: collapsed ? 68 : 260 }}
          data-collapsed={collapsed ? "true" : "false"}
        >
          <SidebarContent
            storeId={storeId}
            store={store}
            stores={stores}
            role={role}
            collapsed={collapsed}
            onToggleCollapse={() => setCollapsedPersisted(!collapsed)}
            onExpand={() => setCollapsedPersisted(false)}
          />
        </aside>

        {/* Mobile drawer */}
        {drawer ? (
          <div className="fixed inset-0 z-50 bg-black/45 lg:hidden" onMouseDown={(e) => { if (e.target === e.currentTarget) setDrawer(false); }}>
            <div role="dialog" aria-modal="true" aria-label="Navigation" className="tj-drawer relative h-full w-[280px] max-w-[85vw] overflow-hidden" style={{ background: "var(--tj-sidebar)", boxShadow: "var(--tj-shadow-ambient)" }}>
              <button type="button" className="tj-icon-btn absolute end-3 top-3 z-10" aria-label={t("common.close")} onClick={() => setDrawer(false)}><X size={18} /></button>
              <SidebarContent storeId={storeId} store={store} stores={stores} role={role} onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="tj-glass sticky top-0 z-40 border-b" style={{ borderColor: "var(--tj-border)" }}>
            <div className="flex h-16 min-w-0 items-center gap-1.5 px-2 sm:gap-2 sm:px-5">
              <div className="lg:hidden"><BrandBlock variant="mark" /></div>
              <div className="min-w-0 flex-1">
                {stores.length > 1 ? (
                  <label className="inline-flex max-w-full items-center gap-2">
                    <span className="tj-sr-only">{t("common.selectStore")}</span>
                    <select className="tj-select min-w-0 !min-h-[38px] !w-auto max-w-[40vw] !py-1.5 text-sm font-semibold sm:max-w-[52vw]" value={storeId} onChange={(e) => switchStore(Number(e.target.value))} aria-label={t("common.selectStore")}>
                      {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                ) : (
                  <span className="hidden truncate text-sm font-semibold sm:block" style={{ color: "var(--tj-text-secondary)" }}>{store?.name ?? user?.email}</span>
                )}
              </div>
              <GlobalSearch />
              <NotificationsMenu />
              <span className="hidden sm:block"><LanguageMenu /></span>
              <span className="hidden sm:inline-flex">
                <button type="button" className="tj-icon-btn" onClick={toggle} aria-label={dark ? t("common.lightMode") : t("common.darkMode")} title={dark ? t("common.lightMode") : t("common.darkMode")}>
                  {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
                </button>
              </span>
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
      </div>
      <nav aria-label={t("common.navigation")} className="tj-glass sticky bottom-0 z-40 border-t lg:hidden" style={{ borderColor: "var(--tj-border)", paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="grid grid-cols-5">
          {([
            { to: "dashboard", key: "nav.dashboard", icon: LayoutDashboard, perm: "store.read" },
            { to: "orders", key: "nav.orders", icon: ShoppingCart, perm: "orders.read" },
            { to: "products", key: "nav.products", icon: Package, perm: "catalog.read" },
            { to: "finance", key: "nav.finance", icon: BarChart3, perm: "finance.read" },
          ] as NavItem[]).filter((it) => can(role, it.perm)).map((it) => {
            const Icon = it.icon;
            return (
              <NavLink key={it.to} to={`/app/stores/${storeId}/${it.to}`} className="flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold" style={({ isActive }) => ({ color: isActive ? "var(--tj-accent)" : "var(--tj-text-secondary)" })}>
                {({ isActive }) => <><span className="rounded-xl px-3 py-1" style={{ background: isActive ? "var(--tj-accent-soft)" : "transparent" }}><Icon size={20} aria-hidden="true" /></span><span className="max-w-full truncate">{t(it.key)}</span></>}
              </NavLink>
            );
          })}
          <button type="button" onClick={() => setDrawer(true)} className="flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold" style={{ color: "var(--tj-text-secondary)" }} aria-label={t("common.menu")}>
            <span className="rounded-xl px-3 py-1"><Menu size={20} aria-hidden="true" /></span>
            <span className="max-w-full truncate">{t("common.more")}</span>
          </button>
        </div>
      </nav>
    </StoreCtx.Provider>
  );
}
