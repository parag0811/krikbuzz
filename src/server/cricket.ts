export const BUCKETS = ["0-5", "6-10", "11+"] as const;
export const OVERS_PER_INNINGS = 6;
export const WICKETS_PER_INNINGS = 3;
export const INNINGS_COUNT = 2;
export const BALLS_PER_OVER = 6;

export type BucketLabel = (typeof BUCKETS)[number];

export function oversText(legalBalls: number): string {
  const completed = Math.floor(legalBalls / BALLS_PER_OVER);
  const balls = legalBalls % BALLS_PER_OVER;
  return `${completed}.${balls}`;
}

export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Math.round(((runs * BALLS_PER_OVER) / legalBalls) * 100) / 100;
}

export function bucketIndexForRuns(runs: number): number {
  if (runs <= 5) return 0;
  if (runs <= 10) return 1;
  return 2;
}

export function parseBucket(input: unknown): number | null {
  if (typeof input === "number") {
    return Number.isInteger(input) && input >= 0 && input <= 2 ? input : null;
  }
  if (typeof input === "string") {
    const value = input.trim();
    const byLabel = BUCKETS.indexOf(value as BucketLabel);
    if (byLabel !== -1) return byLabel;
    if (value === "0" || value === "1" || value === "2") return Number(value);
  }
  return null;
}

export function pointsFor(predictedIndex: number, actualIndex: number): number {
  if (predictedIndex === actualIndex) return 10;
  if (Math.abs(predictedIndex - actualIndex) === 1) return 3;
  return 0;
}

export type Delivery = {
  runs: number;
  batterRuns: number;
  extras: number;
  extraType: "wide" | null;
  legal: boolean;
  wicket: boolean;
  wicketType: "bowled" | "caught" | "lbw" | null;
};

export function pickDelivery(rand: () => number = Math.random): Delivery {
  const roll = Math.floor(rand() * 100);
  if (roll < 30) return runDelivery(0);
  if (roll < 58) return runDelivery(1);
  if (roll < 69) return runDelivery(2);
  if (roll < 71) return runDelivery(3);
  if (roll < 84) return runDelivery(4);
  if (roll < 90) return runDelivery(6);
  if (roll < 95) {
    const types = ["bowled", "caught", "lbw"] as const;
    const wicketType = types[Math.min(2, Math.floor(rand() * 3))];
    return {
      runs: 0,
      batterRuns: 0,
      extras: 0,
      extraType: null,
      legal: true,
      wicket: true,
      wicketType,
    };
  }
  return {
    runs: 1,
    batterRuns: 0,
    extras: 1,
    extraType: "wide",
    legal: false,
    wicket: false,
    wicketType: null,
  };
}

function runDelivery(runs: number): Delivery {
  return {
    runs,
    batterRuns: runs,
    extras: 0,
    extraType: null,
    legal: true,
    wicket: false,
    wicketType: null,
  };
}

export function ballText(delivery: Delivery, batter: string, bowler: string): string {
  if (delivery.wicket) return `${bowler} to ${batter}, OUT! ${delivery.wicketType}`;
  if (delivery.extraType === "wide") return `${bowler} bowls a wide`;
  if (delivery.runs === 0) return `${bowler} to ${batter}, no run`;
  if (delivery.runs === 4) return `${bowler} to ${batter}, FOUR!`;
  if (delivery.runs === 6) return `${bowler} to ${batter}, SIX!`;
  return `${bowler} to ${batter}, ${delivery.runs} run${delivery.runs > 1 ? "s" : ""}`;
}

export type ScoreState = {
  status: string;
  innings: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveriesInOver: number;
  overRuns: number;
  target: number | null;
};

export type PredictionWindow = {
  innings: number;
  over: number;
};

export function nextPrediction(state: ScoreState): PredictionWindow | null {
  if (state.status !== "live") return null;
  if (state.deliveriesInOver === 0) {
    const over = Math.floor(state.legalBalls / BALLS_PER_OVER) + 1;
    return over <= OVERS_PER_INNINGS ? { innings: state.innings, over } : null;
  }
  const currentOver = Math.floor(state.legalBalls / BALLS_PER_OVER) + 1;
  if (currentOver >= OVERS_PER_INNINGS) return null;
  return { innings: state.innings, over: currentOver + 1 };
}

export type Transition = {
  ballOver: number;
  ballInOver: number;
  innings: number;
  inningsRuns: number;
  inningsWickets: number;
  inningsLegalBalls: number;
  overTotalRuns: number;
  overEnded: boolean;
  inningsEnded: boolean;
  matchEnded: boolean;
  next: ScoreState;
};

export function applyDelivery(state: ScoreState, delivery: Delivery): Transition {
  const innings = state.innings;
  const ballOver = Math.floor(state.legalBalls / BALLS_PER_OVER) + 1;
  const ballInOver = (state.legalBalls % BALLS_PER_OVER) + (delivery.legal ? 1 : 0);
  const inningsRuns = state.runs + delivery.runs;
  const inningsWickets = state.wickets + (delivery.wicket ? 1 : 0);
  const inningsLegalBalls = state.legalBalls + (delivery.legal ? 1 : 0);

  const overEnded = delivery.legal && inningsLegalBalls % BALLS_PER_OVER === 0;
  const oversDone = inningsLegalBalls >= OVERS_PER_INNINGS * BALLS_PER_OVER;
  const allOut = inningsWickets >= WICKETS_PER_INNINGS;
  const chased =
    innings === INNINGS_COUNT && state.target !== null && inningsRuns >= state.target;
  const inningsEnded = (overEnded && oversDone) || allOut || chased;
  const matchEnded = inningsEnded && innings === INNINGS_COUNT;
  const overTotalRuns = state.overRuns + delivery.runs;

  let next: ScoreState;
  if (matchEnded) {
    next = {
      status: "break",
      innings,
      runs: inningsRuns,
      wickets: inningsWickets,
      legalBalls: inningsLegalBalls,
      deliveriesInOver: 0,
      overRuns: 0,
      target: state.target,
    };
  } else if (inningsEnded) {
    next = {
      status: "live",
      innings: innings + 1,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      deliveriesInOver: 0,
      overRuns: 0,
      target: inningsRuns + 1,
    };
  } else {
    next = {
      status: "live",
      innings,
      runs: inningsRuns,
      wickets: inningsWickets,
      legalBalls: inningsLegalBalls,
      deliveriesInOver: overEnded ? 0 : state.deliveriesInOver + 1,
      overRuns: overEnded ? 0 : overTotalRuns,
      target: state.target,
    };
  }

  return {
    ballOver,
    ballInOver,
    innings,
    inningsRuns,
    inningsWickets,
    inningsLegalBalls,
    overTotalRuns,
    overEnded,
    inningsEnded,
    matchEnded,
    next,
  };
}
