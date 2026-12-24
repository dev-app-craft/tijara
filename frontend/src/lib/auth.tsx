import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, getToken, setToken } from "./api";

export type User = { id: number; email: string; full_name: string; is_superuser?: boolean };
export type Store = { id: number; name: string; slug: string; is_active: boolean; currency: string; merchant?: number };
export type Membership = { id: number; role: string; merchant: number; store: number | null };

type AuthCtx = {
  user: User | null;
  memberships: Membership[];
  stores: Store[];
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: Record<string, string>) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
};

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    if (!getToken()) {
      setUser(null);
      setMemberships([]);
      setStores([]);
      setLoading(false);
      return;
    }
    try {
      const me = await api<{ user: User; memberships: Membership[] }>("/api/v1/auth/me");
      setUser(me.user);
      setMemberships(me.memberships || []);
      const list = await api<{ results?: Store[] } | Store[]>("/api/v1/stores");
      const arr = Array.isArray(list) ? list : list.results || [];
      setStores(arr);
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function login(email: string, password: string) {
    const res = await api<{ token: string; user: User }>("/api/v1/auth/login", { method: "POST", json: { email, password } });
    setToken(res.token);
    setUser(res.user);
    await refresh();
  }

  async function register(payload: Record<string, string>) {
    const res = await api<{ token: string; user: User }>("/api/v1/auth/register", { method: "POST", json: payload });
    setToken(res.token);
    setUser(res.user);
    await refresh();
  }

  async function logout() {
    try {
      await api("/api/v1/auth/logout", { method: "POST" });
    } catch {
      /* token may already be invalid */
    }
    setToken(null);
    setUser(null);
    setMemberships([]);
    setStores([]);
  }

  return (
    <Ctx.Provider value={{ user, memberships, stores, loading, login, register, logout, refresh, setUser }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth outside provider");
  return ctx;
}
