# Krikbuzz Live — Plan for Tonight (Hackathon Build)

Goal: a live cricket match centre that feels alive. One demo match (`id: demo`) runs forever, every ball reaches every fan fast, predictions and chat work, and AI writes commentary and answers questions using only real stored data. We submit tonight with a public URL, passing tests, and a clean README.

Stack: **Next.js 15 (App Router) + TypeScript + custom Node server (for WebSocket) + Postgres (Prisma) + Groq LLM (with safe fallbacks) + Tailwind CSS**.

---

## 1. What we are building (plain words)

- **One always-live demo match.** A small simulator in our server creates a new ball every 2.5 seconds, forever. Each ball is saved in the database with a sequence number (`seq`) that only goes up.
- **Everyone sees the same thing at the same time.** The server pushes each new ball over a WebSocket to all fans watching that match. If a fan loses network, they reconnect, tell us their last `seq`, and get every missed ball in order first, then live balls.
- **Fans can predict.** Before an over starts, a fan guesses the next over's run bucket: `0-5`, `6-10`, or `11+`. The guess locks when the over starts. When the over ends we score it: 10 points for exact bucket, 3 points for the neighbouring bucket, 0 otherwise. A live leaderboard shows who is winning.
- **Fans can chat.** Messages appear in real time. Max 5 messages per 10 seconds. AI moderation blocks abuse with HTTP 422.
- **AI helps, never lies.**
  - One line of commentary per ball, written from that ball's data only. It runs in the background, so it never slows down the live score.
  - "Ask the match" answers questions like "who is the top scorer?" using only our stored data. If the data cannot answer, it says so.
- **Mobile-first UI** that looks great on a phone, with loading, empty, and error states, and basic keyboard/screen-reader support.

---

## 2. Folder layout

```
krikbuzz/
  server.ts                      # custom server: Next.js + WebSocket on /ws + starts simulator
  prisma/schema.prisma
  src/
    app/
      page.tsx                   # home: opens the demo match
      match/[id]/page.tsx        # the match centre UI
      login/page.tsx             # login / signup
      api/
        health/route.ts
        auth/signup/route.ts
        auth/login/route.ts
        matches/route.ts
        matches/[id]/route.ts            # extra: match detail + open prediction window
        matches/[id]/balls/route.ts
        matches/[id]/predictions/route.ts
        matches/[id]/leaderboard/route.ts
        matches/[id]/chat/route.ts       # POST (and GET history, extra)
        matches/[id]/ask/route.ts
        matches/[id]/simulate/route.ts   # admin only
    server/                      # Node-only code, never imported by client components
      db.ts                      # Prisma singleton
      auth.ts                    # password hash, JWT sign/verify, requireUser / requireAdmin
      hub.ts                     # WebSocket hub + in-process event bus (on globalThis)
      simulate.ts                # demo match simulator loop
      cricket.ts                 # overs, run rate, buckets, pure math functions
      matchService.ts            # recordBall transaction, prediction scoring, state, replay
      ai.ts                      # LLM calls + prompts + fallbacks
      moderation.ts              # local bad-word filter + LLM check
    components/                  # Scoreboard, BallFeed, PredictCard, Leaderboard, Chat, Ask, Auth
    lib/                         # client helpers: api fetch, useMatch hook, localStorage
  scripts/
    smoke.ts                     # checks every contract endpoint
    ws-load.ts                   # 50 clients, latency check, reconnect replay check
  tests/                         # vitest unit tests for cricket math + scoring
  README.md
  PLAN.md
```

Install: `next react react-dom typescript tailwindcss ws @types/ws prisma @prisma/client bcryptjs jose zod tsx vitest @types/node`.
No LLM SDK needed: call the Groq HTTP API with plain `fetch`.

---

## 3. Data model (Postgres, Prisma)

