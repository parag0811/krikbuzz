import WebSocket from "ws";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const WS_BASE = BASE.replace(/^http/, "ws");
const CLIENTS = Number(process.env.CLIENTS ?? 50);
const MAX_LATENCY_MS = Number(process.env.MAX_LATENCY_MS ?? 1000);
const MATCH_ID = process.env.MATCH_ID ?? "demo";

type BallMsg = {
  type: string;
  seq?: number;
  matchId?: string;
  createdAt?: string;
  lastSeq?: number;
};

type ClientRecord = {
  name: string;
  ws: WebSocket;
  received: Map<number, { at: number; latencyMs: number; order: number; live: boolean }>;
  order: number;
  ready: boolean;
  readyLastSeq: number | null;
  closed: boolean;
};

const clients: ClientRecord[] = [];
let maxSeqSeen = 0;
let failures = 0;

function fail(message: string) {
  failures += 1;
  console.error(`FAIL: ${message}`);
}

function pass(message: string) {
  console.log(`PASS: ${message}`);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openClient(name: string, since: number): Promise<ClientRecord> {
  const ws = new WebSocket(`${WS_BASE}/ws?matchId=${MATCH_ID}&since=${since}`);
  const record: ClientRecord = {
    name,
    ws,
    received: new Map(),
    order: 0,
    ready: false,
    readyLastSeq: null,
    closed: false,
  };
  ws.on("message", (raw) => {
    let msg: BallMsg;
    try {
      msg = JSON.parse(String(raw)) as BallMsg;
    } catch {
      return;
    }
    if (msg.type === "ready") {
      record.ready = true;
      record.readyLastSeq = typeof msg.lastSeq === "number" ? msg.lastSeq : null;
      return;
    }
    if (msg.type === "ball" && typeof msg.seq === "number") {
      const at = Date.now();
      const createdAt = msg.createdAt ? new Date(msg.createdAt).getTime() : at;
      record.order += 1;
      if (!record.received.has(msg.seq)) {
        record.received.set(msg.seq, { at, latencyMs: at - createdAt, order: record.order, live: record.ready });
      }
      if (msg.seq > maxSeqSeen) maxSeqSeen = msg.seq;
    }
  });
  ws.on("close", () => {
    record.closed = true;
  });
  ws.on("error", (err) => {
    fail(`${name} socket error: ${err.message}`);
  });
  return record;
}

function waitForReady(clientsToWait: ClientRecord[], timeoutMs = 10000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (clientsToWait.every((client) => client.ready)) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error("timed out waiting for ready"));
      }
    }, 50);
  });
}

async function waitForSeq(target: number, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (maxSeqSeen < target) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`timed out waiting for seq ${target}, saw ${maxSeqSeen}`);
    }
    await sleep(100);
  }
}

function assertContinuous(
  record: ClientRecord,
  fromSeqExclusive: number,
  upToInclusive: number,
  latencyFromSeqExclusive: number,
) {
  const seqs = [...record.received.keys()].sort((a, b) => a - b);
  const expected: number[] = [];
  for (let seq = fromSeqExclusive + 1; seq <= upToInclusive; seq += 1) expected.push(seq);
  const missing = expected.filter((seq) => !record.received.has(seq));
  if (missing.length > 0) {
    fail(`${record.name} missing seqs: ${missing.slice(0, 10).join(",")}`);
    return;
  }
  for (let i = 0; i < seqs.length; i += 1) {
    if (seqs[i] !== expected[i]) {
      fail(`${record.name} out of order or duplicated around ${seqs[i]} vs ${expected[i]}`);
      return;
    }
  }
  let worst = 0;
  for (const [seq, entry] of record.received) {
    if (seq > latencyFromSeqExclusive && entry.live) worst = Math.max(worst, entry.latencyMs);
  }
  if (worst > MAX_LATENCY_MS) {
    fail(`${record.name} max live latency ${worst}ms exceeds ${MAX_LATENCY_MS}ms`);
  }
}

async function main() {
  console.log(`Load test against ${WS_BASE} with ${CLIENTS} clients for match "${MATCH_ID}"`);

  const before = await fetch(`${BASE}/api/matches/${MATCH_ID}/balls?since=0`).then((res) =>
    res.json() as Promise<{ balls: { seq: number }[] }>,
  );
  const baseline = before.balls.length > 0 ? before.balls[before.balls.length - 1].seq : 0;
  maxSeqSeen = baseline;
  console.log(`Baseline seq from HTTP: ${baseline}`);

  for (let i = 0; i < CLIENTS; i += 1) {
    clients.push(await openClient(`client-${i + 1}`, baseline));
  }
  await waitForReady(clients);
  pass(`all ${CLIENTS} clients connected and ready`);
  const connectedAt = Date.now();

  await waitForSeq(baseline + 3, 30000);
  await sleep(1500);
  const phase1EndSeq = maxSeqSeen;

  for (const client of clients) {
    for (const [seq, entry] of client.received) {
      if (seq > baseline && entry.order === 0) {
        fail(`${client.name} bad order state at seq ${seq}`);
      }
    }
    assertContinuous(client, baseline, phase1EndSeq, baseline);
  }
  pass(`phase 1: every ball ${baseline + 1}..${phase1EndSeq} reached all ${CLIENTS} clients in order within ${MAX_LATENCY_MS}ms`);

  const reconnecting = clients[0];
  const lastSeenBeforeClose = Math.max(...reconnecting.received.keys(), baseline);
  reconnecting.ws.close();
  await sleep(200);
  await waitForSeq(lastSeenBeforeClose + 2, 20000);

  const reconnected = await openClient("client-1-reconnected", lastSeenBeforeClose);
  clients[0] = reconnected;
  await waitForReady([reconnected]);
  const readySeq = reconnected.readyLastSeq ?? lastSeenBeforeClose;
  const replayedSeqs = [...reconnected.received.keys()]
    .filter((seq) => seq <= readySeq)
    .sort((a, b) => a - b);
  if (replayedSeqs.length < 1) {
    fail("reconnected client received no replayed balls");
  } else {
    pass(
      `reconnected client replayed ${replayedSeqs.length} missed ball(s) before ready (seq ${replayedSeqs[0]}..${replayedSeqs[replayedSeqs.length - 1]})`,
    );
  }
  assertContinuous(reconnected, lastSeenBeforeClose, readySeq, readySeq);

  const seqBeforeLiveWait = maxSeqSeen;
  await waitForSeq(seqBeforeLiveWait + 1, 15000);
  await sleep(500);
  const finalSeq = maxSeqSeen;

  assertContinuous(reconnected, lastSeenBeforeClose, finalSeq, readySeq);
  pass(`reconnected client received every seq ${lastSeenBeforeClose + 1}..${finalSeq} exactly once in order`);

  for (let i = 1; i < clients.length; i += 1) {
    assertContinuous(clients[i], baseline, finalSeq, baseline);
  }
  pass(`all ${CLIENTS - 1} continuous clients received every seq up to ${finalSeq} exactly once within ${MAX_LATENCY_MS}ms`);

  const duration = ((Date.now() - connectedAt) / 1000).toFixed(1);
  const sample = clients[1]?.received;
  if (sample && sample.size > 0) {
    let worst = 0;
    for (const [seq, entry] of sample) { if (seq > baseline && entry.live) worst = Math.max(worst, entry.latencyMs); }
    console.log(`Sample latency (worst of client-2): ${worst}ms over ${sample.size} balls in ${duration}s`);
  }

  for (const client of clients) client.ws.close();
  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log("\nAll realtime checks passed");
}

main().catch((err) => {
  console.error("Load test crashed:", err);
  process.exit(1);
});
