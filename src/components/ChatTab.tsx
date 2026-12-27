"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ApiError, api, type StoredAuth } from "@/lib/api";
import type { ChatMessageView } from "@/lib/types";
import { cx, formatTime } from "@/lib/format";
import { SendIcon } from "./icons";

type Props = {
  matchId: string;
  messages: ChatMessageView[];
  auth: StoredAuth | null;
  onMessage: (message: ChatMessageView) => void;
  onAuthExpired: () => void;
};

const MAX_LENGTH = 300;

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

export function ChatTab({ matchId, messages, auth, onMessage, onAuthExpired }: Props) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const lastCountRef = useRef(0);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (messages.length !== lastCountRef.current) {
      lastCountRef.current = messages.length;
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  async function send(): Promise<void> {
    if (!auth || sending) return;
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Type a message first.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await api<{ message: ChatMessageView }>(
        `/api/matches/${encodeURIComponent(matchId)}/chat`,
        { method: "POST", token: auth.token, body: { text: trimmed } },
      );
      onMessage(res.message);
      setText("");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          onAuthExpired();
          setError("Your session expired. Please sign in again.");
        } else if (err.status === 429) {
          setError(`Slow down — try again in ${err.retryAfter ?? 10}s.`);
        } else if (err.status === 422) {
          setError(err.message);
        } else {
          setError(err.message);
        }
      } else {
        setError("Could not send your message. Check your connection and try again.");
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-labelledby="chat-heading" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="chat-heading" className="text-sm font-semibold text-ink">
          Fan chat
        </h2>
        <span className="text-[11px] text-faint">Be kind. No spam.</span>
      </div>

      <div
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Chat messages"
        className="max-h-[50dvh] min-h-56 space-y-2.5 overflow-y-auto rounded-2xl border border-line bg-surface p-3 shadow-card"
      >
        {messages.length === 0 ? (
          <div className="flex min-h-48 flex-col items-center justify-center px-4 text-center">
            <p className="text-sm font-semibold text-ink">It&apos;s quiet in here</p>
            <p className="mt-1 text-[13px] text-muted">
              Be the first to say something. Messages appear for everyone watching live.
            </p>
          </div>
        ) : (
          messages.map((message) => {
            const isMe = auth?.user.id === message.user.id;
            return (
              <div
                key={message.id}
                className={cx("flex items-end gap-2", isMe && "flex-row-reverse")}
              >
                <span
                  className={cx(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                    isMe ? "bg-brand text-brandink" : "bg-surface2 text-muted",
                  )}
                  aria-hidden="true"
                >
                  {initialOf(message.user.name)}
                </span>
                <div
                  className={cx(
                    "max-w-[82%] rounded-2xl border px-3 py-2",
                    isMe
                      ? "rounded-br-md border-brand bg-brandsoft"
                      : "rounded-bl-md border-line bg-surface2",
                  )}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[11px] font-semibold text-muted">
                      {message.user.name}
                      {isMe ? <span className="font-normal text-brand"> (you)</span> : null}
                    </span>
                    <time
                      dateTime={message.createdAt}
                      className="shrink-0 font-mono text-[10px] tabular-nums text-faint"
                    >
                      {formatTime(message.createdAt)}
                    </time>
                  </div>
                  <p className="mt-0.5 break-words text-sm leading-relaxed text-ink">
                    {message.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {auth ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
          className="space-y-1.5"
        >
          <label htmlFor="chat-input" className="sr-only">
            Chat message
          </label>
          <div className="flex items-center gap-2">
            <input
              id="chat-input"
              type="text"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                if (error) setError(null);
              }}
              maxLength={MAX_LENGTH}
              autoComplete="off"
              enterKeyHint="send"
              placeholder="Cheer for your team…"
              disabled={sending}
              className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-3 text-base text-ink placeholder:text-faint focus:border-brand disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || text.trim().length === 0}
              aria-label={sending ? "Sending message" : "Send message"}
              className="inline-flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-xl bg-brand text-brandink transition hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <SendIcon width={18} height={18} />
            </button>
          </div>
          <div className="flex items-start justify-between gap-2">
            <div aria-live="assertive" className="min-h-0 flex-1">
              {error ? (
                <p role="alert" className="rounded-lg bg-ballsoft px-3 py-1.5 text-xs font-medium text-ball">
                  {error}
                </p>
              ) : null}
            </div>
            <span
              className={cx(
                "shrink-0 pt-1 font-mono text-[11px] tabular-nums",
                text.length >= MAX_LENGTH - 30 ? "text-amber" : "text-faint",
              )}
            >
              {text.length}/{MAX_LENGTH}
            </span>
          </div>
        </form>
      ) : (
        <div className="rounded-2xl border border-dashed border-line2 bg-surface p-4 text-center">
          <p className="text-sm font-medium text-ink">Sign in to join the fan chat.</p>
          <Link
            href="/login"
            className="mt-3 inline-flex items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-brandink transition hover:opacity-90"
          >
            Sign in to chat
          </Link>
        </div>
      )}
    </section>
  );
}
