import { Prisma, type Ball } from "@prisma/client";
import { prisma } from "./db";
import { bus } from "./bus";
import { HttpError } from "./http";
import { llmComplete, numbersIn } from "./ai";
import {
  OVERS_PER_INNINGS,
  WICKETS_PER_INNINGS,
  nextPrediction,
  oversText,
  runRate,
} from "./cricket";
import { DEMO_TEAMS, type TeamInfo } from "./demoData";

function teamsOf(teamsJson: unknown): TeamInfo[] {
  if (Array.isArray(teamsJson) && teamsJson.length >= 2) {
    const ok = teamsJson.every(
      (team) =>
        team &&
        typeof team === "object" &&
        Array.isArray((team as { players?: unknown }).players),
    );
    if (ok) return teamsJson as unknown as TeamInfo[];
  }
  return DEMO_TEAMS;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type MatchFacts = {
  matchId: string;
  matchName: string;
  teams: TeamInfo[];
  status: string;
  cycle: number;
  innings: number;
  score: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
  };
  target: number | null;
  nextPrediction: { innings: number; over: number } | null;
  inningsScores: { innings: number; battingTeam: string; runs: number; wickets: number; overs: string }[];
  batters: { name: string; runs: number; balls: number; fours: number; sixes: number }[];
  topWicketTakers: { name: string; wickets: number }[];
  lastWicket: {
    batter: string;
    bowler: string;
    wicketType: string | null;
    over: number;
    ballInOver: number;
    score: string;
  } | null;
  bestOver: { innings: number; over: number; runs: number } | null;
  recentBalls: {
    seq: number;
    over: number;
    ballInOver: number;
    batter: string;
    bowler: string;
    runs: number;
    extras: number;
    wicket: boolean;
    text: string;
  }[];
  leaderboardTop: { rank: number; name: string; points: number; correct: number }[];
  summaries: unknown[];
};

export async function buildMatchFacts(matchId: string): Promise<MatchFacts> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw new HttpError(404, "Match not found");

  const teams = teamsOf(match.teams);
  const balls = await prisma.ball.findMany({
    where: { matchId, seq: { gte: match.cycleStartSeq } },
    orderBy: { seq: "asc" },
  });

  const batterMap = new Map<
    string,
    { name: string; runs: number; balls: number; fours: number; sixes: number }
  >();
  const bowlerMap = new Map<string, number>();
  const inningsMap = new Map<number, { runs: number; wickets: number; legalBalls: number }>();
  const overMap = new Map<string, { innings: number; over: number; runs: number }>();
  let lastWicket: MatchFacts["lastWicket"] = null;

  for (const ball of balls) {
    const batter = batterMap.get(ball.batter) ?? {
      name: ball.batter,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
    };
    batter.runs += ball.batterRuns;
    if (ball.legal) batter.balls += 1;
    if (ball.batterRuns === 4) batter.fours += 1;
    if (ball.batterRuns === 6) batter.sixes += 1;
    batterMap.set(ball.batter, batter);

    if (ball.wicket) {
      bowlerMap.set(ball.bowler, (bowlerMap.get(ball.bowler) ?? 0) + 1);
      lastWicket = {
        batter: ball.batter,
        bowler: ball.bowler,
        wicketType: ball.wicketType,
        over: ball.over,
        ballInOver: ball.ballInOver,
        score: `${ball.scoreRuns}/${ball.scoreWickets}`,
      };
    }

    const innings = inningsMap.get(ball.innings) ?? { runs: 0, wickets: 0, legalBalls: 0 };
    innings.runs += ball.runs;
    innings.wickets += ball.wicket ? 1 : 0;
    innings.legalBalls += ball.legal ? 1 : 0;
    inningsMap.set(ball.innings, innings);

    const overKey = `${ball.innings}:${ball.over}`;
    const overEntry = overMap.get(overKey) ?? {
      innings: ball.innings,
      over: ball.over,
      runs: 0,
    };
    overEntry.runs += ball.runs;
    overMap.set(overKey, overEntry);
  }

  const inningsScores = [...inningsMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([innings, data]) => ({
      innings,
      battingTeam: teams[innings - 1]?.name ?? `Team ${innings}`,
      runs: data.runs,
      wickets: data.wickets,
      overs: oversText(data.legalBalls),
    }));

  const batters = [...batterMap.values()].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls || a.name.localeCompare(b.name),
  );

  const topWicketTakers = [...bowlerMap.entries()]
    .map(([name, wickets]) => ({ name, wickets }))
    .sort((a, b) => b.wickets - a.wickets || a.name.localeCompare(b.name));

  const bestOverEntry = [...overMap.values()].sort(
    (a, b) => b.runs - a.runs || a.innings - b.innings || a.over - b.over,
  )[0];

  const predictionTotals = await prisma.prediction.groupBy({
    by: ["userId"],
    where: { matchId, scored: true },
    _sum: { points: true },
  });
  const correctRows = await prisma.prediction.groupBy({
    by: ["userId"],
    where: { matchId, scored: true, points: 10 },
    _count: { _all: true },
  });
  const correctMap = new Map(correctRows.map((row) => [row.userId, row._count._all]));
  const userIds = predictionTotals.map((row) => row.userId);
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
    : [];
  const nameMap = new Map(users.map((user) => [user.id, user.name]));
  const leaderboardTop = predictionTotals
    .map((row) => ({
      name: nameMap.get(row.userId) ?? "Fan",
      points: row._sum.points ?? 0,
      correct: correctMap.get(row.userId) ?? 0,
    }))
    .sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name))
    .slice(0, 5)
    .map((row, index) => ({ rank: index + 1, ...row }));

  return {
    matchId: match.id,
    matchName: match.name,
    teams,
    status: match.status,
    cycle: match.cycle,
    innings: match.innings,
    score: {
      runs: match.runs,
      wickets: match.wickets,
      legalBalls: match.legalBalls,
      overs: oversText(match.legalBalls),
      runRate: runRate(match.runs, match.legalBalls),
    },
    target: match.target,
    nextPrediction: nextPrediction(match),
    inningsScores,
    batters,
    topWicketTakers,
    lastWicket,
    bestOver: bestOverEntry ?? null,
    recentBalls: balls.slice(-5).map((ball) => ({
      seq: ball.seq,
      over: ball.over,
      ballInOver: ball.ballInOver,
      batter: ball.batter,
      bowler: ball.bowler,
      runs: ball.runs,
      extras: ball.extras,
      wicket: ball.wicket,
      text: ball.text,
    })),
    leaderboardTop,
    summaries: Array.isArray(match.summaries) ? match.summaries : [],
  };
}

