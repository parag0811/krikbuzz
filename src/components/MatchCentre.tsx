"use client";

import { useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  getServerAuthSnapshot,
  getStoredAuthSnapshot,
  saveAuth,
  subscribeAuth,
  type StoredAuth,
} from "@/lib/api";
import { cx } from "@/lib/format";
import { useMatchStream } from "@/lib/useMatchStream";
import { ScoreHeader } from "./ScoreHeader";
import { Scoreboard } from "./Scoreboard";
import { LiveTab } from "./LiveTab";
import { PredictTab } from "./PredictTab";
import { ChatTab } from "./ChatTab";
import { AskTab } from "./AskTab";
import { AskIcon, ChatIcon, LiveIcon, RefreshIcon, TargetIcon } from "./icons";

const TABS = [
  { id: "live", label: "Live", Icon: LiveIcon },
  { id: "predict", label: "Predict", Icon: TargetIcon },
  { id: "chat", label: "Chat", Icon: ChatIcon },
  { id: "ask", label: "Ask", Icon: AskIcon },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function MatchCentre({ matchId }: { matchId: string }) {
  const auth = useSyncExternalStore(
    subscribeAuth,
    getStoredAuthSnapshot,
    getServerAuthSnapshot,
  );

  if (auth === undefined) return <PageSkeleton />;

  return <MatchCentreInner matchId={matchId} auth={auth} />;
}

function MatchCentreInner({
  matchId,
  auth,
}: {
  matchId: string;
  auth: StoredAuth | null;
}) {
  const token = auth?.token ?? null;
  const {
    match,
    balls,
    leaderboard,
    chat,
    summaries,
    connection,
    loading,
    bootError,
    reload,
    refreshMatch,
    addChatMessage,
  } = useMatchStream(matchId, token);
  const [tab, setTab] = useState<TabId>("live");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleAuthExpired(): void {
    saveAuth(null);
  }

  function handleTabsKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const currentIndex = TABS.findIndex((item) => item.id === tab);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    else return;
    event.preventDefault();
    const next = TABS[nextIndex];
    setTab(next.id);
    tabRefs.current[nextIndex]?.focus();
  }

  if (!match) {
    if (bootError || connection === "error") {
      return (
        <ErrorScreen message={bootError ?? "Could not load the match."} onRetry={reload} />
      );
    }
    return <PageSkeleton />;
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-bg">
      <ScoreHeader match={match} connection={connection} auth={auth} />

      <main className="mx-auto w-full max-w-lg flex-1 px-4 pb-28 pt-4">
        {bootError && connection === "error" ? (
          <div
            role="alert"
            className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-ball bg-ballsoft px-3.5 py-2.5 text-[13px] font-medium text-ink"
          >
            <span>Live updates stopped: {bootError}</span>
            <button
              type="button"
              onClick={reload}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-ball px-2.5 py-1 text-xs font-semibold text-ball transition hover:bg-ball hover:text-surface"
            >
              <RefreshIcon width={13} height={13} />
              Reconnect
            </button>
          </div>
        ) : connection === "offline" || connection === "reconnecting" ? (
          <p
            role="status"
            className="mb-3 rounded-xl border border-line bg-ambersoft px-3.5 py-2 text-xs font-medium leading-relaxed text-ink"
          >
            {connection === "offline"
              ? "You're offline — showing the last known score. It will catch up when you're back."
              : "Connection lost. Reconnecting automatically…"}
          </p>
        ) : null}

        {loading && !bootError ? (
          <p className="mb-3 text-xs text-muted" role="status">
            Updating match details…
          </p>
        ) : null}

        <div className="mb-4">
          <Scoreboard match={match} />
        </div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} tabIndex={-1}>
          {tab === "live" ? <LiveTab match={match} balls={balls} summaries={summaries} /> : null}
          {tab === "predict" ? (
            <PredictTab
              match={match}
              auth={auth}
              leaderboard={leaderboard}
              onSaved={refreshMatch}
              onAuthExpired={handleAuthExpired}
            />
          ) : null}
          {tab === "chat" ? (
            <ChatTab
              matchId={match.id}
              messages={chat}
              auth={auth}
              onMessage={addChatMessage}
              onAuthExpired={handleAuthExpired}
            />
          ) : null}
          {tab === "ask" ? <AskTab matchId={match.id} /> : null}
        </div>
      </main>

      <nav
        aria-label="Match centre sections"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/85"
      >
        <div
          role="tablist"
          aria-label="Match centre tabs"
          onKeyDown={handleTabsKeyDown}
          className="mx-auto grid w-full max-w-lg grid-cols-4 px-2 pb-[max(0.4rem,env(safe-area-inset-bottom))] pt-1.5"
        >
          {TABS.map((item, index) => {
            const selected = tab === item.id;
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                id={`tab-${item.id}`}
                aria-selected={selected}
                aria-controls={selected ? `panel-${item.id}` : undefined}
                tabIndex={selected ? 0 : -1}
                onClick={() => setTab(item.id)}
                className={cx(
                  "relative flex flex-col items-center gap-0.5 rounded-xl px-2 pb-1.5 pt-2 text-[11px] font-semibold transition",
                  selected ? "text-brand" : "text-muted hover:text-ink",
                )}
              >
                {selected ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-6 -top-1.5 h-0.5 rounded-full bg-brand"
                  />
                ) : null}
                <Icon width={20} height={20} strokeWidth={selected ? 2.2 : 1.8} />
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div
      className="mx-auto flex min-h-dvh w-full max-w-lg flex-col bg-bg"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Loading the match centre…</span>
      <div className="border-b border-line bg-surface px-4 py-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-surface2 motion-safe:animate-pulse" />
            <div className="h-5 w-24 rounded-md bg-surface2 motion-safe:animate-pulse" />
          </div>
          <div className="h-9 w-9 rounded-full bg-surface2 motion-safe:animate-pulse" />
        </div>
      </div>
      <div className="space-y-4 px-4 pt-4">
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <div className="border-b border-line px-4 py-3">
            <div className="h-3.5 w-40 rounded bg-surface2 motion-safe:animate-pulse" />
          </div>
          <div className="space-y-0">
            <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-9 rounded-lg bg-surface2 motion-safe:animate-pulse" />
                <div className="h-4 w-28 rounded bg-surface2 motion-safe:animate-pulse" />
              </div>
              <div className="h-5 w-20 rounded bg-surface2 motion-safe:animate-pulse" />
            </div>
            <div className="flex items-center justify-between px-4 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-9 rounded-lg bg-surface2 motion-safe:animate-pulse" />
                <div className="h-4 w-24 rounded bg-surface2 motion-safe:animate-pulse" />
              </div>
              <div className="h-4 w-16 rounded bg-surface2 motion-safe:animate-pulse" />
            </div>
          </div>
        </div>
        <div className="h-24 rounded-2xl border border-line bg-surface shadow-card" />
        <div className="h-36 rounded-2xl border border-line bg-surface shadow-card" />
        <div className="h-16 rounded-2xl border border-line bg-surface shadow-card" />
      </div>
    </div>
  );
}

function ErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col items-center justify-center bg-bg px-4 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ballsoft text-ball">
        <span className="h-2.5 w-2.5 rounded-full bg-ball" aria-hidden="true" />
      </span>
      <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.14em] text-brand">
        Krikbuzz Live
      </p>
      <h1 className="mt-1.5 text-xl font-bold tracking-tight text-ink">
        We couldn&apos;t load this match
      </h1>
      <p role="alert" className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
        {message}
      </p>
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-brandink transition hover:opacity-90"
        >
          <RefreshIcon width={15} height={15} />
          Try again
        </button>
        <Link
          href="/"
          className="rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink transition hover:border-line2"
        >
          Home
        </Link>
      </div>
    </div>
  );
}
