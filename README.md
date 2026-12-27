# Krikbuzz Live

Live cricket match centre for the Krikbuzz hackathon: an always-running demo match streamed ball by ball over WebSockets, with over predictions, a live leaderboard, fan chat, grounded AI commentary and an "Ask the match" assistant.

- **Live app:** _add your deployed URL here after deploying (`https://...`)_
- **Demo match:** `demo` — Mumbai Falcons vs Chennai Lions, loops forever
- **Stack:** Next.js 16 (App Router) + custom Node server, WebSocket (`ws`), PostgreSQL (Prisma 6), JWT auth (`jose` HS256 + bcryptjs), Tailwind CSS 4, Groq (via plain `fetch`, optional)

---

## What it does

| Area | Behaviour |
|---|---|
| Live match centre | Score, overs, run rate, chase equation (need / balls / RRR / result), ball-by-ball feed, current-over strip, latest-delivery card. Auto-updates; no refresh needed. |
| Ball simulator | One ball every `SIM_INTERVAL_MS` (default 2000 ms). 2 innings of 6 overs or 3 wickets each. 5 s break after innings 2, then a new cycle starts. `seq` keeps increasing; `cycle` separates loops. |
| Predictions | Guess next over's total: `0-5`, `6-10` or `11+`. Picks lock on the first ball of the over. One pick per fan per over. |
| Scoring | Exact bucket = 10 pts, adjacent bucket = 3 pts, else 0. Extras count towards the over total. Partial overs at innings end are scored on runs scored. Leaderboard totals accumulate across cycles (top 50). |
| Fan chat | Real-time room per match. Requires login. Max 5 messages per 10 s per fan per match (`429` + `Retry-After`). AI + local abuse moderation blocks messages with `422` before saving. |
| AI commentary | One grounded line per ball, generated in the background after the ball is stored and broadcast, so the live feed is never blocked. Deterministic template fallback if Groq is missing, slow or rate-limited. |
| Innings summary (bonus) | At innings end, a short summary + 3 highlights from stored facts is generated and pushed live; shown as a dismissible card in the Live tab. |
| Ask the match | Natural-language Q&A grounded in stored match data (score, target, run rate, top scorers, wickets, sixes, best over, leaderboard...). Intent answers are computed in code; other questions go to an LLM with a facts pack and a number guard. Unanswerable questions are refused. Works with no API key. |
| Auth | Email + password signup/login, bcrypt password hashes, JWT bearer tokens (7-day expiry). Signup always creates a `fan`; an `admin` is seeded from env for `/simulate`. |
| UI | Mobile-first match centre with Live / Predict / Chat / Ask tabs, light theme by default with a persisted dark toggle, skeletons, empty states, error banners, offline/reconnecting status, keyboard-accessible tabs, semantic `aria-live` updates for score, wickets and feeds. |
| Realtime resilience | WebSocket replay from `since=<seq>` with live buffering during replay (no gaps, no duplicates before `ready`), automatic reconnect with backoff, HTTP catch-up and last-score persistence so a reconnect or offline drop recovers cleanly. |

---

## Architecture

```
server.ts                    Custom Node HTTP server: Next.js request handler + /ws upgrade + simulator boot
prisma/schema.prisma         User, Match, Ball, Prediction, ChatMessage (PostgreSQL)
src/app/                     App Router UI (/match/demo, /login) and API route handlers
src/components/              ScoreHeader, Scoreboard, LiveTab, PredictTab, ChatTab, AskTab, AuthForm, MatchCentre, ThemeToggle, icons
src/lib/                     Typed API client, auth store, formatting, useMatchStream websocket hook
src/server/
  auth.ts                    bcrypt hashing, JWT sign/verify, requireUser / requireAdmin
  cricket.ts                 Pure cricket rules: overs, run rate, buckets, scoring, innings transitions
  matchService.ts            recordBall transaction (row lock), prediction scoring, replay queries, cycle reset, admin seed
  hub.ts                     WebSocket hub: rooms, replay buffer, fan-out, heartbeat, ping/pong
  simulate.ts                Simulator loop (setTimeout ticks, guarded on globalThis)
  bus.ts                     In-process EventEmitter on globalThis shared between route handlers and server
  ai.ts / insights.ts        Groq call helper with timeouts + fallbacks, ball commentary, innings summaries, Ask the match
  moderation.ts / chat.ts    Local + LLM moderation, sliding-window rate limit
  db.ts / http.ts / demoData.ts
scripts/smoke.ts             End-to-end API + WS contract test (42 checks)
scripts/ws-load.ts           50-client WS load + reconnect/replay test
tests/                       Vitest unit tests (31 tests): cricket math, scoring, AI guards
Dockerfile                   Single-container image for Railway / Render / Fly.io
```

