import type { PublicUser } from "./types";

export class ApiError extends Error {
  status: number;
  retryAfter?: number;

  constructor(message: string, status: number, retryAfter?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const AUTH_KEY = "krikbuzz.auth.v1";
const AUTH_EVENT = "krikbuzz-auth-change";

export type StoredAuth = {
  token: string;
  user: PublicUser;
};

function parseStoredAuth(raw: string | null): StoredAuth | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredAuth>;
    if (
      typeof parsed.token === "string" &&
      parsed.token.length > 0 &&
      parsed.user &&
      typeof parsed.user.id === "string" &&
      typeof parsed.user.name === "string"
    ) {
      return { token: parsed.token, user: parsed.user as PublicUser };
    }
    return null;
  } catch {
    return null;
  }
}

let cachedRaw: string | null | undefined;
let cachedAuth: StoredAuth | null = null;

export function getStoredAuthSnapshot(): StoredAuth | null {
  if (typeof window === "undefined") return null;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(AUTH_KEY);
  } catch {
    raw = null;
  }
  if (raw === cachedRaw) return cachedAuth;
  cachedRaw = raw;
  cachedAuth = parseStoredAuth(raw);
  return cachedAuth;
}

export function getServerAuthSnapshot(): undefined {
  return undefined;
}

export function subscribeAuth(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === AUTH_KEY) onChange();
  };
  window.addEventListener(AUTH_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(AUTH_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveAuth(auth: StoredAuth | null): void {
  if (typeof window === "undefined") return;
  try {
    if (auth) window.localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
    else window.localStorage.removeItem(AUTH_KEY);
  } catch {
    // storage may be blocked (private mode); surface nothing to the user here
  }
  window.dispatchEvent(new Event(AUTH_EVENT));
}

export type ApiOptions = {
  method?: "GET" | "POST";
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
};

export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError("Network error. Check your connection and try again.", 0);
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const payload = data as { error?: unknown; retryAfterSec?: unknown } | null;
    const message =
      typeof payload?.error === "string" && payload.error.length > 0
        ? payload.error
        : `Request failed (${res.status})`;
    let retryAfter: number | undefined;
    const header = res.headers.get("Retry-After");
    if (header) {
      const parsed = Number(header);
      if (Number.isFinite(parsed)) retryAfter = parsed;
    } else if (typeof payload?.retryAfterSec === "number") {
      retryAfter = payload.retryAfterSec;
    }
    throw new ApiError(message, res.status, retryAfter);
  }

  return data as T;
}

export function errorMessage(err: unknown, fallback = "Something went wrong. Please try again."): string {
  if (err instanceof ApiError) {
    if (err.status === 0) return err.message;
    return err.message || fallback;
  }
  return fallback;
}
