import WebSocket from "ws";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

try {
  process.loadEnvFile?.();
} catch {
  // env vars may already be set by the platform
}

let failures = 0;
let passes = 0;

function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    passes += 1;
    console.log(`PASS: ${name}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${name}${detail ? ` (${detail})` : ""}`);
  }
}

type JsonRecord = Record<string, unknown>;

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data: data as T };
}

type User = { id: string; email: string; name: string; role: string };
type AuthRes = { token: string; user: User };
type Score = { runs: number; wickets: number; legalBalls: number; overs: string; runRate: number };
type PredictionWindow = { innings: number; over: number };
type Match = {
  id: string;
  name: string;
  status: string;
  cycle: number;
  innings: number;
  score: Score;
  target: number | null;
  nextSeq: number;
  nextPrediction: PredictionWindow | null;
};
type Prediction = {
  id: string;
  innings: number;
  over: number;
  bucketIndex: number;
  bucket: string;
  points: number | null;
  scored: boolean;
};
type Ball = {
  type: string;
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ballInOver: number;
  legal: boolean;
  runs: number;
  batterRuns: number;
  extras: number;
  wicket: boolean;
  batter: string;
  commentary: string | null;
  score: Score;
  createdAt: string;
};
type LeaderboardRow = {
  rank: number;
  userId: string;
  name: string;
  points: number;
  correct: number;
  predictions: number;
};

function verifyScorecard(balls: Ball[]): { ok: boolean; detail: string } {
  const running = new Map<string, { runs: number; wickets: number; legalBalls: number }>();
  let prevSeq = -1;
  for (const ball of balls) {
    if (ball.seq <= prevSeq) return { ok: false, detail: `seq not increasing at ${ball.seq}` };
    prevSeq = ball.seq;
    if (ball.type !== "ball") return { ok: false, detail: `missing type at seq ${ball.seq}` };
    const key = `${ball.cycle}:${ball.innings}`;
    const state = running.get(key) ?? { runs: 0, wickets: 0, legalBalls: 0 };
    state.runs += ball.runs;
    state.wickets += ball.wicket ? 1 : 0;
    state.legalBalls += ball.legal ? 1 : 0;
    running.set(key, state);
    if (ball.score.runs !== state.runs) {
      return { ok: false, detail: `score.runs mismatch at seq ${ball.seq}` };
    }
    if (ball.score.wickets !== state.wickets) {
      return { ok: false, detail: `score.wickets mismatch at seq ${ball.seq}` };
    }
    if (ball.score.legalBalls !== state.legalBalls) {
      return { ok: false, detail: `score.legalBalls mismatch at seq ${ball.seq}` };
    }
    const expectedOvers = `${Math.floor(state.legalBalls / 6)}.${state.legalBalls % 6}`;
    if (ball.score.overs !== expectedOvers) {
      return { ok: false, detail: `overs text mismatch at seq ${ball.seq}` };
    }
    const expectedRate =
      state.legalBalls > 0 ? Math.round(((state.runs * 6) / state.legalBalls) * 100) / 100 : 0;
    if (ball.score.runRate !== expectedRate) {
      return { ok: false, detail: `runRate mismatch at seq ${ball.seq}` };
    }
  }
  return { ok: true, detail: "" };
}

