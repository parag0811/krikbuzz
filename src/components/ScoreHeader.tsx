"use client";

import Link from "next/link";
import { saveAuth, type StoredAuth } from "@/lib/api";
import type { MatchDetail } from "@/lib/types";
import type { ConnectionState } from "@/lib/useMatchStream";
import { cx } from "@/lib/format";
import { ThemeToggle } from "./ThemeToggle";
import { CricketBallIcon, LogOutIcon, UserIcon } from "./icons";

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  connecting: "Connecting to live updates",
  live: "Live updates connected",
  reconnecting: "Reconnecting to live updates",
  offline: "Offline — showing last known score",
  error: "Live updates stopped",
};

const CONNECTION_DOT: Record<ConnectionState, string> = {
  connecting: "bg-faint motion-safe:animate-pulse",
  live: "bg-brand",
  reconnecting: "bg-amber motion-safe:animate-pulse",
  offline: "bg-ball",
  error: "bg-ball",
};

type Props = {
  match?: MatchDetail | null;
  connection?: ConnectionState;
  auth: StoredAuth | null;
};

export function ScoreHeader({ match, connection = "connecting", auth }: Props) {
  const firstName = auth?.user.name.trim().split(/\s+/)[0] ?? "";
  const initial = firstName.length > 0 ? firstName[0]!.toUpperCase() : "?";
  const isLive = match?.status === "live";
  const batting = match
    ? match.teams[Math.min(Math.max(match.innings, 1), match.teams.length) - 1]
    : undefined;

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/85">
      <div className="mx-auto flex w-full max-w-lg items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-brandink shadow-sm">
            <CricketBallIcon width={19} height={19} strokeWidth={2} />
          </span>
          <span className="text-[17px] font-bold leading-none tracking-tight text-ink">Krikbuzz</span>
          <span className="rounded-md border border-line bg-surface2 px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none tracking-wider text-muted">
            Live
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle />
          {auth ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface2 p-0.5 text-xs font-medium text-ink sm:py-1 sm:pl-1 sm:pr-3">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-brandink">
                  {initial}
                </span>
                <span className="hidden max-w-24 truncate sm:inline">{firstName}</span>
              </span>
              <button
                type="button"
                onClick={() => saveAuth(null)}
                aria-label={`Sign out ${auth.user.name}`}
                title="Sign out"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-muted transition hover:border-line2 hover:text-ink"
              >
                <LogOutIcon width={16} height={16} />
              </button>
            </>
          ) : (
            <Link
              href="/login"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-3.5 text-xs font-semibold text-brandink transition hover:opacity-90"
            >
              <UserIcon width={15} height={15} />
              Sign in
            </Link>
          )}
        </div>
      </div>

      {match ? (
        <div className="border-t border-line bg-surface">
          <div className="mx-auto flex w-full max-w-lg items-center justify-between gap-3 px-4 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={cx(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                  isLive ? "bg-ballsoft text-ball" : "bg-ambersoft text-amber",
                )}
              >
                <span
                  className={cx(
                    "h-1.5 w-1.5 rounded-full",
                    isLive ? "bg-ball motion-safe:animate-pulse" : "bg-amber",
                  )}
                  aria-hidden="true"
                />
                {isLive ? "Live" : "Break"}
              </span>
              <span className="truncate text-xs font-medium text-muted">
                {batting ? `${batting.short} batting` : match.name}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <p
                className="flex items-baseline gap-1.5 font-mono text-sm font-bold tabular-nums text-ink"
                aria-live="polite"
                aria-atomic="true"
              >
                {match.score.runs}
                <span className="text-muted">/</span>
                {match.score.wickets}
                <span className="text-xs font-medium text-muted">({match.score.overs})</span>
              </p>
              <span
                role="status"
                title={CONNECTION_LABEL[connection]}
                aria-label={CONNECTION_LABEL[connection]}
                className="inline-flex items-center gap-1.5"
              >
                <span
                  className={cx("h-2 w-2 rounded-full", CONNECTION_DOT[connection])}
                  aria-hidden="true"
                />
                <span className="hidden text-[11px] tabular-nums text-muted sm:inline">
                  CRR {match.score.runRate.toFixed(2)}
                </span>
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