**Why a custom server?** Next.js on Vercel cannot host a long-lived WebSocket server with an in-memory fan-out. `server.ts` runs Next.js and the `ws` server on the same HTTP server. The WebSocket hub, Prisma client and event bus live on `globalThis`, so they are shared between the custom server and the separately bundled route handlers. All shared realtime state is in one process — run one instance.

**Race safety:** every ball write, prediction score and cycle reset runs in a Prisma transaction with `SELECT ... FOR UPDATE` on the `Match` row. `seq` is allocated only inside that transaction. Events are emitted after commit, so anything a client sees over WS is already stored and replayable.

---

## Quickstart

Requirements: **Node.js 22+**, a PostgreSQL database (Neon, Supabase, Railway Postgres, or local).

```bash
cp .env.example .env        # fill DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm install
npm run db:push             # create tables (prisma db push)
npm run dev                 # Next.js + WebSocket server + simulator on PORT (default 3000)
```

Open <http://localhost:3000> — it redirects to `/match/demo`. On boot the server creates the `demo` match and seeds the admin user automatically.

Production:

```bash
npm run build
npm run start:prod          # prisma db push (if needed) + NODE_ENV=production tsx server.ts
```

Docker (used by Railway / Render):

```bash
docker build -t krikbuzz .
docker run -p 3000:3000 --env-file .env krikbuzz
```

The image runs `prisma db push --skip-generate` at startup then `npm start`. Set the same env vars on the host.

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server (`tsx watch server.ts`) |
| `npm run build` | `prisma generate && next build` |
| `npm run start:prod` | Production start (`prisma db push` + `tsx server.ts`) |
| `npm run lint` / `npm run typecheck` | ESLint / `tsc --noEmit` |
| `npm test` | Vitest unit tests (31) |
| `npm run smoke` | End-to-end contract test; set `BASE_URL` for a deployed URL |
| `npm run ws-load` | 50-client WebSocket latency + reconnect replay test; set `BASE_URL`, `CLIENTS`, `MAX_LATENCY_MS` |

```bash
BASE_URL=https://your-app.up.railway.app npm run smoke
BASE_URL=https://your-app.up.railway.app npm run ws-load
```

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string. With Neon use the **direct (non-pooled)** URL, `?sslmode=require`. |
| `JWT_SECRET` | yes | Long random string used to sign JWTs (HS256). Change in production. |
| `ADMIN_EMAIL` | yes | Email of the admin account seeded on boot. |
| `ADMIN_PASSWORD` | yes | Password of the admin account seeded on boot. |
| `GROQ_API_KEY` | no | Enables LLM commentary, moderation and Ask answers. Without it every AI feature uses built-in deterministic fallbacks. |
| `SIM_INTERVAL_MS` | no | Milliseconds between simulated balls. Default `2000` (keep <= 2500). |
| `PORT` | no | HTTP port. Default `3000` (Railway/Render set this automatically). |

### Admin credentials

The seeded admin uses `ADMIN_EMAIL` / `ADMIN_PASSWORD` from the environment. The `.env.example` defaults are `admin@krikbuzz.test` / `change-me-admin-password` — change them for the deployed instance and use those values to test `POST /api/matches/demo/simulate` (fan accounts get `403`).

---

## Auth (JWT)