| Table | Important fields |
|---|---|
| `User` | `id`, `email` (unique), `passwordHash`, `name`, `role` (`fan` or `admin`), `createdAt` |
| `Match` | `id` (e.g. `demo`), `name`, `teams`, `cycleStartSeq`, `nextSeq`, `innings` (1 or 2), `runs`, `wickets`, `legalBalls`, `target`, `status` (`live` / `break`), `updatedAt` |
| `Ball` | `id`, `matchId`, `seq`, `cycle`, `innings`, `over` (1-based), `ballInOver`, `legal`, `runs` (all runs off this delivery), `batterRuns`, `extras`, `extraType`, `wicket`, `wicketType`, `batter`, `bowler`, `text`, `commentary` (nullable), `createdAt`. **Unique `(matchId, seq)`** |
| `Prediction` | `id`, `userId`, `matchId`, `cycle`, `innings`, `over`, `bucketIndex` (0,1,2), `bucket` (label), `points` (nullable until scored), `scored` (bool), `createdAt`. **Unique `(userId, matchId, cycle, innings, over)`** |
| `ChatMessage` | `id`, `matchId`, `userId`, `text`, `createdAt` |

Why `cycle`: the demo match loops forever. `seq` never resets, but innings/over numbers repeat after a reset. `cycle` (a counter on `Match`) keeps predictions and per-loop stats separate. Leaderboard points add up across cycles.

---

## 4. Exact API contract and our choices

All JSON. Errors always look like `{ "error": "..." }`.

| Endpoint | Auth | What it does |
|---|---|---|
| `GET /api/health` | public | `{ "status": "ok" }` |
| `POST /api/auth/signup` `{email,password,name}` | public | creates a **fan** (ignore any role sent by client), returns `{ token, user }` |
| `POST /api/auth/login` `{email,password}` | public | returns `{ token, user }` |
| `GET /api/matches` | public | list of matches with current score summary |
| `GET /api/matches/:id/balls?since=<seq>` | public | `{ balls: [...] }`, every ball with `seq > since`, in order. Optional `limit` (used by UI to get the latest N) |
| `POST /api/matches/:id/predictions` `{innings, over, bucket}` | fan/admin | saves prediction for the open window, returns prediction |
| `GET /api/matches/:id/leaderboard` | public | ranked list with points |
| `POST /api/matches/:id/chat` `{text}` | fan/admin | rate limit, moderate, save, broadcast; returns the saved message |
| `GET /api/matches/:id/chat?limit=50` | public | recent chat history (extra, for UI) |
| `POST /api/matches/:id/ask` `{question}` | public | `{ answer: "..." }` |
| `POST /api/matches/:id/simulate` | **admin only** | forces the next ball now, returns `{ ball }`. 401 no token, 403 fan |
| `WS /ws?matchId=<id>&since=<seq>&token=<jwt>` | public | ball stream (token only needed for chat) |

Status codes: `400` bad body, `401` missing/bad token, `403` wrong role, `404` unknown match, `409` prediction locked or already made, `422` chat blocked by moderation, `429` chat rate limit.

**Ambiguities we lock down and write in the README:**
- `innings` and `over` are **1-based** (over 1 to 6).
- `bucket` accepts the labels `"0-5"`, `"6-10"`, `"11+"` **and** the numbers `0`, `1`, `2`. Store both index and label. Return `bucket` as the label plus `bucketIndex`.
- Over runs = sum of `runs` of every delivery in that over, **including extras**.
- `GET /api/matches/:id` (extra) returns `nextPrediction: { innings, over }` or `null` (window closed), so the UI and testers always know what is open.

