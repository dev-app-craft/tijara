import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LogIn, Store, UserPlus } from "lucide-react";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/api";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [storeName, setStoreName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "login") await login(email, password);
      else await register({ email, password, full_name: fullName, merchant_name: merchantName, store_name: storeName });
      navigate("/app");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 p-4">
      <div className="w-full max-w-md rounded-2xl bg-[color:var(--tj-card)] p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-[color:var(--tj-accent-strong)] text-[color:var(--tj-on-accent)] flex items-center justify-center">
            <Store size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[color:var(--tj-text)]">Tijara DZ</h1>
            <p className="text-sm text-[color:var(--tj-text-secondary)]">{mode === "login" ? "تسجيل الدخول إلى لوحة التاجر" : "إنشاء حساب تاجر جديد"}</p>
          </div>
        </div>
        <form onSubmit={submit} className="space-y-3">
          {mode === "register" && (
            <>
              <input className="w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2.5 text-sm" placeholder="الاسم الكامل" aria-label="الاسم الكامل" value={fullName} onChange={(e) => setFullName(e.target.value)} />
              <input className="w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2.5 text-sm" placeholder="اسم المتجر التجاري" aria-label="اسم المتجر التجاري" value={merchantName} onChange={(e) => setMerchantName(e.target.value)} required />
              <input className="w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2.5 text-sm" placeholder="اسم المتجر الإلكتروني" aria-label="اسم المتجر الإلكتروني" value={storeName} onChange={(e) => setStoreName(e.target.value)} required />
            </>
          )}
          <input type="email" className="w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2.5 text-sm" placeholder="البريد الإلكتروني" aria-label="البريد الإلكتروني" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input type="password" className="w-full rounded-lg border border-[color:var(--tj-border)] px-3 py-2.5 text-sm" placeholder="كلمة المرور" aria-label="كلمة المرور" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button disabled={busy} className="tj-tap w-full rounded-xl bg-[color:var(--tj-accent-strong)] px-4 py-3 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60 flex items-center justify-center gap-2">
            {mode === "login" ? <LogIn size={16} /> : <UserPlus size={16} />}
            {busy ? "جارٍ الانتظار…" : mode === "login" ? "دخول" : "إنشاء الحساب"}
          </button>
        </form>
        <p className="mt-4 text-center text-sm text-[color:var(--tj-text-secondary)]">
          {mode === "login" ? (
            <>ليس لديك حساب؟ <Link to="/register" className="text-[color:var(--tj-accent-strong)] font-medium">سجّل الآن</Link></>
          ) : (
            <>لديك حساب؟ <Link to="/login" className="text-[color:var(--tj-accent-strong)] font-medium">تسجيل الدخول</Link></>
          )}
        </p>
      </div>
    </div>
  );
}