- Passwords hashed with `bcryptjs` (10 rounds).
- Tokens signed with `jose` using `HS256`, `JWT_SECRET`, subject = user id, payload includes `role`, 7-day expiry.
- Send as `Authorization: Bearer <token>`.
- `requireUser` returns `401` for missing/invalid/expired tokens. `requireAdmin` returns `403` for non-admin users.
- `POST /api/auth/signup` always creates a `fan` (any client-supplied role is ignored). `POST /api/auth/login` returns the same `{ token, user }` shape.
- Public endpoints: health, matches, match detail, balls, leaderboard, chat history, ask. Login required: predictions, chat POST, simulate (admin).

---

## Demo match and game rules

- **Match id:** `demo`, teams Mumbai Falcons and Chennai Lions.
- **Format:** 2 innings, max 6 overs (36 legal balls) or 3 wickets per innings. Innings 2 chases `innings 1 runs + 1`.
- **Wide:** adds 1 run and is not a legal ball (does not advance the over). Other outcomes: dot, 1, 2, 3, 4, 6 and wicket.
- **Indexing:** `innings` and `over` are **1-based** (`innings` 1..2, `over` 1..6). Displayed "overs" follow cricket notation (`legalBalls` -> `overs` string, e.g. 10 legal balls -> `"1.4"`).
- **Cycle loop:** after innings 2 ends the match is `status: "break"` for 5 seconds, then resets to innings 1 with `cycle + 1`. `seq` never resets. Predictions are scoped to `(matchId, cycle, innings, over)`.
- **Prediction window** (`matchSummary.nextPrediction`):
  - first ball of an innings not bowled yet -> `{ innings, over: 1 }` (or `{ innings: 2, over: 1 }` after the first innings ends);
  - otherwise the next over of the current innings, as long as it is still within 6 overs and the match is `live`;
  - `null` during the break/after the innings is complete.
- **Locking:** a prediction is accepted only for the exact open window. Once the first ball of that over is stored, POSTing for it (or any non-open over) returns `409`. A second prediction for the same over returns `409`.
- **Bucket input:** labels `"0-5"`, `"6-10"`, `"11+"` or numbers `0`, `1`, `2`. Stored as both `bucketIndex` and `bucket` label.
- **Over total:** sum of `runs` of every delivery in that over, including extras. If an innings ends mid-over, the partial over is scored on its runs.
- **Points:** exact bucket 10, neighbouring bucket (`|diff| === 1`) 3, otherwise 0.
- **Leaderboard:** sum of scored points across all cycles for the match; tie-break by more exact picks, then name. Top 50. Users with no scored picks yet are not listed.
- **Chat:** 1–300 characters after trim. 5 attempts per 10 seconds per fan per match (the 6th returns `429` with `Retry-After`; attempts count even if later blocked). Abuse/spam is blocked with `422` and not stored. Allowed messages are saved and broadcast live.

---

## API

Base URL `http://localhost:3000` (or your deployment). All responses are JSON. Errors always look like `{ "error": "message" }`.

| Method | Path | Auth | Body / query | Success |
|---|---|---|---|---|
| GET | `/api/health` | public | — | `200 { "status": "ok" }` |
| POST | `/api/auth/signup` | public | `{ email, password, name }` | `201 { token, user }` |
| POST | `/api/auth/login` | public | `{ email, password }` | `200 { token, user }` |
| GET | `/api/matches` | public | — | `200 { matches: MatchSummary[] }` |
| GET | `/api/matches/:id` | optional | Bearer optional (adds `myPredictions`) | `200 { match: MatchSummary & { myPredictions? } }` |
| GET | `/api/matches/:id/balls` | public | `?since=<seq>&limit=<n>` | `200 { balls: Ball[] }` |
| POST | `/api/matches/:id/predictions` | user | `{ innings, over, bucket }` | `201 { prediction }` |
| GET | `/api/matches/:id/leaderboard` | public | — | `200 { leaderboard: Entry[] }` |
| POST | `/api/matches/:id/chat` | user | `{ text }` | `201 { message }` |
| GET | `/api/matches/:id/chat` | public | `?limit=50` (1..200) | `200 { messages: Message[] }` |
| POST | `/api/matches/:id/ask` | public | `{ question }` | `200 { answer }` |
| POST | `/api/matches/:id/simulate` | **admin** | — | `200 { ball }` |

