"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "./api";
import type {
  BallMessage,
  ChatMessageView,
  InningsSummary,
  LeaderboardEntry,
  MatchDetail,
  ServerEvent,
} from "./types";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "offline" | "error";

const INITIAL_BALL_WINDOW = 120;
const MAX_BALLS = 600;
const MAX_CHAT = 200;

function mergeBalls(current: BallMessage[], incoming: BallMessage[]): BallMessage[] {
  if (incoming.length === 0) return current;
  const bySeq = new Map<number, BallMessage>();
  for (const ball of current) bySeq.set(ball.seq, ball);
  for (const ball of incoming) {
    const existing = bySeq.get(ball.seq);
    if (existing && existing.commentary && !ball.commentary) {
      bySeq.set(ball.seq, { ...ball, commentary: existing.commentary });
    } else if (existing && ball.commentary === null) {
      bySeq.set(ball.seq, { ...ball, commentary: existing.commentary ?? null });
    } else {
      bySeq.set(ball.seq, ball);
    }
  }
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq).slice(-MAX_BALLS);
}

function mergeChat(current: ChatMessageView[], incoming: ChatMessageView[]): ChatMessageView[] {
  if (incoming.length === 0) return current;
  const seen = new Set(current.map((message) => message.id));
  const next = [...current];
  for (const message of incoming) {
    if (!seen.has(message.id)) {
      seen.add(message.id);
      next.push(message);
    }
  }
  next.sort((a, b) => {
    if (a.createdAt === b.createdAt) return 0;
    return a.createdAt < b.createdAt ? -1 : 1;
  });
  return next.slice(-MAX_CHAT);
}

function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : "Could not load the match.";
}

