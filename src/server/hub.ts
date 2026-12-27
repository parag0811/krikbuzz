import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { bus } from "./bus";
import { getBallsSince, type BallMessage } from "./matchService";

type UpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void | Promise<void>;
type BusMessage = { type: string; matchId: string };

type ClientState = {
  buffering: boolean;
  buffer: BallMessage[];
  alive: boolean;
};

const g = globalThis as unknown as { __krikhub?: Hub };

const LIVE_EVENTS = [
  "commentary",
  "chat",
  "leaderboard",
  "innings_end",
  "innings_summary",
  "match_reset",
] as const;

class Hub {
  private wss = new WebSocketServer({ noServer: true });
  private rooms = new Map<string, Set<WebSocket>>();
  private states = new WeakMap<WebSocket, ClientState>();

  constructor() {
    bus.on("ball", (msg: BallMessage) => this.deliverBall(msg));
    for (const event of LIVE_EVENTS) {
      bus.on(event, (msg: BusMessage) => this.broadcast(msg.matchId, msg));
    }
    const timer = setInterval(() => this.heartbeat(), 30000);
    timer.unref?.();
  }

  attach(httpServer: HttpServer, nextUpgrade?: UpgradeHandler): void {
    httpServer.on("upgrade", (req, socket, head) => {
      let url: URL;
      try {
        url = new URL(req.url ?? "/", "http://localhost");
      } catch {
        socket.destroy();
        return;
      }
      if (url.pathname !== "/ws") {
        if (nextUpgrade) nextUpgrade(req, socket, head);
        else socket.destroy();
        return;
      }
      socket.on("error", () => {});
      const matchId = url.searchParams.get("matchId") || "demo";
      const sinceRaw = Number(url.searchParams.get("since") ?? 0);
      const since =
        Number.isFinite(sinceRaw) && sinceRaw > 0 ? Math.floor(sinceRaw) : 0;
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        void this.onConnection(ws, matchId, since);
      });
    });
  }

  private async onConnection(ws: WebSocket, matchId: string, since: number): Promise<void> {
    const state: ClientState = { buffering: true, buffer: [], alive: true };
    this.states.set(ws, state);

    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(matchId, room);
    }
    room.add(ws);

    const cleanup = () => {
      const current = this.rooms.get(matchId);
      if (!current) return;
      current.delete(ws);
      if (current.size === 0) this.rooms.delete(matchId);
    };

    ws.on("pong", () => {
      state.alive = true;
    });
    ws.on("close", cleanup);
    ws.on("error", cleanup);
    ws.on("message", (data) => {
      try {
        const parsed = JSON.parse(String(data)) as { type?: string };
        if (parsed?.type === "ping") this.send(ws, { type: "pong" });
      } catch {
        // ignore non-JSON client frames
      }
    });

    try {
      const missed = await getBallsSince(matchId, since);
      let last = since;
      for (const msg of missed) {
        if (ws.readyState !== WebSocket.OPEN) return;
        this.send(ws, msg);
        last = Math.max(last, msg.seq);
      }
      for (const msg of state.buffer) {
        if (msg.seq > last) {
          this.send(ws, msg);
          last = msg.seq;
        }
      }
      state.buffer = [];
      state.buffering = false;
      this.send(ws, { type: "ready", matchId, lastSeq: last });
    } catch (err) {
      state.buffering = false;
      state.buffer = [];
      const notFound = err instanceof Error && err.message === "Match not found";
      this.send(ws, {
        type: "error",
        error: notFound ? "Match not found" : "Replay failed",
      });
      try {
        ws.close(notFound ? 1008 : 1011, notFound ? "Match not found" : "Replay failed");
      } catch {
        cleanup();
      }
    }
  }

  private deliverBall(msg: BallMessage): void {
    const room = this.rooms.get(msg.matchId);
    if (!room) return;
    for (const ws of room) {
      const state = this.states.get(ws);
      if (state?.buffering) {
        state.buffer.push(msg);
      } else {
        this.send(ws, msg);
      }
    }
  }

  broadcast(matchId: string, msg: unknown): void {
    const room = this.rooms.get(matchId);
    if (!room) return;
    for (const ws of room) this.send(ws, msg);
  }

  private send(ws: WebSocket, msg: unknown): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // dropped frames are recovered by reconnect replay
    }
  }

  private heartbeat(): void {
    for (const ws of this.wss.clients) {
      const state = this.states.get(ws);
      if (!state) continue;
      if (!state.alive) {
        ws.terminate();
        continue;
      }
      state.alive = false;
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }
}

export function attachHub(httpServer: HttpServer, nextUpgrade?: UpgradeHandler): void {
  if (!g.__krikhub) g.__krikhub = new Hub();
  g.__krikhub.attach(httpServer, nextUpgrade);
}

export function broadcastToMatch(matchId: string, msg: unknown): void {
  g.__krikhub?.broadcast(matchId, msg);
}