Status codes: `400` invalid body/params, `401` missing/invalid token, `403` wrong role, `404` unknown match, `409` prediction window closed or duplicate, `422` chat blocked by moderation, `429` chat rate limit, `500` unexpected failure.

- `GET /balls` with `since` returns balls with `seq > since` in ascending order. With `limit`, it returns the latest N balls **after** `since` (still ascending); max 1000.
- `myPredictions` on match detail: latest 20 predictions for the caller in the current cycle (most recent first).
- `/ask` always returns `200` for a valid non-empty question (1–500 chars); refusals are still `{ answer }`.

### Examples

```bash
BASE=http://localhost:3000

# Sign up (role is always fan)
curl -sS -X POST $BASE/api/auth/signup \
  -H 'Content-Type: application/json' \
  -d '{"email":"fan@example.com","password":"secret123","name":"Fan"}'
# -> {"token":"eyJ...","user":{"id":"...","email":"fan@example.com","name":"Fan","role":"fan","createdAt":"..."}}

TOKEN="<paste token>"

# Login
curl -sS -X POST $BASE/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"fan@example.com","password":"secret123"}'

# Match summary (includes the open prediction window)
curl -sS $BASE/api/matches/demo
# -> {"match":{"id":"demo","name":"Mumbai Falcons vs Chennai Lions","status":"live","cycle":4,"innings":1,
#     "score":{"runs":23,"wickets":1,"legalBalls":14,"overs":"2.2","runRate":9.86},
#     "target":null,"nextSeq":842,"nextPrediction":{"innings":1,"over":3},"summaries":[],...}}

# Balls after seq 100, latest 2 only
curl -sS "$BASE/api/matches/demo/balls?since=100&limit=2"

# Predict the open over (use innings/over from nextPrediction)
curl -sS -X POST $BASE/api/matches/demo/predictions \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"innings":1,"over":3,"bucket":"6-10"}'
# -> 201 {"prediction":{"id":"...","cycle":4,"innings":1,"over":3,"bucketIndex":1,"bucket":"6-10","points":null,"scored":false,...}}
# -> 409 {"error":"Prediction window is closed for that over"} or {"error":"You already predicted this over"}

# Leaderboard
curl -sS $BASE/api/matches/demo/leaderboard
# -> {"leaderboard":[{"rank":1,"userId":"...","name":"Fan","points":13,"correct":1,"predictions":2}]}

# Chat
curl -sS -X POST $BASE/api/matches/demo/chat \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"text":"What an over!"}'
# -> 201 {"message":{"id":"...","user":{"id":"...","name":"Fan"},"text":"What an over!","createdAt":"..."}}
# -> 422 {"error":"Message blocked: ...","reason":"..."}
# -> 429 {"error":"Rate limit exceeded. Try again in 7 seconds."} with Retry-After header

curl -sS "$BASE/api/matches/demo/chat?limit=50"

# Ask the match
curl -sS -X POST $BASE/api/matches/demo/ask \
  -H 'Content-Type: application/json' \
  -d '{"question":"Who is the top scorer?"}'
# -> {"answer":"A. Patel is the top scorer with 44 runs from 23 balls..."}

# Admin-only: force the next ball now (fan token -> 403)
curl -sS -X POST $BASE/api/matches/demo/simulate -H "Authorization: Bearer $ADMIN_TOKEN"
# -> 200 {"ball":{...}}
```

### Ball shape (REST and WebSocket)

```json
{
  "type": "ball",
  "seq": 42,
  "matchId": "demo",
  "cycle": 1,
  "innings": 1,
  "over": 3,
  "ballInOver": 4,
  "legal": true,
  "runs": 4,
  "batterRuns": 4,
  "extras": 0,
  "extraType": null,
  "wicket": false,
  "wicketType": null,
  "batter": "R. Sharma",
  "bowler": "M. Starc",
  "text": "M. Starc to R. Sharma, FOUR!",
  "score": { "runs": 58, "wickets": 2, "legalBalls": 16, "overs": "2.4", "runRate": 8.7 },
  "commentary": "Starc to Sharma, FOUR!",
  "createdAt": "2026-12-27T12:00:00.000Z"
}
```

