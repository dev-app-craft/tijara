import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, Inbox, Loader2, RefreshCw, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../lib/i18n";

/* ------------------------------- Spinner ------------------------------- */
export function Spinner({ size = 18, className = "" }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={`animate-spin ${className}`} aria-hidden="true" />;
}

/* ------------------------------- Buttons ------------------------------- */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "default" | "ghost" | "danger"; size?: "sm" | "md"; loading?: boolean; icon?: LucideIcon };
export function Button({ variant = "default", size = "md", loading, icon: Icon, children, className = "", disabled, ...rest }: BtnProps) {
  const cls = ["tj-btn", variant === "primary" ? "tj-btn-primary" : variant === "ghost" ? "tj-btn-ghost" : variant === "danger" ? "tj-btn-danger" : "", size === "sm" ? "tj-btn-sm" : "", className].filter(Boolean).join(" ");
  return (
    <button type="button" {...rest} disabled={disabled || loading} className={cls}>
      {loading ? <Spinner size={size === "sm" ? 14 : 16} /> : Icon ? <Icon size={size === "sm" ? 15 : 17} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

/* ------------------------------- Surfaces ------------------------------- */
export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow ? <p className="mb-1 text-xs font-semibold lg:hidden" style={{ color: "var(--tj-text-secondary)" }}>{eyebrow}</p> : null}
        <h1 className="text-2xl font-bold tracking-tight sm:text-[1.7rem]" style={{ color: "var(--tj-text)" }}>{title}</h1>
        {subtitle ? <p className="mt-1 text-sm" style={{ color: "var(--tj-text-secondary)" }}>{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({ children, className = "", padded = true }: { children: ReactNode; className?: string; padded?: boolean }) {
  return <div className={`tj-card ${padded ? "p-4 sm:p-5" : ""} ${className}`}>{children}</div>;
}

export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-base font-bold" style={{ color: "var(--tj-text)" }}>{children}</h2>
      {action}
    </div>
  );
}

export function Field({ label, hint, error, required, children, htmlFor }: { label: string; hint?: ReactNode; error?: string; required?: boolean; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="tj-label" htmlFor={htmlFor}>
        {label}
        {required ? <span aria-hidden="true" style={{ color: "var(--tj-danger)" }}> *</span> : null}
      </label>
      {children}
      {hint && !error ? <p className="mt-1 text-xs" style={{ color: "var(--tj-text-muted)" }}>{hint}</p> : null}
      {error ? <p className="mt-1 text-xs font-medium" style={{ color: "var(--tj-danger)" }}>{error}</p> : null}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors"
      style={{ background: checked ? "var(--tj-accent)" : "var(--tj-border-strong)" }}
    >
      <span className="absolute h-5 w-5 rounded-full bg-white shadow transition-transform" style={{ insetInlineStart: 4, transform: checked ? (document.documentElement.dir === "rtl" ? "translateX(-20px)" : "translateX(20px)") : "none" }} />
    </button>
  );
}

/* ------------------------------- Badges ------------------------------- */
export type Tone = "neutral" | "success" | "warning" | "danger" | "info";
export function Badge({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`tj-badge ${tone === "success" ? "tj-badge-success" : tone === "warning" ? "tj-badge-warning" : tone === "danger" ? "tj-badge-danger" : tone === "info" ? "tj-badge-info" : ""} ${className}`}>{children}</span>;
}

const STATUS_TONES: Record<string, Tone> = {
  delivered: "success", completed: "success", approved: "success", active: "success", published: "success", connected: "success", verified: "success", paid: "success", confirmed: "success", settled: "success", ok: "success",
  pending: "warning", new: "info", created: "info", draft: "warning", processing: "warning", inspection: "warning", in_transit: "warning", out_for_delivery: "warning", awaiting_payment: "warning", low: "warning", blocked_needs_official_docs: "warning",
  failed: "danger", cancelled: "danger", canceled: "danger", rejected: "danger", dead_letter: "danger", archived: "danger", returned: "danger", refunded: "danger", unverified_from_community_repo: "danger", expired: "danger", disconnected: "neutral",
};

export function StatusBadge({ status, label }: { status: string | null | undefined; label?: string }) {
  if (!status) return <Badge>—</Badge>;
  return <Badge tone={STATUS_TONES[status] ?? "neutral"}>{label ?? status.replaceAll("_", " ")}</Badge>;
}

export function LoadMoreButton({ hasNext, loading, onClick, label }: { hasNext: boolean; loading: boolean; onClick: () => void; label: string }) {
  const { t } = useI18n();
  if (!hasNext) return null;
  return (
    <div className="mt-4 flex justify-center">
      <Button onClick={onClick} loading={loading}>{loading ? t("common.loading") : label}</Button>
    </div>
  );
}

/* ------------------------------- States ------------------------------- */
export function SkeletonRows({ rows = 4, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-3 p-4" aria-hidden="true">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className="tj-skeleton h-5" style={{ width: c === 0 ? "80%" : `${50 + ((r + c) % 3) * 15}%` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, body, action }: { icon?: LucideIcon; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}>
        <Icon size={26} aria-hidden="true" />
      </div>
      <h3 className="text-base font-bold" style={{ color: "var(--tj-text)" }}>{title}</h3>
      {body ? <p className="mt-1 max-w-sm text-sm" style={{ color: "var(--tj-text-secondary)" }}>{body}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ background: "var(--tj-danger-soft)", color: "var(--tj-danger)" }}>
        <AlertCircle size={26} aria-hidden="true" />
      </div>
      <h3 className="text-base font-bold" style={{ color: "var(--tj-text)" }}>{t("common.errorTitle")}</h3>
      <p className="mt-1 max-w-md text-sm" style={{ color: "var(--tj-text-secondary)" }}>{message || t("common.errorBody")}</p>
      {onRetry ? (
        <Button className="mt-4" icon={RefreshCw} onClick={onRetry}>{t("common.retry")}</Button>
      ) : null}
    </div>
  );
}

export function TableWrap({ children }: { children: ReactNode }) {
  return <div className="tj-scroll overflow-x-auto">{children}</div>;
}

/* ------------------------------- Modal & Drawer ------------------------------- */
function useDialogBehavior(open: boolean, onClose: () => void, panelRef: React.RefObject<HTMLDivElement>) {
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusables = () => Array.from(panel?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? []).filter((el) => el.offsetParent !== null);
    const t = setTimeout(() => {
      const first = focusables()[0];
      (first ?? panel)?.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
      if (e.key === "Tab") {
        const list = focusables();
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prev?.focus?.();
    };
  }, [open, onClose, panelRef]);
}

export function Modal({ open, onClose, title, children, footer, size = "md" }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useDialogBehavior(open, onClose, ref);
  if (!open) return null;
  const maxW = size === "sm" ? "max-w-md" : size === "lg" ? "max-w-3xl" : "max-w-xl";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`tj-sheet flex max-h-[92vh] w-full ${maxW} flex-col rounded-t-3xl sm:rounded-3xl`} style={{ background: "var(--tj-card)", boxShadow: "var(--tj-shadow-pop)", border: "1px solid var(--tj-border)" }}>
        <div className="flex items-center justify-between gap-4 border-b px-5 py-4" style={{ borderColor: "var(--tj-border)" }}>
          <h2 className="text-lg font-bold" style={{ color: "var(--tj-text)" }}>{title}</h2>
          <button type="button" className="tj-icon-btn" aria-label={t("common.close")} onClick={onClose}><X size={18} /></button>
        </div>
        <div className="tj-scroll flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3" style={{ borderColor: "var(--tj-border)", background: "var(--tj-surface)", borderRadius: "0 0 1.5rem 1.5rem" }}>{footer}</div> : null}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, footer, width = "max-w-xl" }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; width?: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useDialogBehavior(open, onClose, ref);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45" dir={document.documentElement.dir} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`tj-drawer flex h-full w-full ${width} flex-col`} style={{ background: "var(--tj-card)", boxShadow: "var(--tj-shadow-ambient)" }}>
        <div className="flex items-center justify-between gap-4 border-b px-5 py-4" style={{ borderColor: "var(--tj-border)" }}>
          <h2 className="text-lg font-bold" style={{ color: "var(--tj-text)" }}>{title}</h2>
          <button type="button" className="tj-icon-btn" aria-label={t("common.close")} onClick={onClose}><X size={18} /></button>
        </div>
        <div className="tj-scroll flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3" style={{ borderColor: "var(--tj-border)", background: "var(--tj-surface)" }}>{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, body, confirmLabel, danger, loading }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; body?: string; confirmLabel?: string; danger?: boolean; loading?: boolean }) {
  const { t } = useI18n();
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<><Button onClick={onClose}>{t("common.cancel")}</Button><Button variant={danger ? "danger" : "primary"} onClick={onConfirm} loading={loading}>{confirmLabel ?? t("common.confirm")}</Button></>}>
      {body ? <p className="text-sm" style={{ color: "var(--tj-text-secondary)" }}>{body}</p> : null}
    </Modal>
  );
}

