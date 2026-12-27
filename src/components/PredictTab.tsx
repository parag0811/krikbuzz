"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ApiError, api, type StoredAuth } from "@/lib/api";
import type { LeaderboardEntry, MatchDetail, Prediction } from "@/lib/types";
import { battingTeamName, cx } from "@/lib/format";

const BUCKET_CHOICES = [
  { label: "0-5", hint: "0 to 5 runs" },
  { label: "6-10", hint: "6 to 10 runs" },
  { label: "11+", hint: "11 or more" },
];

type Notice = { tone: "ok" | "error"; text: string };

type Props = {
  match: MatchDetail;
  auth: StoredAuth | null;
  leaderboard: LeaderboardEntry[];
  onSaved: () => Promise<void>;
  onAuthExpired: () => void;
};

function pointsChip(prediction: Pick<Prediction, "scored" | "points">) {
  if (!prediction.scored) {
    return (
      <span className="shrink-0 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-muted">
        Pending
      </span>
    );
  }
  if (prediction.points >= 10) {
    return (
      <span className="shrink-0 rounded-full bg-brand px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-brandink">
        +{prediction.points} pts
      </span>
    );
  }
  if (prediction.points > 0) {
    return (
      <span className="shrink-0 rounded-full bg-ambersoft px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-amber">
        +{prediction.points} pts
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded-full border border-line bg-surface2 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-muted">
      0 pts
    </span>
  );
}

export function PredictTab({ match, auth, leaderboard, onSaved, onAuthExpired }: Props) {
  const window = match.nextPrediction;
  const predictions = useMemo(() => match.myPredictions ?? [], [match.myPredictions]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<(Notice & { key: string }) | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const prevScoredRef = useRef<Map<string, { scored: boolean; points: number }>>(new Map());

  const windowKey = window ? `${match.cycle}:${window.innings}:${window.over}` : "";
  const visibleNotice = notice && notice.key === windowKey ? notice : null;
  const myPick = window
    ? predictions.find(
        (prediction) =>
          prediction.cycle === match.cycle &&
          prediction.innings === window.innings &&
          prediction.over === window.over,
      )
    : undefined;

  useEffect(() => {
    const prev = prevScoredRef.current;
    const next = new Map<string, { scored: boolean; points: number }>();
    const newlyScored: Prediction[] = [];
    for (const prediction of predictions) {
      next.set(prediction.id, { scored: prediction.scored, points: prediction.points });
      const old = prev.get(prediction.id);
      if (old && !old.scored && prediction.scored) newlyScored.push(prediction);
    }
    prevScoredRef.current = next;
    if (newlyScored.length === 0) return;
    const scored = newlyScored[newlyScored.length - 1];
    const timer = setTimeout(() => {
      setToast(
        scored.points > 0
          ? `You scored +${scored.points} points on over ${scored.over}!`
          : `Over ${scored.over} finished outside your pick. 0 points.`,
      );
    }, 0);
    return () => clearTimeout(timer);
  }, [predictions]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  async function chooseBucket(label: string): Promise<void> {
    if (!auth || !window || busy) return;
    setBusy(label);
    setNotice(null);
    try {
      const res = await api<{ prediction: Prediction }>(
        `/api/matches/${encodeURIComponent(match.id)}/predictions`,
        {
          method: "POST",
          token: auth.token,
          body: { innings: window.innings, over: window.over, bucket: label },
        },
      );
      setNotice({
        key: windowKey,
        tone: "ok",
        text: `Locked in: ${res.prediction.bucket} runs for over ${window.over}.`,
      });
      await onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          onAuthExpired();
          setNotice({ key: windowKey, tone: "error", text: "Your session expired. Please sign in again." });
        } else if (err.status === 409) {
          setNotice({
            key: windowKey,
            tone: "error",
            text: "That prediction window just closed. Refreshing the latest over…",
          });
          await onSaved();
        } else if (err.status === 429) {
          setNotice({
            key: windowKey,
            tone: "error",
            text: `Slow down — try again in ${err.retryAfter ?? 10}s.`,
          });
        } else {
          setNotice({ key: windowKey, tone: "error", text: err.message });
        }
      } else {
        setNotice({ key: windowKey, tone: "error", text: "Could not save your prediction. Try again." });
      }
    } finally {
      setBusy(null);
    }
  }

  const recentPicks = predictions.slice(0, 5);

  return (
    <div className="space-y-5">
      <div aria-live="polite" role="status" className="empty:hidden">
        {toast ? (
          <div className="rounded-xl border border-brand bg-brandsoft px-3.5 py-2.5 text-sm font-semibold text-ink">
            {toast}
          </div>
        ) : null}
      </div>

      <section
        aria-labelledby="predict-heading"
        className="rounded-2xl border border-line bg-surface p-4 shadow-card"
      >
        {window ? (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-brand">
                  Innings {window.innings} · {battingTeamName(match.teams, window.innings)} batting
                </p>
                <h2 id="predict-heading" className="mt-1 text-xl font-bold tracking-tight text-ink">
                  Predict over {window.over}
                </h2>
              </div>
              <span className="shrink-0 rounded-full bg-brandsoft px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-brand">
                Open
              </span>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              How many runs will this over produce in total? Extras count towards the over. Your
              pick locks on the first ball.
            </p>

            {!auth ? (
              <div className="mt-4 rounded-xl border border-dashed border-line2 bg-surface2 p-4 text-center">
                <p className="text-sm font-medium text-ink">
                  Sign in to predict this over and join the leaderboard.
                </p>
                <Link
                  href="/login"
                  className="mt-3 inline-flex items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-brandink transition hover:opacity-90"
                >
                  Sign in to play
                </Link>
              </div>
            ) : myPick ? (
              <div className="mt-4 rounded-xl border border-line bg-brandsoft p-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-brand">
                  Locked in
                </p>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                  <p className="font-mono text-3xl font-bold tabular-nums tracking-tight text-ink">
                    {myPick.bucket}
                  </p>
                  <p className="text-sm font-medium text-ink">runs on over {window.over}</p>
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  {pointsChip(myPick)}
                  <span className="text-xs text-muted">
                    {myPick.scored
                      ? "Scored after this over."
                      : "Points land as soon as the over is complete."}
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-4">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
                  Pick the over total
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {BUCKET_CHOICES.map((choice) => (
                    <button
                      key={choice.label}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void chooseBucket(choice.label)}
                      className="group flex flex-col items-center justify-center rounded-xl border border-line bg-surface2 px-2 py-4 transition hover:border-brand hover:bg-brandsoft active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="font-mono text-2xl font-bold tabular-nums tracking-tight text-ink group-hover:text-brand">
                        {busy === choice.label ? "…" : choice.label}
                      </span>
                      <span className="mt-1 text-[11px] font-medium text-muted">{choice.hint}</span>
                    </button>
                  ))}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-faint">
                  <span>Exact = 10 pts</span>
                  <span>Neighbouring bucket = 3 pts</span>
                  <span>Else = 0 pts</span>
                </div>
              </div>
            )}

            {visibleNotice ? (
              <p
                role={visibleNotice.tone === "error" ? "alert" : "status"}
                className={cx(
                  "mt-3 rounded-lg px-3 py-2 text-[13px] font-medium",
                  visibleNotice.tone === "ok"
                    ? "bg-brandsoft text-brand"
                    : "bg-ballsoft text-ball",
                )}
              >
                {visibleNotice.text}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-faint">
              Predictions
            </p>
            <h2 id="predict-heading" className="mt-1 text-xl font-bold tracking-tight text-ink">
              Nothing open right now
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              {match.status !== "live"
                ? "The match is between innings. A new prediction window opens as soon as the next innings starts."
                : "This over is already under way. The window for the next over opens the moment this one ends."}
            </p>
            {visibleNotice ? (
              <p role="alert" className="mt-3 rounded-lg bg-ballsoft px-3 py-2 text-[13px] font-medium text-ball">
                {visibleNotice.text}
              </p>
            ) : null}
          </>
        )}
      </section>

      {auth && recentPicks.length > 0 ? (
        <section aria-labelledby="my-picks-heading">
          <h2
            id="my-picks-heading"
            className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-faint"
          >
            Your picks
          </h2>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
            {recentPicks.map((pick) => (
              <li key={pick.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0 text-[13px] text-muted">
                  <span className="font-mono text-xs tabular-nums">
                    Inn {pick.innings} · Over {pick.over}
                  </span>{" "}
                  · <span className="font-semibold text-ink">{pick.bucket} runs</span>
                </span>
                {pointsChip(pick)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="leaderboard-heading">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h2
            id="leaderboard-heading"
            className="text-[11px] font-bold uppercase tracking-[0.12em] text-faint"
          >
            Leaderboard
          </h2>
          <span className="text-[11px] text-faint">Points add up across cycles</span>
        </div>
        {leaderboard.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line2 bg-surface p-4 text-center text-[13px] text-muted">
            No points yet. Predict an over to be the first on the board.
          </p>
        ) : (
          <ol className="space-y-1.5">
            {leaderboard.map((entry) => {
              const isMe = auth?.user.id === entry.userId;
              return (
                <li
                  key={entry.userId}
                  className={cx(
                    "flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5",
                    isMe
                      ? "border-brand bg-brandsoft"
                      : "border-line bg-surface",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cx(
                        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold tabular-nums",
                        entry.rank === 1
                          ? "bg-brand text-brandink"
                          : "bg-surface2 text-muted",
                      )}
                    >
                      {entry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {entry.name}
                        {isMe ? <span className="font-medium text-brand"> (you)</span> : null}
                      </p>
                      <p className="text-[11px] text-muted">
                        {entry.correct} exact · {entry.predictions} pick
                        {entry.predictions === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-base font-bold tabular-nums text-ink">
                    {entry.points}
                    <span className="ml-1 font-sans text-[11px] font-medium text-muted">pts</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
