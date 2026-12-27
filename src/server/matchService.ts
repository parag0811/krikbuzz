import { Prisma, type Ball, type Match, type Prediction } from "@prisma/client";
import { prisma } from "./db";
import { bus } from "./bus";
import { HttpError } from "./http";
import { hashPassword } from "./auth";
import { scheduleBallCommentary } from "./ai";
import { scheduleInningsSummary } from "./insights";
import { DEMO_MATCH_ID, DEMO_MATCH_NAME, DEMO_TEAMS, type TeamInfo } from "./demoData";
import {
  BUCKETS,
  applyDelivery,
  ballText,
  bucketIndexForRuns,
  nextPrediction,
  oversText,
  pickDelivery,
  runRate,
  type PredictionWindow,
} from "./cricket";

export function isPrismaError(err: unknown, code: string): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;
}

export type BallMessage = {
  type: "ball";
  seq: number;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  ballInOver: number;
  legal: boolean;
  runs: number;
  batterRuns: number;
  extras: number;
  extraType: string | null;
  wicket: boolean;
  wicketType: string | null;
  batter: string;
  bowler: string;
  text: string;
  score: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
  };
  commentary: string | null;
  createdAt: string;
};

export function toBallMessage(ball: Ball): BallMessage {
  return {
    type: "ball",
    seq: ball.seq,
    matchId: ball.matchId,
    cycle: ball.cycle,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    legal: ball.legal,
    runs: ball.runs,
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    batter: ball.batter,
    bowler: ball.bowler,
    text: ball.text,
    score: {
      runs: ball.scoreRuns,
      wickets: ball.scoreWickets,
      legalBalls: ball.scoreLegalBalls,
      overs: oversText(ball.scoreLegalBalls),
      runRate: runRate(ball.scoreRuns, ball.scoreLegalBalls),
    },
    commentary: ball.commentary,
    createdAt: ball.createdAt.toISOString(),
  };
}

export type MatchSummary = {
  id: string;
  name: string;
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
  nextSeq: number;
  nextPrediction: PredictionWindow | null;
  summaries: unknown[];
};

export function matchSummary(match: Match): MatchSummary {
  return {
    id: match.id,
    name: match.name,
    teams: match.teams as unknown as TeamInfo[],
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
    nextSeq: match.nextSeq,
    nextPrediction: nextPrediction(match),
    summaries: Array.isArray(match.summaries) ? match.summaries : [],
  };
}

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

export async function ensureDemoMatch(): Promise<Match> {
  return prisma.match.upsert({
    where: { id: DEMO_MATCH_ID },
    update: {},
    create: {
      id: DEMO_MATCH_ID,
      name: DEMO_MATCH_NAME,
      teams: DEMO_TEAMS as unknown as Prisma.InputJsonValue,
    },
  });
}

export async function seedAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;
  const passwordHash = await hashPassword(password);
  await prisma.user.upsert({
    where: { email },
    update: { role: "admin" },
    create: { email, name: "Admin", passwordHash, role: "admin" },
  });
}

export type RecordedBall = {
  message: BallMessage;
  overScored: boolean;
  inningsEnded: boolean;
  matchEnded: boolean;
};

type MatchRow = {
  id: string;
  name: string;
  teams: unknown;
  cycle: number;
  cycleStartSeq: number;
  nextSeq: number;
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveriesInOver: number;
  overRuns: number;
  target: number | null;
  status: string;
  summaries: unknown;
  createdAt: Date;
  updatedAt: Date;
};