**Ball shape** (same object from HTTP and WebSocket):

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
  "text": "4 runs",
  "score": { "runs": 58, "wickets": 2, "legalBalls": 16, "overs": "2.4", "runRate": 8.7 },
  "commentary": null,
  "createdAt": "2026-12-27T12:00:00.000Z"
}
```

Other WebSocket message types we send (extra, does not break the contract):

- `{ "type": "ready", "lastSeq": 42 }` — sent after replay finishes, live mode starts.
- `{ "type": "commentary", "seq": 42, "text": "..." }` — one line for that ball when AI finishes.
- `{ "type": "chat", "message": { id, user: { id, name }, text, createdAt } }`
- `{ "type": "leaderboard", "cycle": 1 }` — hint to refetch leaderboard after an over is scored.
- `{ "type": "innings_end", "innings": 1, "summary": {...} }` — bonus G2.
- `{ "type": "match_reset", "cycle": 2 }` — demo loop restarted.

### Auth details

- Passwords hashed with `bcryptjs`. JWT signed with `jose` (`JWT_SECRET`), payload `{ sub: userId, role }`, 7-day expiry.
- `requireUser(req)` reads `Authorization: Bearer <token>`. `requireAdmin` also checks `role === "admin"`.
- On server start, seed the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Put those credentials in the README so reviewers can call `/simulate`.
- Make public: health, matches, balls, leaderboard, ask, chat history. Require login only where the contract needs it: predictions, chat, simulate.

---

## 5. How the live feed works (the heart of the app)

### 5.1 Simulator (`server/simulate.ts`)

- On server start: make sure match `demo` exists and is `live`; start the loop if not already running (guard with `globalThis` so dev hot reload does not start two loops).
- Loop with `setTimeout` every **2500 ms** (safe: "at least one ball every 3 seconds"). Call `recordBall(matchId)` once per tick. Do not overlap ticks.
- Restart safe: read state from the `Match` row, never from memory. If the server restarts, it continues from stored `nextSeq`, score, innings.
- Match format for the demo: 2 innings, **6 overs per innings or 3 wickets**, 6 batters and 4 bowlers per team with made-up names. After innings 2 ends, pause 5 seconds, then reset score and start a new cycle with `cycle + 1`. `seq` keeps going up forever.
- Outcome table (simple random): dot 35%, 1 run 28%, 2 runs 10%, 3 runs 2%, 4 runs 12%, 6 runs 6%, wicket 5%, wide 4% (wide = 1 run, not a legal ball). Tune for fun.

### 5.2 Writing one ball safely (`matchService.recordBall`)

One database transaction, always:

1. `SELECT ... FOR UPDATE` on the `Match` row. This makes `seq` and score math race-free even if `/simulate` and the timer fire together.
2. `seq = match.nextSeq`, then `nextSeq + 1`.
3. Pick the outcome, update score: `runs`, `wickets`, `legalBalls` (legal balls only), current over number, innings end checks.
4. Insert the `Ball` row.
5. If this delivery completed the over (6th legal ball) **or** ended the innings mid-over:
   - compute over total runs, bucket, score every unscored prediction for `(cycle, innings, over)`: exact bucket +10, neighbour bucket +3,
   - mark predictions scored.
6. If innings ended: mark break or move to innings 2 / reset cycle, store facts for the innings summary.
7. Commit.

Then (after commit) publish `{ type: "ball", ... }` on the event bus, refresh leaderboard event if scoring happened, and fire background jobs (commentary, innings summary). **Never await the LLM inside this path.**

### 5.3 WebSocket hub (`server/hub.ts` + `server.ts`)

- `ws` server with `noServer: true`. In `server.ts`, handle the HTTP `upgrade` event:
  - path `/ws` → our hub,
  - any other upgrade → `app.getUpgradeHandler()(req, socket, head)` so Next dev hot reload keeps working.
- Parse `matchId`, `since` (default 0), optional `token`. Keep a `Map<matchId, Set<socket>>`.
- **Subscribe before replay, buffer live balls, then flush.** This is how we guarantee no gaps and no duplicates:

1. Join the live room for the match immediately. Incoming live balls for this socket go into a small buffer, not to the socket.
2. Read balls from DB: `seq > since` ordered by `seq`, send them all.
3. Send buffered live balls whose `seq` is greater than the last replayed `seq`; drop the rest.
4. Remove the buffer; send `{ type: "ready" }`; now stream live directly.
5. Client also ignores any ball with `seq <= its lastSeq` as a second safety net.

- Heartbeat: ping every 30 s, kill sockets that did not answer the previous ping. Remove closed sockets from rooms.
- Fan-out is plain in-memory socket sends. 50 clients is nothing.
- HTTP `GET /balls?since=` uses the same replay query, so the client can catch up by polling if WebSocket fails.
- Event bus between `server.ts` and Next route handlers: put one `EventEmitter` on `globalThis.__krikbus`. Next bundles route handlers separately, so module-level variables are not shared, but `globalThis` is (same Node process). Same trick for the Prisma client singleton.

### 5.4 Client reconnect (in `useMatch` hook)

- Keep `lastSeq` in memory and in `localStorage`.
- Connect to `ws(s)://<same host>/ws?matchId=demo&since=<lastSeq>`.
- On open and on every message: update score from the ball, prepend ball to feed (ignore if `seq <= lastSeq`), set `lastSeq = seq`.
- On close: show "Reconnecting..." dot, retry with short backoff (0.5s, 1s, 2s, 4s, max 4s). Before retrying (or in parallel) do one `GET /balls?since=lastSeq` to catch up fast. Reconnect resets `since` to the newest `lastSeq`, so nothing is missed.
- New fan with no `lastSeq`: load `GET /balls?since=0&limit=200` for the recent feed, set `lastSeq` to the last one, then connect WebSocket.

