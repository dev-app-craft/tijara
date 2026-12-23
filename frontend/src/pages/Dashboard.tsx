import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, LayoutTemplate, LogOut, Plus, Store } from "lucide-react";
import { useAuth } from "../lib/auth";
import { api, errorMessage } from "../lib/api";
import ThemeToggle from "../components/ThemeToggle";

export default function Dashboard() {
  const { user, stores, logout, refresh, memberships } = useAuth();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const isOwner = memberships.some((m) => m.role === "owner" || m.role === "manager");

  async function createStore(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await api("/api/v1/stores", { method: "POST", json: { name } });
      setName("");
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="min-h-screen">
      <a href="#stores" className="tj-sr-only focus:not-sr-only focus:absolute focus:top-2 focus:right-2 focus:z-50 focus:rounded-lg focus:bg-[color:var(--tj-card)] focus:px-3 focus:py-2">تجاوز إلى المحتوى</a>
      <header className="bg-[color:var(--tj-card)] border-b border-[color:var(--tj-border)]">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-[color:var(--tj-text)]">
            <Store className="text-[color:var(--tj-accent-strong)]" size={22} /> Tijara DZ
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline text-[color:var(--tj-text-secondary)]">{user?.email}</span>
            <ThemeToggle />
            <button onClick={() => void logout()} className="tj-tap flex items-center gap-1 rounded-xl border border-[color:var(--tj-border)] px-3 py-1.5 text-[color:var(--tj-text)] hover:bg-black/5">
              <LogOut size={15} /> خروج
            </button>
          </div>
        </div>
      </header>
      <main id="stores" className="max-w-6xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold text-[color:var(--tj-text)] mb-1">متاجري</h1>
        <p className="text-[color:var(--tj-text-secondary)] mb-6 text-sm">اختر متجراً لفتح استوديو المتجر والصفحات.</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stores.map((s) => (
            <div key={s.id} className="tj-card p-5 flex flex-col gap-3 tj-block-enter">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-[color:var(--tj-text)]">{s.name}</h2>
                <span className="text-xs rounded-full bg-[color:var(--tj-accent-strong)]/10 text-[color:var(--tj-accent-strong)] px-2 py-0.5">{s.currency}</span>
              </div>
              <p className="text-xs text-[color:var(--tj-text-secondary)] break-all">/s/{s.slug}</p>
              <div className="flex items-center gap-2 mt-1">
                <Link to={`/app/stores/${s.id}/studio`} className="tj-tap flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[color:var(--tj-accent-strong)] text-[color:var(--tj-on-accent)] px-3 py-2 text-sm font-medium hover:brightness-110">
                  <LayoutTemplate size={15} /> Funnel Studio
                </Link>
                <a href={`/s/${s.slug}`} target="_blank" rel="noreferrer" className="tj-tap rounded-xl border border-[color:var(--tj-border)] p-2 text-[color:var(--tj-text-secondary)] hover:bg-black/5" aria-label="معاينة المتجر">
                  <ExternalLink size={15} />
                </a>
              </div>
            </div>
          ))}
          {isOwner && (
            <form onSubmit={createStore} className="rounded-xl border-2 border-dashed border-[color:var(--tj-border)] p-5 flex flex-col gap-3">
              <h2 className="font-semibold text-[color:var(--tj-text)] flex items-center gap-1.5"><Plus size={16} /> متجر جديد</h2>
              <input className="rounded-lg border border-[color:var(--tj-border)] px-3 py-2 text-sm" placeholder="اسم المتجر" value={name} onChange={(e) => setName(e.target.value)} required />
              {error && <p className="text-xs text-red-600">{error}</p>}
              <button className="rounded-lg bg-[color:var(--tj-text)] text-[color:var(--tj-card)] px-3 py-2 text-sm font-medium hover:opacity-90">إضافة المتجر</button>
            </form>
          )}
        </div>
        {stores.length === 0 && !isOwner && <p className="text-[color:var(--tj-text-secondary)]">لا توجد متاجر مرتبطة بحسابك.</p>}
      </main>
    </div>
  );
}