export async function recordBall(matchId: string): Promise<RecordedBall> {
  const result = await prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<MatchRow[]>`
        SELECT "id", "name", "teams", "cycle", "cycleStartSeq", "nextSeq", "innings", "runs",
               "wickets", "legalBalls", "deliveriesInOver", "overRuns", "target", "status",
               "summaries", "createdAt", "updatedAt"
        FROM "Match" WHERE "id" = ${matchId} FOR UPDATE
      `;
      const match = rows[0];
      if (!match) throw new HttpError(404, "Match not found");
      if (match.status !== "live") throw new HttpError(409, "Match is not live");

      const teams = teamsOf(match.teams);
      const batting = teams[match.innings - 1] ?? teams[0];
      const bowling = teams[match.innings === 1 ? 1 : 0] ?? teams[1];
      const delivery = pickDelivery();
      const ballOver = Math.floor(match.legalBalls / 6) + 1;
      const batter =
        batting.players[Math.min(match.wickets, batting.players.length - 1)] ?? "Batter";
      const bowler =
        bowling.players[(ballOver - 1) % bowling.players.length] ?? "Bowler";

      const transition = applyDelivery(
        {
          status: match.status,
          innings: match.innings,
          runs: match.runs,
          wickets: match.wickets,
          legalBalls: match.legalBalls,
          deliveriesInOver: match.deliveriesInOver,
          overRuns: match.overRuns,
          target: match.target,
        },
        delivery,
      );

      let overScored = false;
      if (transition.overEnded || transition.inningsEnded) {
        const actualIndex = bucketIndexForRuns(transition.overTotalRuns);
        const scoredCount = await tx.$executeRaw`
          UPDATE "Prediction"
          SET "points" = CASE
              WHEN "bucketIndex" = ${actualIndex} THEN 10
              WHEN ABS("bucketIndex" - ${actualIndex}) = 1 THEN 3
              ELSE 0
            END,
            "scored" = true
          WHERE "matchId" = ${matchId}
            AND "cycle" = ${match.cycle}
            AND "innings" = ${match.innings}
            AND "over" = ${transition.ballOver}
            AND "scored" = false
        `;
        overScored = scoredCount > 0;
      }

      if (transition.inningsEnded) {
        await tx.$executeRaw`
          UPDATE "Prediction"
          SET "points" = 0, "scored" = true
          WHERE "matchId" = ${matchId}
            AND "cycle" = ${match.cycle}
            AND "innings" = ${match.innings}
            AND "scored" = false
        `;
      }

      await tx.match.update({
        where: { id: matchId },
        data: {
          nextSeq: match.nextSeq + 1,
          cycle: match.cycle,
          status: transition.next.status,
          innings: transition.next.innings,
          runs: transition.next.runs,
          wickets: transition.next.wickets,
          legalBalls: transition.next.legalBalls,
          deliveriesInOver: transition.next.deliveriesInOver,
          overRuns: transition.next.overRuns,
          target: transition.next.target,
        },
      });

      const ball = await tx.ball.create({
        data: {
          matchId,
          seq: match.nextSeq,
          cycle: match.cycle,
          innings: match.innings,
          over: transition.ballOver,
          ballInOver: transition.ballInOver,
          legal: delivery.legal,
          runs: delivery.runs,
          batterRuns: delivery.batterRuns,
          extras: delivery.extras,
          extraType: delivery.extraType,
          wicket: delivery.wicket,
          wicketType: delivery.wicketType,
          batter,
          bowler,
          text: ballText(delivery, batter, bowler),
          scoreRuns: transition.inningsRuns,
          scoreWickets: transition.inningsWickets,
          scoreLegalBalls: transition.inningsLegalBalls,
          createdAt: new Date(),
        },
      });

      return {
        ball,
        matchName: match.name,
        overScored,
        inningsEnded: transition.inningsEnded,
        matchEnded: transition.matchEnded,
      };
    },
    { timeout: 15000, maxWait: 10000 },
  );

  const message = toBallMessage(result.ball);
  bus.emit("ball", message);
  scheduleBallCommentary({
    ballId: result.ball.id,
    matchId,
    seq: result.ball.seq,
    facts: {
      match: result.matchName,
      innings: result.ball.innings,
      over: result.ball.over,
      ballInOver: result.ball.ballInOver,
      batter: result.ball.batter,
      bowler: result.ball.bowler,
      runs: result.ball.runs,
      extras: result.ball.extras,
      extraType: result.ball.extraType,
      wicket: result.ball.wicket,
      wicketType: result.ball.wicketType,
      legal: result.ball.legal,
      text: result.ball.text,
      score: {
        runs: message.score.runs,
        wickets: message.score.wickets,
        overs: message.score.overs,
      },
    },
  });
  if (result.inningsEnded) {
    bus.emit("innings_end", {
      type: "innings_end",
      matchId,
      innings: result.ball.innings,
      matchEnded: result.matchEnded,
      score: message.score,
    });
    scheduleInningsSummary(matchId, result.ball.cycle, result.ball.innings);
  }
  if (result.overScored) {
    bus.emit("leaderboard", {
      type: "leaderboard",
      matchId,
      cycle: result.ball.cycle,
    });
  }

  return {
    message,
    overScored: result.overScored,
    inningsEnded: result.inningsEnded,
    matchEnded: result.matchEnded,
  };
}

export async function resetDemoCycle(matchId: string): Promise<Match | null> {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE`;
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match) throw new HttpError(404, "Match not found");
    if (match.status !== "break") return null;
    return tx.match.update({
      where: { id: matchId },
      data: {
        cycle: match.cycle + 1,
        cycleStartSeq: match.nextSeq,
        innings: 1,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        deliveriesInOver: 0,
        overRuns: 0,
        target: null,
        status: "live",
        summaries: [],
      },
    });
  });

  if (updated) {
    bus.emit("match_reset", { type: "match_reset", matchId, cycle: updated.cycle });
  }
  return updated;
}

export async function getBallsSince(
  matchId: string,
  since: number,
  limit?: number,
): Promise<BallMessage[]> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) throw new HttpError(404, "Match not found");

  if (limit && limit > 0) {
    const rows = await prisma.ball.findMany({
      where: { matchId, seq: { gt: since } },
      orderBy: { seq: "desc" },
      take: Math.min(limit, 1000),
    });
    return rows.reverse().map(toBallMessage);
  }

  const rows = await prisma.ball.findMany({
    where: { matchId, seq: { gt: since } },
    orderBy: { seq: "asc" },
  });
  return rows.map(toBallMessage);
}

export async function listMatches() {
  const matches = await prisma.match.findMany({ orderBy: { createdAt: "asc" } });
  return matches.map(matchSummary);
}

export async function getMatchDetail(matchId: string) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) throw new HttpError(404, "Match not found");
  return match;
}

export function bucketLabel(index: number): string {
  return BUCKETS[index] ?? BUCKETS[0];
}

export function predictionView(p: Prediction) {
  return {
    id: p.id,
    userId: p.userId,
    matchId: p.matchId,
    cycle: p.cycle,
    innings: p.innings,
    over: p.over,
    bucketIndex: p.bucketIndex,
    bucket: p.bucket,
    points: p.points,
    scored: p.scored,
    createdAt: p.createdAt.toISOString(),
  };
}