---

## 6. Predictions and leaderboard rules

- **Open window** (`nextPrediction`) comes from the match state:
  - no ball bowled in this innings yet → `{ innings, over: 1 }`
  - otherwise → next over number of the current innings; if the innings just finished and the next innings has not started → `{ innings + 1, over: 1 }`
  - match cycle finished / during reset break → `null`
- **Locked:** once the first ball of over N is stored, any POST for over N returns `409 "Prediction window is closed for that over."` Posting for any over that is not the open window also returns 409.
- **One per fan per over:** the unique constraint does the work; catch the error and return `409 "You already predicted this over."`
- **Scoring** (runs in the over including extras): bucket index for total `<=5` is 0, `<=10` is 1, else 2. Points: same index = 10, `|diff| == 1` = 3, else 0. If an innings ends mid-over, score that partial over using runs scored so far.
- **Leaderboard:** sum of points per user (`GROUP BY userId`), tie-break by fewer predictions then name. Return `{ leaderboard: [{ rank, userId, name, points, correct, predictions }] }` top 50. Refetch on the `leaderboard` WS message.
- UI: one card with the open over ("Predict over 4 — innings 1") and 3 big buttons. After submitting show "Locked in: 6-10". If the API says locked, refresh the window. Show result when the next `leaderboard`/ball update arrives.

---

## 7. Chat rules

Order inside `POST /api/matches/:id/chat`:

1. Auth required. Trim text. Must be 1–300 chars, else 400.
2. **Rate limit:** in-memory sliding window per user (max 5 attempts per 10 seconds). 6th → `429` with `Retry-After`. (Counts attempts so blocked spam still gets limited. If we scale to 2 instances later, move this to Redis or DB.)
3. **Moderation:**
   - Fast local bad-word/abuse list first → if hit, 422 immediately.
   - Then LLM check (Groq, small model, 2.5 s timeout): prompt asks for JSON `{ "allowed": boolean, "reason": "..." }` for abuse, hate, threats, sexual content, spam.
   - Not allowed → `422 { "error": "Message blocked by moderation", "reason": "..." }`, nothing saved.
   - LLM error or timeout → fall back to local filter only, so chat never dies because of the LLM.
4. Save message, then publish `{ type: "chat", message }` on the bus so every WS client sees it right away. Return saved message (201 or 200).

UI: chat list with name and time, input with send button, Enter sends, disabled while sending. Show clear inline errors for 429 ("Slow down, try again in a few seconds") and 422 ("Message blocked: ..."). Load last 50 messages on open.

---

## 8. AI features (grounded, non-blocking, always fall back)

Use **Groq** (fast, free tier, OpenAI-compatible): `POST https://api.groq.com/openai/v1/chat/completions`.
Models: `llama-3.1-8b-instant` for commentary + moderation, `llama-3.3-70b-versatile` for Ask. Put the key in `GROQ_API_KEY` (server only). If the key is missing or the call fails, every feature has a code-built fallback, so the demo and all tests still pass.

### 8.1 Ball commentary (M6a)

- After the ball is committed and sent to clients, call `generateCommentary(ball)` in the background (no await in `recordBall`).
- Prompt gets **only that ball's data**: batter, bowler, runs, extras, wicket, over, ball number, teams, current score. System prompt: "Write ONE short live cricket commentary line, max 15 words. Use only these facts. Do not invent player names, scores or events. No emojis."
- Timeout 4 s. On success: save to `Ball.commentary`, publish `{ type: "commentary", seq, text }`. On failure/timeout: use a template built in code ("M. Starc bowls a wide. 1 extra run.") with the same facts, save it, publish it. Every ball ends up with a line.
- UI shows a subtle "..." placeholder under the newest ball until the line arrives.
- Result: live scores are never delayed by AI.

### 8.2 Ask the match (M6b)

Answer in two layers so numbers can never be invented:

1. **Facts pack from the DB** (current cycle only, built in `matchService`): score, target, overs, run rate, required run rate, both innings scores, top scorers (runs, balls, strike rate), top wicket takers, most sixes, last 5 balls, last wicket, over-by-over totals, top 5 leaderboard, current open prediction window, innings summaries if any.
2. **Intent answers in code first.** Match keywords/regex for: top scorer/scorer, current score, run rate, wickets, who is winning / who needs what, last wicket, sixes, best over, leaderboard leader, "who won the last over". Compute the sentence directly from facts. These are fully deterministic and grounded.
3. **LLM for the rest.** Give the model the facts pack as JSON and the question. System prompt: "Answer only from FACTS. If the answer is not in FACTS, reply exactly: I don't have that in the match data. Never invent numbers or names." Then **check the answer**: every number in the LLM answer must appear in the facts JSON. If a new number appears, ignore the LLM answer and reply with a safe line ("I can only answer from stored match data."). Timeout 6 s; on failure use a short deterministic answer or the refusal line.
4. Refuse off-topic or future prediction questions ("weather", "who will win the toss") with: "I can only answer from this match's stored data, and that is not in it."
5. Always return HTTP 200 with `{ answer }` for any non-empty question.

### 8.3 Innings summary (bonus G2)

When an innings ends: compute facts in code (score, top scorer, best over, fall of wickets, best prediction bucket). Ask the LLM for a short summary + exactly 3 highlights, or build them with templates. Store on `Match` / a small `InningsSummary` table (or JSON field) and broadcast `{ type: "innings_end", summary }`. UI shows a dismissible card.

---

## 9. UI plan (mobile first, dark green cricket theme)

One main page: `/match/demo` (home `/` redirects there and also lists matches). Tailwind, centered `max-w-md`, bottom tab bar: **Live**, **Predict**, **Chat**, **Ask**.

- **Sticky header:** teams, score `58/2`, overs `9.4` (actually `2.4`), run rate, `LIVE` pill, connection dot (green live / amber reconnecting / red offline). Score area has `aria-live="polite"` (a wicket can be `assertive`).
- **Live tab:** newest ball card (big: `4`, `W`, `wd`), then ball feed (newest first or a growing log, `role="log"`). Colour-code: 4/6 green, wicket red, extras amber. Each card: over.ball, batter to bowler, runs, commentary line when ready.
- **Predict tab:** open over card with 3 big buttons, locked state with your pick, points toast on scoring, leaderboard list with rank, name, points (highlight current user).
- **Chat tab:** message list, input + Send, inline error messages, sign-in prompt when logged out.
- **Ask tab:** suggested chips ("Who is the top scorer?", "What is the run rate?", "Who is winning?"), input, answer cards labelled "From match data".
- **Auth:** simple `/login` page with Sign in / Sign up toggle. Store token + user in `localStorage`. Header shows name or "Sign in".
- **States everywhere:** skeleton while first load happens; empty states ("No balls yet. The first ball is coming."); error banner with Retry button when API fails; disabled/loading buttons; toast for network loss.
- **Accessibility basics:** semantic HTML (`header`, `main`, `nav`, `button`, `label`), real buttons (not divs), visible focus rings, `aria-label` on icon-only buttons, `aria-live` for score and chat, keyboard-friendly tabs, enough contrast, 16px+ inputs so iOS does not zoom.
- Use the token in `Authorization: Bearer` for predictions and chat. Add a small `api.ts` helper that throws typed errors with status codes so UI can react to 409/422/429.

---

## 10. Testing plan (do not skip — "Engineering" is 15 points)

- **Unit tests (vitest, `tests/`):** overs formatting (`10 legal balls → "1.4"`), run rate, ball outcome → state update, innings end at 6 overs / 3 wickets, bucket mapping, adjacent bucket scoring, partial over at innings end. Pure functions in `cricket.ts` make this fast to write.
- **Contract script `scripts/smoke.ts`:** hits every endpoint end to end: health, signup, login, list matches, balls since 0, wait for a new ball and check score adds up (sum of ball runs equals score), predict open over (valid + duplicate 409 + wrong over 409), wait for over end and check leaderboard moved, chat ok, chat 6th in 10s → 429, chat abuse → 422, ask top scorer matches DB, simulate with fan token → 403 and with admin token → 200, /ws receives balls. Run it against the deployed URL too (`BASE_URL=... npm run smoke`).
- **Load and reconnect script `scripts/ws-load.ts`:** open 50 sockets on the demo match, record time from ball `createdAt` (or server timestamp) to receipt, assert all 50 get every ball and max latency < 1000 ms. Then one socket disconnects for 10 s, reconnects with its last `seq`, assert it receives exactly all missed balls in order, no gaps, no duplicates.
- **Manual phone check:** open the live URL on a phone, lock it, unlock, see it catch up. Turn Wi-Fi off/on and see reconnect.
- **Git:** `git init` early, commit after every block with clear messages. Push to GitHub. Keep README updated as you go.

