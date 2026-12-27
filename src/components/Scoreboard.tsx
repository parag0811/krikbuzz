import type { ReactNode } from "react";
import type { MatchDetail } from "@/lib/types";
import { cx } from "@/lib/format";

const TOTAL_BALLS = 36;
const WICKETS_PER_INNINGS = 3;

function teamTint(index: number): string {
  return index === 0 ? "bg-brandsoft text-brand" : "bg-skysoft text-sky";
}

function resultLine(match: MatchDetail): string | null {
  if (match.status === "live") return null;
  if (match.innings < 2 || match.target === null) return null;
  const chasing = match.teams[1]?.short ?? "Chasing side";
  const defending = match.teams[0]?.short ?? "Defending side";
  if (match.score.runs >= match.target) {
    const left = Math.max(0, WICKETS_PER_INNINGS - match.score.wickets);
    return `${chasing} won with ${left} wicket${left === 1 ? "" : "s"} in hand`;
  }
  const margin = match.target - 1 - match.score.runs;
  return `${defending} won by ${margin} run${margin === 1 ? "" : "s"}`;
}

export function Scoreboard({ match }: { match: MatchDetail }) {
  const isChasing = match.innings >= 2 && match.target !== null;
  const targetReached = isChasing && match.score.runs >= (match.target ?? 0);
  const runsNeeded = isChasing ? Math.max(0, (match.target ?? 0) - match.score.runs) : 0;
  const ballsLeft = Math.max(0, TOTAL_BALLS - match.score.legalBalls);
  const requiredRate = isChasing && ballsLeft > 0 ? (runsNeeded * 6) / ballsLeft : null;
  const result = resultLine(match);

  return (
    <section
      aria-label="Scoreboard"
      className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h1 className="truncate text-[13px] font-semibold tracking-tight text-ink">{match.name}</h1>
        <span className="shrink-0 text-[11px] font-medium text-muted">
          Innings {match.innings} of {match.teams.length}
        </span>
      </div>

      <ul>
        {match.teams.map((team, index) => {
          const teamInnings = index + 1;
          const isBatting = teamInnings === match.innings;
          let right: ReactNode;
          if (isBatting) {
            right = (
              <p
                className="flex items-baseline gap-1.5 font-mono text-xl font-bold tabular-nums text-ink"
                aria-live="polite"
                aria-atomic="true"
              >
                {match.score.runs}
                <span className="text-muted">/</span>
                {match.score.wickets}
                <span className="text-xs font-medium text-muted">({match.score.overs} ov)</span>
              </p>
            );
          } else if (isChasing) {
            right = (
              <p className="font-mono text-sm font-semibold tabular-nums text-muted">
                Target {match.target}
              </p>
            );
          } else {
            right = <p className="text-xs font-medium text-faint">Yet to bat</p>;
          }

          return (
            <li
              key={team.name}
              className={cx(
                "flex items-center justify-between gap-3 px-4 py-2.5",
                index === 0 && "border-b border-line",
                isBatting && "bg-surface",
              )}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={cx(
                    "flex h-8 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold tracking-wide",
                    teamTint(index),
                  )}
                  aria-hidden="true"
                >
                  {team.short}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{team.name}</p>
                  <p className="text-[11px] text-muted">
                    {isBatting
                      ? "Batting"
                      : teamInnings < match.innings
                        ? "Innings complete"
                        : match.innings === 1
                          ? "Fielding"
                          : "Yet to bat"}
                  </p>
                </div>
              </div>
              <div className="shrink-0 text-right">{right}</div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-surface2/60 px-4 py-2 text-[11px] font-medium text-muted">
        <span>
          CRR <span className="font-mono font-semibold tabular-nums text-ink">{match.score.runRate.toFixed(2)}</span>
        </span>
        {isChasing && !targetReached && match.status === "live" ? (
          <>
            <span>
              Need{" "}
              <span className="font-mono font-semibold tabular-nums text-ink">{runsNeeded}</span> from{" "}
              <span className="font-mono font-semibold tabular-nums text-ink">{ballsLeft}</span> balls
            </span>
            {requiredRate !== null ? (
              <span>
                RRR{" "}
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {requiredRate.toFixed(2)}
                </span>
              </span>
            ) : null}
          </>
        ) : null}
        {targetReached && match.status === "live" ? (
          <span className="font-semibold text-brand">Target reached</span>
        ) : null}
        {result ? <span className="font-semibold text-ink">{result}</span> : null}
      </div>
    </section>
  );
}
