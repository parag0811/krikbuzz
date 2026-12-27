export type Score = {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
};

export type TeamInfo = {
  name: string;
  short: string;
  players: string[];
};

export type PredictionWindow = {
  innings: number;
  over: number;
};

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

export type MatchSummary = {
  id: string;
  name: string;
  teams: TeamInfo[];
  status: string;
  cycle: number;
  innings: number;
  score: Score;
  target: number | null;
  nextSeq: number;
  nextPrediction: PredictionWindow | null;
  summaries: InningsSummary[];
};

export type Prediction = {
  id: string;
  userId: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucketIndex: number;
  bucket: string;
  points: number;
  scored: boolean;
  createdAt: string;
};

export type MatchDetail = MatchSummary & {
  myPredictions?: Prediction[];
};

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
  score: Score;
  commentary: string | null;
  createdAt: string;
};

export type LeaderboardEntry = {
  rank: number;
  userId: string;
  name: string;
  points: number;
  correct: number;
  predictions: number;
};

export type ChatMessageView = {
  id: string;
  matchId: string;
  user: { id: string; name: string };
  text: string;
  createdAt: string;
};

export type PublicUser = {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
};

export type AuthResponse = {
  token: string;
  user: PublicUser;
};

export type ServerEvent =
  | (BallMessage & { type: "ball" })
  | { type: "ready"; matchId: string; lastSeq: number }
  | { type: "commentary"; matchId: string; seq: number; text: string }
  | { type: "chat"; matchId: string; message: ChatMessageView }
  | { type: "leaderboard"; matchId: string; cycle?: number }
  | { type: "innings_end"; matchId: string; innings: number; matchEnded: boolean; score: Score }
  | { type: "innings_summary"; matchId: string; cycle: number; innings: number; summary: InningsSummary }
  | { type: "match_reset"; matchId: string; cycle: number }
  | { type: "error"; error: string };
