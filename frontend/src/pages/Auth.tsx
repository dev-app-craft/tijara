import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { CheckCircle2, Eye, EyeOff, Globe, LogIn, Moon, Sun, UserPlus } from "lucide-react";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/api";
import { useI18n, LOCALES } from "../lib/i18n";
import { useTheme } from "../lib/theme";
import { Button, Field, Spinner } from "../components/ui";
import Logo from "../components/Logo";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { login, register, user, loading: authLoading } = useAuth();
  const { t, locale, setLocale } = useI18n();
  const { dark, toggle } = useTheme();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [fullName, setFullName] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [storeName, setStoreName] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!authLoading && user) return <Navigate to="/app" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      if (mode === "login") await login(email, password);
      else await register({ email, password, full_name: fullName, merchant_name: merchantName || fullName || storeName, store_name: storeName });
      navigate("/app", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const points = [t("auth.heroPoint1"), t("auth.heroPoint2"), t("auth.heroPoint3")];

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden p-10 lg:flex lg:flex-col lg:justify-between" style={{ background: "linear-gradient(150deg, #2b2a8f 0%, #4338ca 42%, #5b7cfa 100%)" }}>
        <div aria-hidden="true" className="pointer-events-none absolute -end-24 -top-24 h-96 w-96 rounded-full opacity-30" style={{ background: "radial-gradient(circle, #fff 0%, transparent 65%)" }} />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -start-20 h-[420px] w-[420px] rounded-full opacity-20" style={{ background: "radial-gradient(circle, #9db0ff 0%, transparent 65%)" }} />
        <div className="relative inline-flex w-fit items-center rounded-2xl bg-white px-5 py-3 shadow-xl">
          <Logo variant="horizontal" className="h-11 w-auto" onLight />
        </div>
        <div className="relative max-w-lg text-white">
          <h1 className="text-3xl font-extrabold leading-snug xl:text-4xl">{t("auth.heroTitle")}</h1>
          <ul className="mt-8 space-y-3">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-3 text-[15px] font-medium text-white/95">
                <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-white" aria-hidden="true" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/70">Tijara.dz · Algérie · 69 wilayas · 1541 communes</p>
      </section>

      {/* Form panel */}
      <section className="flex min-h-screen flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between gap-2">
          <div className="lg:hidden"><Logo variant="horizontal" className="h-9 w-auto" /></div>
          <div className="ms-auto flex items-center gap-2">
            <div className="flex rounded-xl p-0.5" style={{ background: "var(--tj-surface)", border: "1px solid var(--tj-border)" }}>
              {LOCALES.map((l) => (
                <button key={l.code} type="button" onClick={() => setLocale(l.code)} className="tj-tap rounded-lg px-2.5 py-1.5 text-xs font-bold" style={{ background: locale === l.code ? "var(--tj-card)" : "transparent", color: locale === l.code ? "var(--tj-accent)" : "var(--tj-text-secondary)" }} aria-label={l.native}>
                  {l.code.toUpperCase()}
                </button>
              ))}
            </div>
            <button type="button" className="tj-icon-btn" onClick={toggle} aria-label={dark ? t("common.lightMode") : t("common.darkMode")}>
              {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-8">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <Logo variant="mark" className="h-16" />
            <span className="text-2xl font-extrabold">Tijara<span style={{ color: "var(--tj-accent)" }}>.dz</span></span>
          </div>
          <h2 className="text-2xl font-extrabold sm:text-3xl" style={{ color: "var(--tj-text)" }}>{mode === "login" ? t("auth.loginTitle") : t("auth.registerTitle")}</h2>
          <p className="mt-1.5 text-sm" style={{ color: "var(--tj-text-secondary)" }}>{mode === "login" ? t("auth.loginSubtitle") : t("auth.registerSubtitle")}</p>

          {error ? <div role="alert" className="mt-4 rounded-xl px-3.5 py-2.5 text-sm font-medium" style={{ background: "var(--tj-danger-soft)", color: "var(--tj-danger)" }}>{error}</div> : null}

          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            {mode === "register" ? (
              <>
                <Field label={t("auth.fullName")} htmlFor="fullName">
                  <input id="fullName" className="tj-input" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} required maxLength={150} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("auth.storeName")} htmlFor="storeName" required>
                    <input id="storeName" className="tj-input" value={storeName} onChange={(e) => setStoreName(e.target.value)} required maxLength={150} />
                  </Field>
                  <Field label={t("auth.merchant")} htmlFor="merchantName">
                    <input id="merchantName" className="tj-input" value={merchantName} onChange={(e) => setMerchantName(e.target.value)} maxLength={150} placeholder={storeName} />
                  </Field>
                </div>
              </>
            ) : null}
            <Field label={t("auth.email")} htmlFor="email" required>
              <input id="email" type="email" className="tj-input" dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
            </Field>
            <Field label={t("auth.password")} htmlFor="password" required hint={mode === "register" ? t("auth.passwordHint") : undefined}>
              <div className="relative">
                <input id="password" type={showPw ? "text" : "password"} className="tj-input pe-12" dir="ltr" autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === "register" ? 8 : undefined} />
                <button type="button" className="tj-icon-btn absolute end-1 top-1/2 -translate-y-1/2 !min-h-[34px] !min-w-[34px] !border-0 !bg-transparent" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? t("auth.hidePassword") : t("auth.showPassword")}>
                  {showPw ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </button>
              </div>
            </Field>
            <Button type="submit" variant="primary" loading={submitting} icon={mode === "login" ? LogIn : UserPlus} className="w-full !min-h-[46px] text-[15px]">
              {mode === "login" ? t("auth.login") : t("auth.register")}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm" style={{ color: "var(--tj-text-secondary)" }}>
            {mode === "login" ? t("auth.noAccount") : t("auth.haveAccount")}{" "}
            <Link to={mode === "login" ? "/register" : "/login"} className="font-bold" style={{ color: "var(--tj-accent)" }}>
              {mode === "login" ? t("auth.register") : t("auth.login")}
            </Link>
          </p>
        </div>
        <p className="text-center text-xs" style={{ color: "var(--tj-text-muted)" }}>© Tijara.dz · <Globe size={12} className="inline" aria-hidden="true" /> DZ</p>
      </section>
      {authLoading ? <div className="fixed inset-0 z-[80] flex items-center justify-center" style={{ background: "var(--tj-canvas)" }}><Spinner size={28} /></div> : null}
    </div>
  );
}