`Ball` rows returned by `GET /balls` use the same shape. `over`/`ballInOver` in message data are 1-based over number + ball within the over; the UI displays cricket over notation (`(over - 1).ballInOver`, e.g. `2.6`, while score overs read `2.0` after that ball).

---

## WebSocket protocol

Connect to `ws(s)://<host>/ws?matchId=demo&since=<lastSeqYouHave>` (use `wss://` on HTTPS; token is not required for the ball stream).

1. Server joins the live room, reads missed balls (`seq > since`) from the database, sends them in order, flushes any live balls received during that read, then sends `ready`.
2. After `ready`, every new ball is sent as it is stored. Clients should still ignore any ball with `seq <= lastSeq`.
3. Heartbeat: protocol pings every 30 s; a client may send `{"type":"ping"}` and receives `{"type":"pong"}`.

Server messages:

| `type` | Shape / meaning |
|---|---|
| `ball` | Ball object above. |
| `ready` | `{ "type":"ready", "matchId":"demo", "lastSeq": 42 }` — replay finished; live streaming starts. |
| `commentary` | `{ "type":"commentary", "matchId":"demo", "seq": 42, "text": "..." }` — commentary for that ball when AI/template finishes. |
| `chat` | `{ "type":"chat", "matchId":"demo", "message": { id, user: { id, name }, text, createdAt } }` |
| `leaderboard` | `{ "type":"leaderboard", "matchId":"demo", "cycle": 1 }` — refetch leaderboard (an over was scored). |
| `innings_end` | `{ "type":"innings_end", "matchId":"demo", "innings": 1, "matchEnded": false, "score": { runs, wickets, legalBalls, overs, runRate } }` |
| `innings_summary` | `{ "type":"innings_summary", "matchId":"demo", "cycle": 1, "innings": 1, "summary": { innings, battingTeam, score, summary, highlights: string[] } }` |
| `match_reset` | `{ "type":"match_reset", "matchId":"demo", "cycle": 2 }` — new cycle started. |
| `error` | `{ "type":"error", "error": "Match not found" | "Replay failed" }` (connection then closes). |

Client reconnect flow: remember `lastSeq` (the hook also keeps last match/balls in `localStorage` for offline display), reconnect with `since=lastSeq`, retry with backoff (0.5 s -> 8 s), and optionally catch up via `GET /balls?since=lastSeq`. `scripts/ws-load.ts` verifies 50 clients receive every ball in order within the latency threshold, and that a disconnected client's replay contains exactly the missed balls in order with no gaps or duplicates.

---

## AI design (grounded, non-blocking, always falls back)

All AI is server-side `fetch` to Groq's OpenAI-compatible endpoint (`GROQ_API_KEY`); no SDK. Models are configured in `src/server/ai.ts` and `src/server/insights.ts` (currently `qwen/qwen3.8-27b` for commentary, moderation and summaries; `openai/gpt-oss-120b` for Ask). Model names are easy to swap if Groq's catalogue changes.

- **Commentary:** fired after the ball transaction commits and the ball is broadcast. Prompt contains only that ball's facts (teams, batter, bowler, runs, extras, wicket, over, ball, score). Saved to `Ball.commentary` and pushed as a `commentary` event. Timeout 4 s; on failure/429/missing key a code-built template line using the same facts is stored. Every ball gets one line, and the score path never waits for the LLM.
- **Innings summary:** at innings end, computes facts from stored balls (score, top scorer, best over, etc.) and asks for a short summary + 3 highlights (timeout 8 s), with a deterministic template fallback. Stored in `Match.summaries` and pushed as `innings_summary` + inside `innings_end`.
- **Moderation:** local bad-word/abuse filter runs first and blocks immediately. Otherwise an LLM check (timeout ~3 s) asks for `{ allowed, reason }`. On any LLM failure the local filter result stands. Blocked messages are never saved or broadcast.
- **Ask the match:** a facts pack is built from DB for the current cycle (score, target, overs, CRR/RRR, both innings scores, top scorers, top wicket-takers, sixes, recent balls, over totals, leaderboard, open prediction window, summaries). Common intents (top scorer, run rate, score, who is winning, last wicket, sixes, best over, leaderboard...) are answered deterministically in code. Other questions go to the LLM with the facts JSON and a system prompt to answer only from facts and otherwise refuse. Every number in an LLM answer is checked against the facts JSON; any invented number replaces the answer with a safe refusal. Off-topic questions get a clear refusal. Missing key/429/timeout falls back to deterministic code.
- Groq free-tier rate limits (`429`) are expected under load; fallbacks keep all features working.

