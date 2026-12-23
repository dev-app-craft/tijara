import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./lib/auth";
import AuthPage from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import Studio from "./pages/Studio";
import Storefront from "./pages/Storefront";
import PageView from "./pages/PageView";

function Protected({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8 text-[color:var(--tj-text-secondary)]">جارٍ التحميل…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/app" element={<Protected><Dashboard /></Protected>} />
      <Route path="/app/stores/:storeId/studio" element={<Protected><Studio /></Protected>} />
      <Route path="/s/:slug/p/:pageSlug" element={<PageView />} />
      <Route path="/s/:slug" element={<Storefront />} />
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  );
}
