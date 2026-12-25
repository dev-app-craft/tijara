import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { I18nProvider, useI18n } from "./lib/i18n";
import { ToastProvider, Spinner } from "./components/ui";
import AuthPage from "./pages/Auth";
import StoresPage from "./pages/Stores";
import Shell, { useStore } from "./components/Shell";
import Dashboard from "./pages/Dashboard";
import OrdersPage from "./pages/Orders";
import ProductsPage from "./pages/Products";
import InventoryPage from "./pages/Inventory";
import Studio from "./pages/Studio";
import ShippingPage from "./pages/Shipping";
import ReturnsPage from "./pages/Returns";
import CrmPage from "./pages/Crm";
import FinancePage from "./pages/Finance";
import IntegrationsPage from "./pages/Integrations";
import SettingsPage from "./pages/Settings";
import Storefront from "./pages/Storefront";
import PageView from "./pages/PageView";
import OwnerConsole from "./pages/OwnerConsole";

function Splash() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center gap-2 text-sm" style={{ color: "var(--tj-text-secondary)", background: "var(--tj-canvas)" }}>
      <Spinner /> {t("common.loading")}
    </div>
  );
}

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (user) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

function RequirePerm({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useStore();
  return can(perm) ? <>{children}</> : <Navigate to="../dashboard" replace />;
}

function StoresHome() {
  const { stores, loading } = useAuth();
  if (loading) return <Splash />;
  if (stores.length === 0) return <StoresPage />;
  const saved = Number(localStorage.getItem("tj.activeStore"));
  const active = stores.find((s) => s.id === saved) ?? stores[0];
  return <Navigate to={`/app/stores/${active.id}/dashboard`} replace />;
}

export default function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <Routes>
          <Route path="/login" element={<GuestOnly><AuthPage mode="login" /></GuestOnly>} />
          <Route path="/register" element={<GuestOnly><AuthPage mode="register" /></GuestOnly>} />
          <Route path="/app" element={<Protected><StoresHome /></Protected>} />
          <Route path="/app/stores" element={<Protected><StoresPage /></Protected>} />
          <Route path="/app/stores/:storeId" element={<Protected><Shell /></Protected>}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="orders" element={<OrdersPage />} />
            <Route path="products" element={<ProductsPage />} />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="studio" element={<Studio />} />
            <Route path="shipping" element={<ShippingPage />} />
            <Route path="returns" element={<ReturnsPage />} />
            <Route path="crm" element={<CrmPage />} />
            <Route path="finance" element={<RequirePerm perm="finance.read"><FinancePage /></RequirePerm>} />
            <Route path="integrations" element={<IntegrationsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
          <Route path="/owner-console" element={<Protected><OwnerConsole /></Protected>} />
          <Route path="/s/:slug/p/:pageSlug" element={<PageView />} />
          <Route path="/s/:slug" element={<Storefront />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </ToastProvider>
    </I18nProvider>
  );
}