---

## 11. Bonus features — do them in this order, only after core is deployed and smoke passes

1. **G2 Innings summary (1h):** as in 8.3. Very visible, high value.
2. **PWA + offline scorecard (45m, simple version):** `manifest.json`, icon, service worker caching the app shell; save last score + last 20 balls in `localStorage`; when offline show last known score with an "Offline — last known score" banner. This already gives the offline scorecard feel without heavy work.
3. **Wicket notifications (45–60m):** while the page is open, use the browser `Notification` API on a wicket (ask permission only on a button click). Full Web Push (service worker + VAPID + `web-push` package + subscription endpoint) only if time is left.
4. **Voice Ask the match (30m, easy):** mic button using `webkitSpeechRecognition` (Chrome/Android), fills the Ask input and sends. Hide if unsupported.
5. **G1 Redis pub/sub (1–1.5h, riskiest — do last):** only if time remains after deploy. With `REDIS_URL`, ball/chat/leaderboard events go through Redis channels `match:<id>`; each hub instance subscribes and fans out to its sockets. PoC: run two Node processes on ports 3000 and 3001 with the same DB + Redis, connect clients to both, confirm both get every ball. Keep the in-process bus working when `REDIS_URL` is unset.

If time is short, cut bonus items — never cut core contract items.

---

## 12. Deployment (do this early, not at midnight)