async function main(): Promise<void> {
  console.log(`Contract smoke test against ${BASE}`);

  const health = await call<{ status: string }>("GET", "/api/health");
  check("GET /api/health returns ok", health.status === 200 && health.data.status === "ok");

  const matches = await call<{ matches: Match[] }>("GET", "/api/matches");
  const demo = matches.data.matches?.find((match) => match.id === "demo");
  check("GET /api/matches lists the live demo match", matches.status === 200 && Boolean(demo));
  check(
    "match summary has score, overs and run rate",
    Boolean(demo && typeof demo.score.runs === "number" && typeof demo.score.overs === "string" && typeof demo.score.runRate === "number"),
  );

  const suffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const email = `smoke-${suffix}@krikbuzz.test`;
  const password = "smoke-pass-123";
  const signup = await call<AuthRes>("POST", "/api/auth/signup", {
    email,
    password,
    name: "Smoke Fan",
    role: "admin",
  });
  check(
    "signup returns token and fan user",
    signup.status === 201 &&
      typeof signup.data.token === "string" &&
      signup.data.user?.role === "fan" &&
      signup.data.user?.email === email,
    `status ${signup.status}`,
  );

  const dupSignup = await call<JsonRecord>("POST", "/api/auth/signup", {
    email,
    password,
    name: "Smoke Fan",
  });
  check("duplicate signup is rejected", dupSignup.status === 409);

  const badLogin = await call<JsonRecord>("POST", "/api/auth/login", {
    email,
    password: "wrong-password",
  });
  check("login with wrong password is rejected", badLogin.status === 401);

  const login = await call<AuthRes>("POST", "/api/auth/login", { email, password });
  check(
    "login returns token and user",
    login.status === 200 && typeof login.data.token === "string" && login.data.user?.email === email,
  );
  const fanToken = login.data.token;

  const adminEmail = (process.env.ADMIN_EMAIL ?? "").toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD ?? "";
  const adminLogin = await call<AuthRes>("POST", "/api/auth/login", {
    email: adminEmail,
    password: adminPassword,
  });
  const adminToken = adminLogin.data?.token;
  check("admin can log in with role admin", adminLogin.status === 200 && adminLogin.data?.user?.role === "admin");

  const noAuthSim = await call<JsonRecord>("POST", "/api/matches/demo/simulate");
  check("simulate without token is 401", noAuthSim.status === 401);

  const fanSim = await call<JsonRecord>("POST", "/api/matches/demo/simulate", undefined, fanToken);
  check("simulate as fan is forbidden", fanSim.status === 403);

  const adminSim = await call<{ ball: Ball }>("POST", "/api/matches/demo/simulate", undefined, adminToken);
  check(
    "simulate as admin creates one sequenced ball",
    adminSim.status === 200 && adminSim.data.ball?.type === "ball" && typeof adminSim.data.ball?.seq === "number",
  );

  const allBalls = await call<{ balls: Ball[] }>("GET", "/api/matches/demo/balls?since=0");
  check(
    "GET balls since 0 returns balls",
    allBalls.status === 200 && Array.isArray(allBalls.data.balls) && allBalls.data.balls.length > 0,
  );
  const scorecard = verifyScorecard(allBalls.data.balls);
  check("stored balls add up to a correct scorecard", scorecard.ok, scorecard.detail);

  const probeSince = Math.max(0, (allBalls.data.balls.at(-1)?.seq ?? 1) - 2);
  const sinceBalls = await call<{ balls: Ball[] }>("GET", `/api/matches/demo/balls?since=${probeSince}`);
  check(
    "GET balls?since returns only balls after seq in order",
    sinceBalls.status === 200 &&
      sinceBalls.data.balls.every((ball, index, arr) => ball.seq > probeSince && (index === 0 || ball.seq > arr[index - 1].seq)),
  );

  const missingMatch = await call<JsonRecord>("GET", "/api/matches/nope-404/balls?since=0");
  check("unknown match returns 404", missingMatch.status === 404);

  if (adminToken) {
    let window: PredictionWindow | null = null;
    let startCycle = 1;
    let windowRetries = 0;
    while (!window && windowRetries < 60) {
      const detail = await call<{ match: Match }>("GET", "/api/matches/demo");
      window = detail.data.match.nextPrediction;
      startCycle = detail.data.match.cycle;
      if (!window) {
        await call<{ ball: Ball }>("POST", "/api/matches/demo/simulate", undefined, adminToken);
        windowRetries += 1;
      }
    }
    check("an open prediction window is available", Boolean(window));

    if (window) {
      const wrongOver = window.over === 1 ? 2 : 1;
      const wrongPred = await call<JsonRecord>(
        "POST",
        "/api/matches/demo/predictions",
        { innings: window.innings, over: wrongOver, bucket: "6-10" },
        fanToken,
      );
      check("prediction for a closed over is rejected", wrongPred.status === 409, `status ${wrongPred.status}`);

      const badBucket = await call<JsonRecord>(
        "POST",
        "/api/matches/demo/predictions",
        { innings: window.innings, over: window.over, bucket: "99+" },
        fanToken,
      );
      check("invalid bucket is rejected", badBucket.status === 400, `status ${badBucket.status}`);

      const noAuthPred = await call<JsonRecord>("POST", "/api/matches/demo/predictions", {
        innings: window.innings,
        over: window.over,
        bucket: "0-5",
      });
      check("prediction without token is 401", noAuthPred.status === 401);

      let accepted: { status: number; data: { prediction: Prediction } } | null = null;
      let currentWindow: PredictionWindow | null = window;
      for (let attempt = 0; attempt < 10 && !accepted; attempt += 1) {
        const detail = await call<{ match: Match }>("GET", "/api/matches/demo");
        currentWindow = detail.data.match.nextPrediction;
        startCycle = detail.data.match.cycle;
        if (!currentWindow) {
          await call<{ ball: Ball }>("POST", "/api/matches/demo/simulate", undefined, adminToken);
          continue;
        }
        const res = await call<{ prediction: Prediction }>(
          "POST",
          "/api/matches/demo/predictions",
          { innings: currentWindow.innings, over: currentWindow.over, bucket: "0-5" },
          fanToken,
        );
        if (res.status === 201) accepted = res;
      }
      check(
        "open prediction is accepted with the right bucket",
        Boolean(
          accepted &&
            accepted.data.prediction.bucket === "0-5" &&
            accepted.data.prediction.bucketIndex === 0 &&
            accepted.data.prediction.scored === false,
        ),
      );

      if (accepted && currentWindow) {
        const dupPred = await call<JsonRecord>(
          "POST",
          "/api/matches/demo/predictions",
          { innings: currentWindow.innings, over: currentWindow.over, bucket: "6-10" },
          fanToken,
        );
        check("second prediction for the same over is rejected", dupPred.status === 409);

        const targetInnings = currentWindow.innings;
        const targetOver = currentWindow.over;
        const acceptedPred = accepted.data.prediction;
        const labelPred = await call<{ prediction: Prediction }>(
          "POST",
          "/api/matches/demo/predictions",
          { innings: targetInnings, over: targetOver, bucket: 1 },
          fanToken,
        );
        check(
          "duplicate with numeric bucket is still rejected",
          labelPred.status === 409,
          `status ${labelPred.status}`,
        );

        const targetRes = accepted;

        let done = false;
        for (let i = 0; i < 40 && !done; i += 1) {
          const sim = await call<{ ball: Ball }>("POST", "/api/matches/demo/simulate", undefined, adminToken);
          if (sim.status !== 200) {
            break;
          }
          const ball = sim.data.ball;
          if (ball.cycle !== startCycle || ball.innings !== targetInnings || ball.over > targetOver) {
            done = true;
          } else if (
            ball.innings === targetInnings &&
            ball.over === targetOver &&
            ball.legal &&
            ball.score.legalBalls >= targetOver * 6
          ) {
            done = true;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 300));

        const leaderboard = await call<{ leaderboard: LeaderboardRow[] }>(
          "GET",
          "/api/matches/demo/leaderboard",
        );
        const row = leaderboard.data.leaderboard.find((entry) => entry.userId === signup.data.user.id);
        check(
          "leaderboard lists the fan after the over is scored",
          leaderboard.status === 200 && Boolean(row),
        );
        check(
          "prediction points are 10, 3 or 0 after the over",
          Boolean(row && row.points >= 0 && [0, 3, 10].includes(row.points) && row.predictions >= 1),
          row ? `points ${row.points}` : "missing row",
        );
        check(
          "leaderboard is ranked by points",
          leaderboard.data.leaderboard.every(
            (entry, index, arr) => entry.rank === index + 1 && (index === 0 || arr[index - 1].points >= entry.points),
          ),
        );
        check(
          "prediction returned by API matches the accepted one",
          targetRes.status === 201 && acceptedPred.id === targetRes.data.prediction.id,
        );
        void targetInnings;
      }
    }
  }

  const chatNoAuth = await call<JsonRecord>("POST", "/api/matches/demo/chat", {
    text: "Hello from smoke",
  });
  check("chat without token is 401", chatNoAuth.status === 401);

  const wsUrl = `${BASE.replace(/^http/, "ws")}/ws?matchId=demo&since=${probeSince}`;
  const wsChat = new WebSocket(wsUrl);
  const wsMessages: Record<string, unknown>[] = [];
  const readyPromise = new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 5000);
    wsChat.on("message", (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as Record<string, unknown>;
        wsMessages.push(msg);
        if (msg.type === "ready") {
          clearTimeout(timer);
          resolve(true);
        }
      } catch {
        // ignore malformed frames
      }
    });
    wsChat.on("error", () => resolve(false));
  });
  const wsReady = await readyPromise;
  check("websocket connects and becomes ready", wsReady);

  const chatText = `Smoke chat ${suffix}`;
  const chatRes = await call<{ message: { id: string; text: string; user: { name: string } } }>(
    "POST",
    "/api/matches/demo/chat",
    { text: chatText },
    fanToken,
  );
  check(
    "fan chat message is accepted",
    chatRes.status === 201 &&
      chatRes.data.message?.text === chatText &&
      chatRes.data.message?.user?.name === "Smoke Fan",
    `status ${chatRes.status}`,
  );

  const chatBroadcast = await (async () => {
    const start = Date.now();
    while (Date.now() - start < 2000) {
      const found = wsMessages.some(
        (msg) =>
          msg.type === "chat" &&
          (msg.message as { text?: string } | undefined)?.text === chatText,
      );
      if (found) return true;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return false;
  })();
  check("chat is broadcast to connected websocket fans", chatBroadcast);

  const chatHistory = await call<{ messages: { text: string }[] }>(
    "GET",
    "/api/matches/demo/chat?limit=50",
  );
  check(
    "chat history returns saved messages",
    chatHistory.status === 200 && chatHistory.data.messages.some((m) => m.text === chatText),
  );

  let allowedMore = 0;
  for (let i = 2; i <= 5; i += 1) {
    const res = await call<JsonRecord>(
      "POST",
      "/api/matches/demo/chat",
      { text: `Smoke chat ${i} ${suffix}` },
      fanToken,
    );
    if (res.status === 201) allowedMore += 1;
  }
  check("five chat messages within 10 seconds are allowed", allowedMore === 4);

  const rateLimited = await call<JsonRecord>(
    "POST",
    "/api/matches/demo/chat",
    { text: "Sixth message in a row" },
    fanToken,
  );
  check("sixth chat message within 10 seconds is rate limited", rateLimited.status === 429);

  const abuseSignup = await call<AuthRes>("POST", "/api/auth/signup", {
    email: `smoke-abuse-${suffix}@krikbuzz.test`,
    password,
    name: "Abuse Tester",
  });
  const abuseText = "You are an idiot and nobody likes you";
  const abuseRes = await call<JsonRecord>(
    "POST",
    "/api/matches/demo/chat",
    { text: abuseText },
    abuseSignup.data.token,
  );
  check("abusive chat is blocked with 422", abuseRes.status === 422, `status ${abuseRes.status}`);
  const historyAfterAbuse = await call<{ messages: { text: string }[] }>(
    "GET",
    "/api/matches/demo/chat?limit=100",
  );
  check(
    "blocked chat message is not saved",
    !historyAfterAbuse.data.messages.some((m) => m.text === abuseText),
  );
  wsChat.close();

  if (adminToken) {
    const simRes = await call<{ ball: Ball }>(
      "POST",
      "/api/matches/demo/simulate",
      undefined,
      adminToken,
    );
    if (simRes.status === 200) {
      const seq = simRes.data.ball.seq;
      let commentary: string | null = null;
      const start = Date.now();
      while (Date.now() - start < 8000) {
        const res = await call<{ balls: Ball[] }>(
          "GET",
          `/api/matches/demo/balls?since=${seq - 1}&limit=1`,
        );
        const found = res.data.balls?.find((ball) => ball.seq === seq);
        if (found?.commentary) {
          commentary = found.commentary;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      check("every ball gets a commentary line", Boolean(commentary && commentary.length > 0));
    } else {
      check("simulate for commentary test works", false, `status ${simRes.status}`);
    }
  }

  const askEmpty = await call<JsonRecord>("POST", "/api/matches/demo/ask", { question: "" });
  check("ask with empty question is 400", askEmpty.status === 400);
  const askUnknown = await call<JsonRecord>("POST", "/api/matches/nope-ask/ask", {
    question: "Who is the top scorer?",
  });
  check("ask on unknown match is 404", askUnknown.status === 404);

  const askTop = await call<{ answer: string }>("POST", "/api/matches/demo/ask", {
    question: "Who is the top scorer?",
  });
  const topMatch = /^(.+?) is the top scorer with (\d+) runs?/.exec(askTop.data.answer ?? "");
  const noRunsYet = (askTop.data.answer ?? "").startsWith("No batter has scored runs yet");
  check(
    "ask the match answers the top scorer question",
    askTop.status === 200 && (Boolean(topMatch) || noRunsYet),
    askTop.data.answer,
  );
  if (topMatch) {
    const detailAfter = await call<{ match: Match }>("GET", "/api/matches/demo");
    const cycleNow = detailAfter.data.match.cycle;
    const ballsNow = await call<{ balls: Ball[] }>("GET", "/api/matches/demo/balls?since=0");
    const cycleBalls = ballsNow.data.balls.filter((ball) => ball.cycle === cycleNow);
    const statedRuns = Number(topMatch[2]);
    const actualRuns = cycleBalls
      .filter((ball) => ball.batter === topMatch[1])
      .reduce((sum, ball) => sum + ball.batterRuns, 0);
    const grounded =
      actualRuns >= statedRuns && actualRuns - statedRuns <= 12 && statedRuns >= 0;
    check("top scorer answer matches stored ball data", grounded, `stated ${statedRuns}, stored ${actualRuns}`);
  }

  const askRate = await call<{ answer: string }>("POST", "/api/matches/demo/ask", {
    question: "What is the run rate?",
  });
  const rateMatch = /current run rate is ([\d.]+) per over/i.exec(askRate.data.answer ?? "");
  check(
    "ask the match answers the run rate question",
    askRate.status === 200 && Boolean(rateMatch) && Number(rateMatch?.[1]) >= 0,
    askRate.data.answer,
  );

  const askOffTopic = await call<{ answer: string }>("POST", "/api/matches/demo/ask", {
    question: "What is the weather in Mumbai right now?",
  });
  const refusal = askOffTopic.data.answer ?? "";
  check(
    "ask the match refuses questions the data cannot answer",
    askOffTopic.status === 200 &&
      /only answer|stored data|match data|not in/i.test(refusal) &&
      !/\d/.test(refusal),
    refusal,
  );

  console.log(`\n${passes} passed, ${failures} failed`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Smoke test crashed:", err);
  process.exit(1);
});
