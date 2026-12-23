export type ApiError = { code: string; message: string; details?: unknown; request_id?: string };

const TOKEN_KEY = "tijara_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api<T = any>(path: string, options: RequestInit & { json?: unknown; form?: FormData } = {}): Promise<T> {
  const { json, form, headers, ...rest } = options;
  const h: Record<string, string> = { ...(headers as Record<string, string> | undefined) };
  const token = getToken();
  if (token) h["Authorization"] = `Token ${token}`;
  let body = rest.body;
  if (json !== undefined) {
    h["Content-Type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) {
    body = form;
  }
  const res = await fetch(path, { ...rest, headers: h, body });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: ApiError = data?.error ?? { code: "http_error", message: `Request failed (${res.status})` };
    throw Object.assign(new Error(err.message), { error: err, status: res.status });
  }
  return data as T;
}

export function errorMessage(e: unknown): string {
  const err = e as { error?: ApiError; message?: string };
  return err?.error?.message || err?.message || "حدث خطأ غير متوقع";
}
