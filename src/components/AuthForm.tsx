"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ApiError, api, saveAuth } from "@/lib/api";
import type { AuthResponse } from "@/lib/types";
import { ThemeToggle } from "./ThemeToggle";
import { ArrowUpRightIcon, CricketBallIcon } from "./icons";

type Mode = "login" | "signup";

export function AuthForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function switchMode(next: Mode): void {
    setMode(next);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (mode === "signup" && trimmedName.length === 0) {
      setError("Please enter a display name.");
      return;
    }
    if (!trimmedEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setBusy(true);
    try {
      const res =
        mode === "login"
          ? await api<AuthResponse>("/api/auth/login", {
              method: "POST",
              body: { email: trimmedEmail, password },
            })
          : await api<AuthResponse>("/api/auth/signup", {
              method: "POST",
              body: { email: trimmedEmail, password, name: trimmedName },
            });
      saveAuth({ token: res.token, user: res.user });
      router.push("/match/demo");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) setError("Wrong email or password. Please try again.");
        else if (err.status === 409) setError("That email is already registered. Try signing in.");
        else setError(err.message);
      } else {
        setError("Something went wrong. Please try again.");
      }
      setBusy(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-line bg-surface px-3.5 py-3 text-base text-ink placeholder:text-faint focus:border-brand";

  return (
    <div className="w-full">
      <div className="flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2" aria-label="Krikbuzz home">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-brandink">
            <CricketBallIcon width={19} height={19} strokeWidth={2} />
          </span>
          <span className="text-[17px] font-bold tracking-tight text-ink">Krikbuzz</span>
        </Link>
        <ThemeToggle />
      </div>

      <div className="mt-8">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-brand">
          Krikbuzz Live
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-ink">
          {mode === "login" ? "Welcome back" : "Join the match"}
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Predict overs, chat with fans and ask the match anything — all in real time.
        </p>
      </div>

      <div className="mt-6 rounded-2xl border border-line bg-surface p-4 shadow-card">
        <div
          role="group"
          aria-label="Account mode"
          className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface2 p-1"
        >
          <button
            type="button"
            aria-pressed={mode === "login"}
            onClick={() => switchMode("login")}
            className={
              mode === "login"
                ? "rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-ink shadow-sm"
                : "rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:text-ink"
            }
          >
            Sign in
          </button>
          <button
            type="button"
            aria-pressed={mode === "signup"}
            onClick={() => switchMode("signup")}
            className={
              mode === "signup"
                ? "rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-ink shadow-sm"
                : "rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:text-ink"
            }
          >
            Sign up
          </button>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-4 space-y-3.5">
          {mode === "signup" ? (
            <div>
              <label htmlFor="auth-name" className="mb-1.5 block text-xs font-semibold text-muted">
                Display name
              </label>
              <input
                id="auth-name"
                name="name"
                type="text"
                autoComplete="nickname"
                required
                maxLength={60}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. CricketCrazy"
                className={inputClass}
              />
            </div>
          ) : null}
          <div>
            <label htmlFor="auth-email" className="mb-1.5 block text-xs font-semibold text-muted">
              Email
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-xs font-semibold text-muted">
              Password
            </label>
            <input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              minLength={6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 6 characters"
              className={inputClass}
            />
          </div>

          <div aria-live="assertive" className="empty:hidden">
            {error ? (
              <p role="alert" className="rounded-lg bg-ballsoft px-3 py-2 text-[13px] font-medium text-ball">
                {error}
              </p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-brandink transition hover:opacity-90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
      </div>

      <p className="mt-4 text-center text-[13px] text-muted">
        <Link
          href="/match/demo"
          className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
        >
          Back to the match
          <ArrowUpRightIcon width={14} height={14} />
        </Link>
      </p>
    </div>
  );
}