/* ------------------------------- Tabs ------------------------------- */
export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string; count?: number }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="tablist" className="tj-scroll mb-4 flex gap-1 overflow-x-auto rounded-2xl p-1" style={{ background: "var(--tj-surface)", border: "1px solid var(--tj-border)" }}>
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={active}
            type="button"
            onClick={() => onChange(tab.id)}
            className="tj-tap inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-sm font-semibold"
            style={{ background: active ? "var(--tj-card)" : "transparent", color: active ? "var(--tj-accent)" : "var(--tj-text-secondary)", boxShadow: active ? "var(--tj-shadow-contact)" : "none" }}
          >
            {tab.label}
            {typeof tab.count === "number" ? <span className="rounded-full px-1.5 text-xs" style={{ background: "var(--tj-accent-soft)", color: "var(--tj-accent)" }}>{tab.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------- Stat card ------------------------------- */
export function StatCard({ label, value, icon: Icon, hint, loading, tone = "accent" }: { label: string; value: ReactNode; icon: LucideIcon; hint?: string; loading?: boolean; tone?: "accent" | "success" | "warning" | "danger" }) {
  const bg = tone === "success" ? "var(--tj-success-soft)" : tone === "warning" ? "var(--tj-warning-soft)" : tone === "danger" ? "var(--tj-danger-soft)" : "var(--tj-accent-soft)";
  const fg = tone === "success" ? "var(--tj-success)" : tone === "warning" ? "var(--tj-warning)" : tone === "danger" ? "var(--tj-danger)" : "var(--tj-accent)";
  return (
    <div className="tj-card tj-tap p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--tj-text-muted)" }}>{label}</p>
          {loading ? <div className="tj-skeleton mt-2 h-8 w-24" /> : <p className="mt-1 truncate text-2xl font-extrabold tabular-nums" style={{ color: "var(--tj-text)" }}>{value}</p>}
          {hint ? <p className="mt-1 text-xs" style={{ color: "var(--tj-text-secondary)" }}>{hint}</p> : null}
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: bg, color: fg }}>
          <Icon size={20} aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}

/* ------------------------------- Toast ------------------------------- */
type Toast = { id: number; kind: "success" | "error" | "info"; text: string };
const ToastCtx = createContext<{ push: (kind: Toast["kind"], text: string) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast["kind"], text: string) => {
    const id = Date.now() + Math.random();
    setItems((p) => [...p.slice(-2), { id, kind, text }]);
    setTimeout(() => setItems((p) => p.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite" role="status">
        {items.map((toast) => (
          <div key={toast.id} className="tj-toast tj-card pointer-events-auto flex max-w-md items-center gap-2.5 px-4 py-3 text-sm font-medium" style={{ boxShadow: "var(--tj-shadow-pop)" }}>
            {toast.kind === "success" ? <CheckCircle2 size={18} style={{ color: "var(--tj-success)" }} aria-hidden="true" /> : <AlertCircle size={18} style={{ color: toast.kind === "error" ? "var(--tj-danger)" : "var(--tj-accent)" }} aria-hidden="true" />}
            <span style={{ color: "var(--tj-text)" }}>{toast.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast outside provider");
  return ctx;
}
