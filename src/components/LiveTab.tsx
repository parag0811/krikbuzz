"use client";

import { useMemo, useState } from "react";
import type { BallMessage, InningsSummary, MatchDetail } from "@/lib/types";
import { ballSymbol, cx, formatTime } from "@/lib/format";
import { ShieldIcon } from "./icons";

type Props = {
  match: MatchDetail;
  balls: BallMessage[];
  summaries: InningsSummary[];
};

function tokenTone(ball: BallMessage): string {
  if (ball.wicket) return "border-ball bg-ball text-surface";
  if (ball.extraType === "wide") return "border-line bg-ambersoft text-amber";
  if (ball.runs >= 4) return "border-brand bg-brand text-brandink";
  return "border-line bg-surface2 text-ink";
}

function badgeTone(ball: BallMessage): string {
  return tokenTone(ball);
}

function CommentaryLine({ ball }: { ball: BallMessage }) {
  if (ball.commentary) {
    return <p className="text-[13px] leading-relaxed text-muted">{ball.commentary}</p>;
  }
  return (
    <p className="flex items-center gap-1.5 text-[13px] text-faint">
      <span className="h-1.5 w-1.5 rounded-full bg-faint motion-safe:animate-pulse" aria-hidden="true" />
      Writing commentary
    </p>
  );
}