function teamForInnings(facts: MatchFacts, innings: number): string {
  return facts.teams[Math.min(Math.max(innings, 1), facts.teams.length) - 1]?.name ?? "Batting team";
}

function describeResult(facts: MatchFacts): string {
  if (facts.innings >= 2 && facts.target !== null) {
    const chasing = facts.teams[1]?.name ?? "Chasing side";
    const defending = facts.teams[0]?.name ?? "Defending side";
    if (facts.score.runs >= facts.target) {
      const wicketsLeft = Math.max(0, WICKETS_PER_INNINGS - facts.score.wickets);
      return `${chasing} won by ${plural(wicketsLeft, "wicket")}, reaching ${facts.score.runs}/${facts.score.wickets} in ${facts.score.overs} overs.`;
    }
    const margin = Math.max(0, facts.target - 1 - facts.score.runs);
    return `${defending} won by ${plural(margin, "run")}, defending ${facts.target - 1}.`;
  }
  const team = teamForInnings(facts, facts.innings);
  return `${team} are ${facts.score.runs}/${facts.score.wickets} after ${facts.score.overs} overs.`;
}

function findBatter(question: string, facts: MatchFacts): MatchFacts["batters"][number] | null {
  const q = question.toLowerCase();
  for (const batter of facts.batters) {
    const full = batter.name.toLowerCase();
    const lastName = full.split(/\s+/).filter(Boolean).pop() ?? full;
    if (q.includes(full)) return batter;
    if (lastName.length >= 3 && new RegExp(`\\b${escapeRegExp(lastName)}\\b`).test(q)) {
      return batter;
    }
  }
  return null;
}

