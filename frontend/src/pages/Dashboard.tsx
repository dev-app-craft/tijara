import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, LayoutTemplate, LogOut, Plus, Store } from "lucide-react";
import { useAuth } from "../lib/auth";
import { api, errorMessage } from "../lib/api";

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
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-slate-900">
            <Store className="text-emerald-600" size={22} /> Tijara DZ
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline text-slate-500">{user?.email}</span>
            <button onClick={() => void logout()} className="flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-slate-700 hover:bg-slate-50">
              <LogOut size={15} /> خروج
            </button>
          </div>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 py-8">
        <h1 className="text-2xl font-bold text-slate-900 mb-1">متاجري</h1>
        <p className="text-slate-500 mb-6 text-sm">اختر متجراً لفتح استوديو المتجر والصفحات.</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stores.map((s) => (
            <div key={s.id} className="rounded-xl bg-white border border-slate-200 p-5 shadow-sm flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-slate-900">{s.name}</h2>
                <span className="text-xs rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5">{s.currency}</span>
              </div>
              <p className="text-xs text-slate-500 break-all">/s/{s.slug}</p>
              <div className="flex items-center gap-2 mt-1">
                <Link to={`/app/stores/${s.id}/studio`} className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 text-white px-3 py-2 text-sm font-medium hover:bg-emerald-700">
                  <LayoutTemplate size={15} /> Funnel Studio
                </Link>
                <a href={`/s/${s.slug}`} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50" aria-label="معاينة المتجر">
                  <ExternalLink size={15} />
                </a>
              </div>
            </div>
          ))}
          {isOwner && (
            <form onSubmit={createStore} className="rounded-xl border-2 border-dashed border-slate-300 p-5 flex flex-col gap-3">
              <h2 className="font-semibold text-slate-700 flex items-center gap-1.5"><Plus size={16} /> متجر جديد</h2>
              <input className="rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="اسم المتجر" value={name} onChange={(e) => setName(e.target.value)} required />
              {error && <p className="text-xs text-red-600">{error}</p>}
              <button className="rounded-lg bg-slate-900 text-white px-3 py-2 text-sm font-medium hover:bg-slate-800">إضافة المتجر</button>
            </form>
          )}
        </div>
        {stores.length === 0 && !isOwner && <p className="text-slate-500">لا توجد متاجر مرتبطة بحسابك.</p>}
      </main>
    </div>
  );
}