- Vercel alone will not work for a long-lived WebSocket custom server. Use **Railway or Render (or Fly.io)** running one container with a Dockerfile, plus a free **Neon or Supabase Postgres**. Keep it at one instance (scaling is only the G1 bonus).
- `Dockerfile`: install deps, `npx prisma generate`, `next build`, start with `NODE_ENV=production tsx server.ts`. Start command runs `prisma migrate deploy` (or `prisma db push`) before the server. Listen on `process.env.PORT`.
- Must use `wss://` automatically on https pages: build URL as `(location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws?..."`.
- Env vars: `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `GROQ_API_KEY`, `SIM_INTERVAL_MS=2500`, `PORT`.
- Deploy by end of Block 3/4 with a hello-world + DB so the public URL exists. Redeploy after each block. Run the smoke and load scripts against the live URL. Check that the simulator auto-starts there and that `/api/health` is fast.
- README must include: live URL, what it does, screenshots (phone), quickstart, env example, API table with real curl examples and example responses, WS protocol, simulator rules, prediction rules (1-based overs, buckets include extras, 10/3 points, partial over rule), AI design + fallbacks, test commands, admin test credentials, limitations.

---

## 13. Next.js and Node gotchas that save hours

1. **Custom server for WebSocket:** create `http.createServer`, pass to `next({ dev })`, use `ws` `WebSocketServer({ noServer: true })`, route upgrades on path `/ws` to our hub and give all other upgrades to `app.getUpgradeHandler()` (needed for dev HMR). Scripts: `"dev": "tsx watch server.ts"`, `"build": "prisma generate && next build"`, `"start": "NODE_ENV=production tsx server.ts"`.
2. **Shared state:** `server.ts` and route handlers run in the same Node process but are bundled separately. Module-level variables are not shared. Put the event bus, Prisma client, hub registry, and simulator-started flag on `globalThis` (`lib bus / db / hub singleton pattern`).
3. **Do not start the simulator twice** in dev (hot reload). Guard on `globalThis`. Guard Prisma client the same way.
4. **Node runtime only:** no `export const runtime = "edge"` on API routes (Prisma and WS need Node). App Router route handlers default to Node, so just leave it.
5. **Race safety:** all ball writes go through `recordBall` in one transaction with a row lock on the match row. Never compute `seq` outside the transaction.
6. **Publish after commit.** The ball is in the DB before any socket or commentary job sees it. Replay always reads DB, so a client can never get a ball that is not stored.
7. **LLM is never in the critical path.** Commentary async; moderation and Ask have timeouts + fallbacks. Missing API key must never crash anything.
8. **WS auth:** browsers cannot set headers on WebSocket, so accept `token` as a query param for chat; balls need no token.
9. **zod** for every request body; return `{ error }` JSON on every failure (never HTML error pages).
10. **Test server startup cost:** `/api/health` must not touch anything slow. Simulator should fire its first ball about 1 s after boot so a tester connecting right away sees live activity.
11. **Time:** Groq calls can be slow at times. Keep prompts tiny, cap `max_tokens` (commentary ~30 tokens, moderation ~40, ask ~120).

---

## 14. Tonight's schedule (about 8 hours; adjust to your start time)

| Block | Time | Work | Done when |
|---|---|---|---|
| 1 | 45m | `create-next-app` (TS, Tailwind, App Router), install deps, Prisma schema + migrate, seed admin, `server.ts` skeleton, `/api/health` | health returns ok, first commit |
| 2 | 1h | Auth (signup, login, JWT, requireUser/Admin), `GET /api/matches`, `GET /api/matches/:id`, ensure demo match on boot | auth + matches pass via curl |
| 3 | 1h15 | `cricket.ts`, `recordBall` transaction, ball API with `since`, `hub.ts` WS with buffer+replay, `server.ts` upgrade routing, simulator loop, **first deploy** | two terminals see balls live; reconnect gets missed balls |
| 4 | 1h | Predictions (window, lock, unique, scoring at over end), leaderboard + event, `/simulate` admin check | smoke: predict → over ends → points on leaderboard |
| 5 | 45m | Chat (rate limit, local filter, LLM moderation + fallback, save, broadcast, history) | 6th message 429, abuse 422, messages appear live |
| 6 | 1h | AI: Groq helper with timeout + fallback, commentary job, facts pack, Ask intents + LLM + number check, refusal | every ball has a line; ask numbers match DB |
| 7 | 1h15 | UI: hook with reconnect, scoreboard, feed, predict, leaderboard, chat, ask, login, states, accessibility | looks good on phone, all flows work |
| 8 | 1h | Smoke + load (50 clients) + unit tests, redeploy, README, phone test, fix bugs | all checks green on live URL |
| 9 | remaining | Bonus in order: innings summary, PWA offline, notifications, voice, Redis | only after core is solid |

Commit after each block. Deploy by end of Block 3. Write README while things are fresh, not in the last 15 minutes.

---

## 15. Final submission checklist

- [ ] Live HTTPS URL opens on a phone without login; demo match is live and scoring every ~2.5 s
- [ ] `GET /api/health` → `{ "status": "ok" }`
- [ ] Signup, login return `{ token, user }`; signup cannot create admin; fan gets 403 on simulate, admin gets 200
- [ ] `GET /api/matches` lists `demo`; `GET /api/matches/demo/balls?since=N` returns only seq > N in order
- [ ] WebSocket `/ws?matchId=demo&since=N`: 50 clients all receive every ball in under 1 s; reconnect misses nothing, no duplicates
- [ ] Scoreboard numbers correct: overs use legal balls only, run rate right, score equals sum of balls
- [ ] Prediction: accepted only in open window, locked at over start, one per fan per over (409), scored 10/3 after over, leaderboard live
- [ ] Chat: live for all, 6th message in 10 s → 429, abusive message → 422, blocked messages not shown
- [ ] Every ball gets one grounded AI commentary line, live feed is not slowed when LLM is slow or down
- [ ] Ask the match: top scorer / run rate answers match DB; off-topic question gets a clear refusal; LLM-off fallback still answers
- [ ] UI: mobile, loading, empty, error states, connection status, keyboard usable, labels, focus styles
- [ ] README: live URL, API with examples, rules and assumptions, architecture, tests, admin credentials, env, limitations
- [ ] Git history has clear commits; tests pass against the live URL
- [ ] Bonus (as many as finished): innings summary, PWA offline scorecard, wicket notifications, voice ask, Redis two-instance proof