export function useMatchStream(matchId: string, token: string | null) {
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [balls, setBalls] = useState<BallMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chat, setChat] = useState<ChatMessageView[]>([]);
  const [summaryEvents, setSummaryEvents] = useState<InningsSummary[]>([]);
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const cycleRef = useRef<number | null>(null);
  const lastSeqRef = useRef(0);
  const pendingCommentary = useRef<Map<number, string>>(new Map());

  const base = `/api/matches/${encodeURIComponent(matchId)}`;

  const applyMatch = useCallback((next: MatchDetail) => {
    const prevCycle = cycleRef.current;
    if (prevCycle !== null && next.cycle > prevCycle) {
      setBalls([]);
      pendingCommentary.current.clear();
      setSummaryEvents([]);
    }
    cycleRef.current = next.cycle;
    setMatch(next);
  }, []);

  const refreshMatch = useCallback(async () => {
    try {
      const res = await api<{ match: MatchDetail }>(base, { token });
      applyMatch(res.match);
    } catch {
      // keep last known state; the websocket keeps streaming balls
    }
  }, [applyMatch, base, token]);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const res = await api<{ leaderboard: LeaderboardEntry[] }>(`${base}/leaderboard`);
      setLeaderboard(res.leaderboard);
    } catch {
      // keep last known leaderboard
    }
  }, [base]);

  const addChatMessage = useCallback((message: ChatMessageView) => {
    setChat((prev) => mergeChat(prev, [message]));
  }, []);

  const reload = useCallback(() => {
    setBootError(null);
    setLoading(true);
    setReloadKey((key) => key + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let stopReconnect = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let matchTimer: ReturnType<typeof setTimeout> | null = null;
    let leaderboardTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    async function catchUp(): Promise<void> {
      try {
        const res = await api<{ balls: BallMessage[] }>(`${base}/balls?since=${lastSeqRef.current}`);
        if (cancelled || res.balls.length === 0) return;
        lastSeqRef.current = Math.max(lastSeqRef.current, ...res.balls.map((b) => b.seq));
        setBalls((prev) => mergeBalls(prev, res.balls));
        scheduleMatchRefresh();
      } catch {
        // the next reconnect replays from lastSeqRef
      }
    }

    function scheduleMatchRefresh(): void {
      if (matchTimer) return;
      matchTimer = setTimeout(() => {
        matchTimer = null;
        void refreshMatch();
      }, 200);
    }

    function scheduleLeaderboardRefresh(): void {
      if (leaderboardTimer) return;
      leaderboardTimer = setTimeout(() => {
        leaderboardTimer = null;
        void refreshLeaderboard();
      }, 250);
    }

    function handleEvent(msg: ServerEvent): void {
      switch (msg.type) {
        case "ball": {
          if (msg.seq > lastSeqRef.current) lastSeqRef.current = msg.seq;
          const commentary = msg.commentary ?? pendingCommentary.current.get(msg.seq) ?? null;
          setBalls((prev) => mergeBalls(prev, [{ ...msg, commentary }]));
          setMatch((prev) =>
            prev
              ? {
                  ...prev,
                  status: "live",
                  cycle: msg.cycle,
                  innings: msg.innings,
                  score: msg.score,
                }
              : prev,
          );
          scheduleMatchRefresh();
          break;
        }
        case "ready": {
          attempt = 0;
          setConnection("live");
          if (msg.lastSeq > lastSeqRef.current) void catchUp();
          break;
        }
        case "commentary": {
          pendingCommentary.current.set(msg.seq, msg.text);
          setBalls((prev) =>
            prev.map((ball) =>
              ball.seq === msg.seq ? { ...ball, commentary: ball.commentary ?? msg.text } : ball,
            ),
          );
          break;
        }
        case "chat": {
          setChat((prev) => mergeChat(prev, [msg.message]));
          break;
        }
        case "leaderboard": {
          scheduleLeaderboardRefresh();
          scheduleMatchRefresh();
          break;
        }
        case "innings_end": {
          scheduleMatchRefresh();
          break;
        }
        case "innings_summary": {
          const summary = msg.summary;
          setSummaryEvents((prev) => [
            ...prev.filter((s) => !(s.cycle === summary.cycle && s.innings === summary.innings)),
            summary,
          ]);
          scheduleMatchRefresh();
          break;
        }
        case "match_reset": {
          setBalls([]);
          pendingCommentary.current.clear();
          setSummaryEvents([]);
          scheduleMatchRefresh();
          scheduleLeaderboardRefresh();
          break;
        }
        case "error": {
          if (/not found/i.test(msg.error)) {
            stopReconnect = true;
            setBootError(msg.error);
            setConnection("error");
          }
          break;
        }
      }
    }

    function scheduleReconnect(): void {
      if (cancelled || stopReconnect) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setConnection("offline");
        return;
      }
      attempt += 1;
      const delay = Math.min(8000, 500 * 2 ** Math.min(attempt - 1, 4));
      setConnection("reconnecting");
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
    }

    function connect(): void {
      if (cancelled || stopReconnect || typeof window === "undefined") return;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;

      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }
      ws = socket;

      socket.onmessage = (event) => {
        let msg: ServerEvent;
        try {
          msg = JSON.parse(String(event.data)) as ServerEvent;
        } catch {
          return;
        }
        if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;
        handleEvent(msg);
      };
      socket.onclose = (event) => {
        if (ws === socket) ws = null;
        if (cancelled) return;
        if (stopReconnect || event.code === 1008) {
          stopReconnect = true;
          setConnection("error");
          return;
        }
        scheduleReconnect();
      };
      socket.onerror = () => {
        // onclose always follows
      };
    }

    function onOnline(): void {
      if (cancelled || stopReconnect) return;
      attempt = 0;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        connect();
      }
    }

    function onOffline(): void {
      if (!cancelled) setConnection("offline");
    }

    function onVisible(): void {
      if (document.visibilityState !== "visible") return;
      if (cancelled || stopReconnect) return;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        attempt = 0;
        connect();
      } else if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: "ping" }));
        } catch {
          // socket is dead; onclose will reconnect
        }
      }
    }

    async function boot(): Promise<void> {
      setLoading(true);
      setBootError(null);
      setConnection("connecting");
      pendingCommentary.current.clear();
      try {
        const detail = await api<{ match: MatchDetail }>(base, { token });
        if (cancelled) return;
        applyMatch(detail.match);

        const since = Math.max(0, detail.match.nextSeq - 1 - INITIAL_BALL_WINDOW);
        const [ballsRes, lbRes, chatRes] = await Promise.all([
          api<{ balls: BallMessage[] }>(`${base}/balls?since=${since}`),
          api<{ leaderboard: LeaderboardEntry[] }>(`${base}/leaderboard`),
          api<{ messages: ChatMessageView[] }>(`${base}/chat?limit=50`),
        ]);
        if (cancelled) return;

        const loaded = ballsRes.balls;
        lastSeqRef.current = Math.max(
          0,
          detail.match.nextSeq - 1,
          ...loaded.map((ball) => ball.seq),
        );
        const pending = pendingCommentary.current;
        setBalls(
          mergeBalls(
            [],
            loaded.map((ball) =>
              ball.commentary ? ball : { ...ball, commentary: pending.get(ball.seq) ?? null },
            ),
          ),
        );
        setLeaderboard(lbRes.leaderboard);
        setChat(mergeChat([], chatRes.messages));
        setLoading(false);
        connect();
      } catch (err) {
        if (cancelled) return;
        setLoading(false);
        if (err instanceof ApiError && err.status === 404) {
          stopReconnect = true;
          setBootError("Match not found");
          setConnection("error");
        } else {
          setBootError(errorText(err));
          setConnection("offline");
        }
      }
    }

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    void boot();

    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (matchTimer) clearTimeout(matchTimer);
      if (leaderboardTimer) clearTimeout(leaderboardTimer);
      if (ws) {
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        try {
          ws.close();
        } catch {
          // already closed
        }
      }
    };
  }, [applyMatch, base, matchId, refreshLeaderboard, refreshMatch, reloadKey, token]);

  const summaries = useMemo<InningsSummary[]>(() => {
    const map = new Map<string, InningsSummary>();
    for (const raw of match?.summaries ?? []) {
      const summary = raw as InningsSummary;
      if (summary && typeof summary.innings === "number") {
        map.set(`${summary.cycle}:${summary.innings}`, summary);
      }
    }
    for (const summary of summaryEvents) {
      map.set(`${summary.cycle}:${summary.innings}`, summary);
    }
    return [...map.values()].sort(
      (a, b) => a.cycle - b.cycle || a.innings - b.innings,
    );
  }, [match?.summaries, summaryEvents]);

  return {
    match,
    balls,
    leaderboard,
    chat,
    summaries,
    connection,
    loading,
    bootError,
    reload,
    refreshMatch,
    refreshLeaderboard,
    addChatMessage,
  };
}