function answerIntent(question: string, facts: MatchFacts): string | null {
  const q = question.toLowerCase().trim();

  if (/\b(top\s*scorer|highest\s*scorer|highest\s*run\s*getter|leading\s*(run[-\s]*)?scorer|most\s+runs|best\s+batter|who\s+has\s+the\s+most\s+runs|who\s+scored\s+the\s+most)\b/.test(q)) {
    const top = facts.batters[0];
    if (!top) return "No balls have been bowled yet in this match, so there is no top scorer.";
    if (top.runs === 0) return "No batter has scored runs yet in this match.";
    return `${top.name} is the top scorer with ${plural(top.runs, "run")} from ${plural(top.balls, "ball")}, including ${plural(top.fours, "four")} and ${plural(top.sixes, "six")}.`;
  }

  if (/\b(most\s+wickets|top\s+wicket|leading\s+wicket|best\s+bowler|highest\s+wicket)\b/.test(q)) {
    const top = facts.topWicketTakers[0];
    if (!top) return "No wickets have fallen yet in this match.";
    return `${top.name} has taken the most wickets: ${plural(top.wickets, "wicket")}.`;
  }

  if (/\b(most\s+sixes|total\s+sixes|how\s+many\s+sixes|number\s+of\s+sixes)\b/.test(q)) {
    const total = facts.batters.reduce((sum, batter) => sum + batter.sixes, 0);
    if (total === 0) return "No sixes have been hit in this match yet.";
    const top = [...facts.batters].sort((a, b) => b.sixes - a.sixes)[0];
    return `${plural(total, "six")} have been hit in this match. ${top.name} leads with ${plural(top.sixes, "six")}.`;
  }

  const batter = findBatter(question, facts);
  if (batter) {
    return `${batter.name} has scored ${plural(batter.runs, "run")} from ${plural(batter.balls, "ball")} in this match, with ${plural(batter.fours, "four")} and ${plural(batter.sixes, "six")}.`;
  }

  if (/\b(best\s+over|highest[-\s]*scoring\s+over|most\s+runs\s+in\s+an\s+over|biggest\s+over)\b/.test(q)) {
    if (!facts.bestOver) return "No balls have been bowled yet in this match.";
    const order = facts.bestOver.innings === 1 ? "first" : "second";
    return `The highest-scoring over so far is over ${facts.bestOver.over} of the ${order} innings, with ${plural(facts.bestOver.runs, "run")}.`;
  }

  if (/\b(leaderboard|top\s+fan|prediction\s+leader|highest\s+points|who\s+is\s+leading\s+the\s+leaderboard)\b/.test(q)) {
    const top = facts.leaderboardTop[0];
    if (!top) return "No predictions have been scored yet in this match, so the leaderboard is empty.";
    return `${top.name} leads the prediction leaderboard with ${plural(top.points, "point")} and ${plural(top.correct, "correct call")}.`;
  }

  if (/\b(summary|summarize|recap|highlights)\b/.test(q)) {
    const last = facts.summaries[facts.summaries.length - 1] as
      | { summary?: string; highlights?: string[] }
      | undefined;
    if (last && typeof last.summary === "string") {
      const highlights = Array.isArray(last.highlights) ? last.highlights.join(" ") : "";
      return `${last.summary} ${highlights}`.trim();
    }
    return null;
  }

  if (/\b(last\s+wicket|who\s+got\s+out|latest\s+wicket|fall\s+of\s+wickets|how\s+many\s+wickets)\b/.test(q)) {
    if (facts.score.wickets === 0) return "No wickets have fallen yet in this match.";
    if (!facts.lastWicket) return `${plural(facts.score.wickets, "wicket")} have fallen.`;
    const how = facts.lastWicket.wicketType ? ` ${facts.lastWicket.wicketType}` : "";
    return `${plural(facts.score.wickets, "wicket")} have fallen. The last wicket was ${facts.lastWicket.batter}, out${how} to ${facts.lastWicket.bowler} at ${facts.lastWicket.over}.${facts.lastWicket.ballInOver} (score ${facts.lastWicket.score}).`;
  }

  if (/\b(run\s*rate|required\s*rate)\b/.test(q) || /\brr\b/.test(q)) {
    let answer = `The current run rate is ${facts.score.runRate} per over.`;
    if (facts.status === "live" && facts.innings === 2 && facts.target !== null) {
      const need = facts.target - facts.score.runs;
      const ballsLeft = OVERS_PER_INNINGS * 6 - facts.score.legalBalls;
      if (need <= 0) {
        answer += " The target has already been reached.";
      } else if (ballsLeft > 0) {
        answer += ` The required run rate is ${Math.round(((need * 6) / ballsLeft) * 100) / 100} per over.`;
      }
    }
    return answer;
  }

  if (/\b(score|scorecard)\b/.test(q) || /\bhow many runs (are|do|have|did) (they|the team|the batting team)/.test(q)) {
    if (facts.status !== "live") {
      return `The match has ended. ${describeResult(facts)}`;
    }
    const team = teamForInnings(facts, facts.innings);
    let answer = `${team} are ${facts.score.runs}/${facts.score.wickets} after ${facts.score.overs} overs (run rate ${facts.score.runRate}).`;
    if (facts.target !== null) {
      const need = Math.max(0, facts.target - facts.score.runs);
      answer += ` Chasing ${facts.target}, they need ${plural(need, "run")} to win.`;
    }
    return answer;
  }

  if (/\b(who\s+is\s+winning|who'?s\s+winning|who\s+will\s+win|who\s+wins?|target|chasing|chase|need\s+to\s+win|who\s+needs\s+what)\b/.test(q)) {
    if (facts.status !== "live") return `The match has ended. ${describeResult(facts)}`;
    const prefix = /\b(who\s+will\s+win|who\s+wins?)\b/.test(q)
      ? "I can't predict the future, but based on the data so far: "
      : "";
    if (facts.innings === 1 || facts.target === null) {
      const team = teamForInnings(facts, facts.innings);
      return `${prefix}${team} are ${facts.score.runs}/${facts.score.wickets} after ${facts.score.overs} overs in the first innings.`;
    }
    const chasing = teamForInnings(facts, 2);
    const need = Math.max(0, facts.target - facts.score.runs);
    const ballsLeft = Math.max(0, OVERS_PER_INNINGS * 6 - facts.score.legalBalls);
    let answer = `${prefix}Chasing ${facts.target}, ${chasing} are ${facts.score.runs}/${facts.score.wickets} after ${facts.score.overs} overs.`;
    if (need > 0) {
      answer += ` They need ${plural(need, "run")} from ${plural(ballsLeft, "ball")}`;
      if (ballsLeft > 0) {
        answer += ` (required rate ${Math.round(((need * 6) / ballsLeft) * 100) / 100}).`;
      } else {
        answer += ".";
      }
    } else {
      answer += " The target has been reached.";
    }
    return answer;
  }

  return null;
}

async function llmAnswer(question: string, facts: MatchFacts): Promise<string> {
  const refusal = "I can only answer from this match's stored data, and that is not in it.";
  const raw = await llmComplete({
    model: "openai/gpt-oss-120b",
    maxTokens: 800,
    temperature: 0,
    timeoutMs: 8000,
    messages: [
      {
        role: "system",
        content: `You answer questions about a live cricket match using ONLY the FACTS JSON. Never invent numbers, players or events. If the answer is not in FACTS, reply exactly: "${refusal}" Keep the answer to 1-2 short sentences.`,
      },
      { role: "user", content: `FACTS:\n${JSON.stringify(facts)}\n\nQUESTION: ${question}` },
    ],
  });
  if (!raw) return refusal;
  const answer = raw.replace(/\s+/g, " ").trim();
  if (!answer) return refusal;
  const allowed = new Set(numbersIn(JSON.stringify(facts)));
  const used = numbersIn(answer);
  if (used.some((num) => !allowed.has(num))) return refusal;
  return answer.slice(0, 500);
}

export async function askMatch(matchId: string, question: string): Promise<string> {
  const facts = await buildMatchFacts(matchId);
  const intent = answerIntent(question, facts);
  if (intent !== null) return intent;
  return llmAnswer(question, facts);
}

export type InningsSummary = {
  innings: number;
  cycle: number;
  battingTeam: string;
  score: { runs: number; wickets: number; overs: string };
  summary: string;
  highlights: string[];
  source: "ai" | "template";
  createdAt: string;
};

export function scheduleInningsSummary(matchId: string, cycle: number, innings: number): void {
  void generateInningsSummary(matchId, cycle, innings).catch((err) => {
    console.error("[summary]", err instanceof Error ? err.message : err);
  });
}

async function generateInningsSummary(
  matchId: string,
  cycle: number,
  innings: number,
): Promise<void> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return;
  const teams = teamsOf(match.teams);
  const balls: Ball[] = await prisma.ball.findMany({
    where: { matchId, cycle, innings },
    orderBy: { seq: "asc" },
  });
  if (balls.length === 0) return;

  const last = balls[balls.length - 1];
  const runs = last.scoreRuns;
  const wickets = last.scoreWickets;
  const legalBalls = last.scoreLegalBalls;
  const overs = oversText(legalBalls);
  const battingTeamName = teams[innings - 1]?.name ?? "Batting team";

  const batterMap = new Map<string, { name: string; runs: number; balls: number }>();
  const overMap = new Map<number, number>();
  let fours = 0;
  let sixes = 0;
  let lastWicket: Ball | null = null;
  for (const ball of balls) {
    const batter = batterMap.get(ball.batter) ?? { name: ball.batter, runs: 0, balls: 0 };
    batter.runs += ball.batterRuns;
    if (ball.legal) batter.balls += 1;
    batterMap.set(ball.batter, batter);
    overMap.set(ball.over, (overMap.get(ball.over) ?? 0) + ball.runs);
    if (ball.batterRuns === 4) fours += 1;
    if (ball.batterRuns === 6) sixes += 1;
    if (ball.wicket) lastWicket = ball;
  }

  const topBatter =
    [...batterMap.values()].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? {
      name: "No batter",
      runs: 0,
      balls: 0,
    };
  const bestOverEntry = [...overMap.entries()].sort((a, b) => b[1] - a[1])[0];
  const bestOver = bestOverEntry
    ? { over: bestOverEntry[0], runs: bestOverEntry[1] }
    : null;

  let summary = `${battingTeamName} made ${runs}/${wickets} in ${overs} overs at ${runRate(runs, legalBalls)} runs per over.`;
  let highlights = [
    `${battingTeamName} finished on ${runs}/${wickets} after ${overs} overs.`,
    topBatter.runs > 0
      ? `${topBatter.name} top-scored with ${plural(topBatter.runs, "run")} from ${plural(topBatter.balls, "ball")}.`
      : "No batter scored runs in this innings.",
    bestOver
      ? `The best over was over ${bestOver.over} with ${plural(bestOver.runs, "run")}.`
      : "No balls were bowled in this innings.",
  ];
  let source: "ai" | "template" = "template";

  const facts = {
    battingTeam: battingTeamName,
    score: { runs, wickets, overs, runRate: runRate(runs, legalBalls) },
    topBatter,
    bestOver,
    lastWicket: lastWicket
      ? {
          batter: lastWicket.batter,
          bowler: lastWicket.bowler,
          wicketType: lastWicket.wicketType,
          over: lastWicket.over,
        }
      : null,
    fours,
    sixes,
  };

  const raw = await llmComplete({
    model: "qwen/qwen3.8-27b",
    maxTokens: 260,
    temperature: 0.4,
    timeoutMs: 8000,
    json: true,
    messages: [
      {
        role: "system",
        content:
          'You write a short cricket innings summary from FACTS only. Never invent numbers, players or events. Reply with JSON only: {"summary": "1-2 sentences", "highlights": ["short sentence", "short sentence", "short sentence"]}. Exactly 3 highlights using only facts.',
      },
      { role: "user", content: JSON.stringify(facts) },
    ],
  });

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { summary?: unknown; highlights?: unknown };
      if (
        typeof parsed.summary === "string" &&
        parsed.summary.trim().length > 0 &&
        Array.isArray(parsed.highlights)
      ) {
        const hs = parsed.highlights
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .slice(0, 3)
          .map((item) => item.trim().slice(0, 200));
        if (hs.length === 3) {
          const candidateSummary = parsed.summary.trim().slice(0, 300);
          const allowed = new Set(numbersIn(JSON.stringify(facts)));
          const used = numbersIn(`${candidateSummary} ${hs.join(" ")}`);
          if (!used.some((num) => !allowed.has(num))) {
            summary = candidateSummary;
            highlights = hs;
            source = "ai";
          }
        }
      }
    } catch {
      // keep template summary
    }
  }

  const entry: InningsSummary = {
    innings,
    cycle,
    battingTeam: battingTeamName,
    score: { runs, wickets, overs },
    summary,
    highlights,
    source,
    createdAt: new Date().toISOString(),
  };

  const current = await prisma.match.findUnique({
    where: { id: matchId },
    select: { cycle: true, summaries: true },
  });
  if (!current || current.cycle !== cycle) return;

  const existing = Array.isArray(current.summaries) ? (current.summaries as unknown[]) : [];
  const nextSummaries = [
    ...existing.filter(
      (item) =>
        !(item && typeof item === "object" && (item as { innings?: number }).innings === innings),
    ),
    entry,
  ];

  await prisma.match.update({
    where: { id: matchId },
    data: { summaries: nextSummaries as Prisma.InputJsonValue },
  });
  bus.emit("innings_summary", {
    type: "innings_summary",
    matchId,
    cycle,
    innings,
    summary: entry,
  });
}