export function LiveTab({ match, balls, summaries }: Props) {
  const cycleBalls = useMemo(
    () => balls.filter((ball) => ball.cycle === match.cycle),
    [balls, match.cycle],
  );
  const inningsBalls = useMemo(
    () => cycleBalls.filter((ball) => ball.innings === match.innings),
    [cycleBalls, match.innings],
  );
  const latest = cycleBalls[cycleBalls.length - 1];
  const feed = useMemo(() => [...cycleBalls].reverse().slice(0, 60), [cycleBalls]);

  const currentOver =
    inningsBalls.length > 0
      ? inningsBalls[inningsBalls.length - 1]!.over
      : Math.floor(match.score.legalBalls / 6) + 1;
  const overBalls = inningsBalls.filter((ball) => ball.over === currentOver);
  const overRuns = overBalls.reduce((sum, ball) => sum + ball.runs, 0);

  const latestSummary = summaries
    .filter((summary) => summary.cycle === match.cycle)
    .sort((a, b) => a.innings - b.innings)
    .at(-1);
  const summaryKey = latestSummary ? `${latestSummary.cycle}:${latestSummary.innings}` : "";
  const [dismissed, setDismissed] = useState<string[]>([]);
  const showSummary = Boolean(latestSummary && !dismissed.includes(summaryKey));

  return (
    <div className="space-y-4">
      {latest?.wicket ? (
        <p className="sr-only" aria-live="assertive">
          Wicket! {latest.batter} is out, {latest.wicketType ?? "bowled"} by {latest.bowler}.
        </p>
      ) : null}

      {match.status !== "live" ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-line bg-ambersoft p-4"
        >
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber/15 text-amber">
            <span className="h-2 w-2 rounded-full bg-amber" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold text-ink">Match complete</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
              A fresh cycle starts in a few seconds — the feed, picks and chat continue on their
              own.
            </p>
          </div>
        </div>
      ) : null}

      {showSummary && latestSummary ? (
        <section
          aria-label="Innings summary"
          className="rounded-2xl border border-line bg-surface p-4 shadow-card"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-brand">
                Innings {latestSummary.innings} · Summary
              </p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {latestSummary.battingTeam}{" "}
                <span className="font-mono tabular-nums">
                  {latestSummary.score.runs}/{latestSummary.score.wickets}
                </span>{" "}
                <span className="font-normal text-muted">
                  ({latestSummary.score.overs} ov)
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDismissed((prev) => [...prev, summaryKey])}
              className="shrink-0 rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-line2 hover:text-ink"
            >
              Dismiss
            </button>
          </div>
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-ink">{latestSummary.summary}</p>
          {latestSummary.highlights.length > 0 ? (
            <ul className="mt-3 space-y-1.5">
              {latestSummary.highlights.map((highlight, index) => (
                <li key={index} className="flex gap-2 text-[13px] leading-relaxed text-muted">
                  <span
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
                    aria-hidden="true"
                  />
                  <span>{highlight}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-3 flex items-center gap-1.5 border-t border-line pt-2.5 text-[11px] font-medium text-faint">
            <ShieldIcon width={13} height={13} />
            Generated from stored match data
          </p>
        </section>
      ) : null}

      <section
        aria-label={`Over ${currentOver} so far`}
        className="rounded-2xl border border-line bg-surface p-4 shadow-card"
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold text-ink">
            This over <span className="font-mono text-muted">· {currentOver}</span>
          </h2>
          <span className="font-mono text-xs tabular-nums text-muted">
            {overBalls.length === 0 ? "Yet to bowl" : `${overRuns} run${overRuns === 1 ? "" : "s"}`}
          </span>
        </div>
        {overBalls.length === 0 ? (
          <p className="mt-2.5 text-[13px] text-muted">No deliveries bowled in this over yet.</p>
        ) : (
          <ol className="mt-3 flex flex-wrap gap-2" aria-label="Deliveries in this over">
            {overBalls.map((ball) => (
              <li key={ball.seq}>
                <span
                  className={cx(
                    "flex h-9 min-w-9 items-center justify-center rounded-full border px-1.5 font-mono text-xs font-bold tabular-nums",
                    tokenTone(ball),
                  )}
                  title={`Over ${ball.over - 1}.${ball.ballInOver}: ${ball.text}`}
                >
                  {ballSymbol(ball)}
                  <span className="sr-only">: {ball.text}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {!latest ? (
        <div className="rounded-2xl border border-dashed border-line2 bg-surface p-8 text-center">
          <p className="text-sm font-semibold text-ink">
            {match.status === "live"
              ? "No balls yet. The first ball is coming."
              : "That is the end of this cycle."}
          </p>
          <p className="mt-1 text-[13px] text-muted">
            The feed updates on its own — there is nothing to refresh.
          </p>
        </div>
      ) : (
        <>
          <section
            aria-label="Latest delivery"
            className="rounded-2xl border border-line bg-surface p-4 shadow-card"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-faint">
                Latest delivery
              </p>
              <p className="font-mono text-[11px] tabular-nums text-muted">
                Over {latest.over - 1}.{latest.ballInOver} · Inn {latest.innings}
              </p>
            </div>
            <div className="mt-3 flex items-start gap-3.5">
              <span
                className={cx(
                  "flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border font-mono text-2xl font-bold tabular-nums",
                  badgeTone(latest),
                )}
                aria-label={`${latest.runs} run${latest.runs === 1 ? "" : "s"} on this ball${
                  latest.extraType ? `, ${latest.extraType}` : ""
                }${latest.wicket ? ", wicket" : ""}`}
              >
                {ballSymbol(latest)}
              </span>
              <div className="min-w-0">
                <p className="text-[15px] font-semibold leading-snug text-ink">{latest.text}</p>
                <p className="mt-1 font-mono text-xs tabular-nums text-muted">
                  {latest.score.runs}/{latest.score.wickets} after {latest.score.overs} ov
                </p>
              </div>
            </div>
            <div className="mt-3.5 min-h-5 border-t border-line pt-3">
              <CommentaryLine ball={latest} />
            </div>
          </section>

          <section aria-labelledby="ball-feed-heading">
            <div className="mb-2 flex items-baseline justify-between px-0.5">
              <h2 id="ball-feed-heading" className="text-sm font-semibold text-ink">
                Ball by ball
              </h2>
              <span className="text-[11px] text-faint">Newest first</span>
            </div>
            <ol
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-label="Ball feed, newest first"
              className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card"
            >
              {feed.map((ball) => (
                <li
                  key={ball.seq}
                  className={cx("flex gap-3 px-4 py-3", ball.wicket && "bg-ballsoft/60")}
                >
                  <span
                    className={cx(
                      "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border font-mono text-[13px] font-bold tabular-nums",
                      badgeTone(ball),
                    )}
                    aria-hidden="true"
                  >
                    {ballSymbol(ball)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-mono text-[11px] tabular-nums text-muted">
                        {ball.over - 1}.{ball.ballInOver}
                        <span className="ml-1.5 font-sans font-medium text-faint">
                          Inn {ball.innings}
                        </span>
                      </p>
                      <time
                        dateTime={ball.createdAt}
                        className="shrink-0 font-mono text-[10px] tabular-nums text-faint"
                      >
                        {formatTime(ball.createdAt)}
                      </time>
                    </div>
                    <p className="mt-0.5 text-[13.5px] font-medium leading-snug text-ink">
                      {ball.text}
                    </p>
                    <div className="mt-1">
                      <CommentaryLine ball={ball} />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </div>
  );
}