---

## Tests and verification

- **Unit tests (`npm test`):** 31 tests across `tests/cricket.test.ts` (overs formatting, run rate, delivery outcomes, innings ending on 6 overs/3 wickets/ball-by-ball, bucket mapping, adjacent-bucket scoring, partial-over scoring) and `tests/aiGuards.test.ts` (number guard, template commentary, local abuse check, chat rate limiter).
- **Contract smoke (`npm run smoke`):** 42 checks covering health, signup/login, admin role enforcement, balls replay and scorecard consistency, prediction window/lock/duplicate/scoring/leaderboard, WebSocket ready + chat broadcast, chat history, rate limit (6th -> 429), moderation block (422, not saved), commentary presence for every ball, and Ask (top scorer, run rate, off-topic refusal, validation, 404).
- **Load/reconnect (`npm run ws-load`):** 50 concurrent WebSocket clients; asserts every client receives every ball in order within 1000 ms of `createdAt`, reconnected client replay contains exactly the missed balls, and continuous clients see each seq once.
- **Static checks:** `npx tsc --noEmit`, `npm run lint`, `npm run build`.

Last verified locally before hand-off: TypeScript and ESLint clean, 31/31 unit tests, 42/42 smoke checks, 50-client WS load/reconnect pass.

### Manual checklist (phone/browser)

1. Open `/match/demo`; confirm the live pill, score and ball feed update every ~2 s.
2. Toggle theme in the header; reload and confirm the choice persists (default follows system preference, light unless dark is preferred).
3. Sign up at `/login`; confirm the header shows your initial, Predict tab allows a bucket pick, then shows "Locked in".
4. After the over ends, confirm points appear on the leaderboard and a toast appears in Predict.
5. Chat: send a message and see it appear live; try an insult and see the blocked error.
6. Ask: tap "Who is the top scorer?" and confirm the answer matches the scorecard, labelled "From match data".
7. Turn Wi-Fi off/on (or stop/start the server) and confirm the offline/ reconnecting banner and automatic catch-up.
8. Keyboard: Tab through the header/tabs, use Left/Right arrows on the bottom tab bar.

---

## Deployment

Use a host that runs a long-lived Node process with WebSockets — **Railway**, **Render**, or **Fly.io** — with a managed Postgres (e.g., Neon). Vercel serverless is not suitable for this custom server.

1. Push the repository to GitHub.
2. Create a Postgres database and copy its direct connection string into `DATABASE_URL`.
3. Create a new service from the repo using the included `Dockerfile`; set env vars `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `GROQ_API_KEY` (optional), `SIM_INTERVAL_MS=2000`. Keep **one** instance.
4. Deploy, open the HTTPS URL, and confirm `/api/health`, `/match/demo`, and live ball updates.
5. Run the tests against the deployed URL:
   ```bash
   BASE_URL=https://your-app.example npm run smoke
   BASE_URL=https://your-app.example npm run ws-load
   ```
6. Put the live URL at the top of this README.

---

## Limitations / notes

- The simulator is the only source of live data (no real cricket feed); the match loops continuously, resetting score every ~2 minutes while points carry over.
- In-memory WebSocket hub and chat rate limiter mean the app is designed for a single server instance. Horizontal scaling would need a shared pub/sub (e.g., Redis) and shared rate-limit store.
- JWT is stored in `localStorage` for this single-page demo (no refresh-token rotation, no password reset/email verification, no admin UI — admin routes are API-only).
- AI output depends on Groq availability; deterministic fallbacks keep every feature functional, and AI model names may need updating if Groq retires a model.
- `match_reset` starts a new cycle; leaderboard points intentionally accumulate across cycles, while `myPredictions` and summaries are per current cycle (summaries stored per cycle/innings).
