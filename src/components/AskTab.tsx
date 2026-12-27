"use client";

import { useState } from "react";
import { ApiError, api } from "@/lib/api";
import { AskIcon, RefreshIcon, ShieldIcon } from "./icons";

const SUGGESTIONS = [
  "Who is the top scorer?",
  "What is the run rate?",
  "Who is winning?",
];

type Entry = {
  id: string;
  question: string;
  answer?: string;
  error?: string;
};

export function AskTab({ matchId }: { matchId: string }) {
  const [question, setQuestion] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function ask(raw: string): Promise<void> {
    const trimmed = raw.trim();
    if (!trimmed) {
      setFormError("Type a question about this match first.");
      return;
    }
    if (loading) return;
    setFormError(null);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setEntries((prev) => [{ id, question: trimmed }, ...prev]);
    setLoading(true);
    try {
      const res = await api<{ answer: string }>(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        { method: "POST", body: { question: trimmed } },
      );
      setEntries((prev) =>
        prev.map((entry) => (entry.id === id ? { ...entry, answer: res.answer } : entry)),
      );
      setQuestion("");
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Could not get an answer. Check your connection.";
      setEntries((prev) =>
        prev.map((entry) => (entry.id === id ? { ...entry, error: message } : entry)),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-labelledby="ask-heading" className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brandsoft text-brand">
          <AskIcon width={18} height={18} />
        </span>
        <div>
          <h2 id="ask-heading" className="text-base font-bold tracking-tight text-ink">
            Ask the match
          </h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
            Answers are grounded in the live match data — scores, overs and players, never made
            up.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" aria-label="Suggested questions">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            disabled={loading}
            onClick={() => {
              setQuestion(suggestion);
              void ask(suggestion);
            }}
            className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:border-brand hover:bg-brandsoft hover:text-brand disabled:opacity-50"
          >
            {suggestion}
          </button>
        ))}
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
        className="space-y-2"
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about this match
        </label>
        <div className="flex items-center gap-2">
          <input
            id="ask-input"
            type="text"
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              if (formError) setFormError(null);
            }}
            maxLength={500}
            autoComplete="off"
            enterKeyHint="send"
            placeholder="Ask about the score, players, target…"
            disabled={loading}
            className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-3 text-base text-ink placeholder:text-faint focus:border-brand disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={loading || question.trim().length === 0}
            className="inline-flex h-[46px] shrink-0 items-center justify-center rounded-xl bg-brand px-4 text-sm font-semibold text-brandink transition hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? "Asking…" : "Ask"}
          </button>
        </div>
        {formError ? (
          <p role="alert" className="rounded-lg bg-ballsoft px-3 py-1.5 text-xs font-medium text-ball">
            {formError}
          </p>
        ) : null}
      </form>

      <div aria-live="polite" role="log" aria-label="Answers" className="space-y-3">
        {entries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line2 bg-surface p-5 text-center">
            <p className="text-sm font-semibold text-ink">No questions yet</p>
            <p className="mt-1 text-[13px] text-muted">
              Tap a suggestion above or ask your own — every score, over and player comes straight
              from the match record.
            </p>
          </div>
        ) : null}
        {entries.map((entry) => (
          <article
            key={entry.id}
            className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card"
          >
            <div className="flex items-start gap-2.5 border-b border-line bg-surface2/60 px-4 py-2.5">
              <span className="mt-0.5 shrink-0 rounded-md bg-ink px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-surface">
                You
              </span>
              <p className="text-[13px] font-semibold leading-snug text-ink">{entry.question}</p>
            </div>
            <div className="px-4 py-3">
              {entry.answer ? (
                <>
                  <p className="text-sm leading-relaxed text-ink">{entry.answer}</p>
                  <p className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-brand">
                    <ShieldIcon width={13} height={13} />
                    From match data
                  </p>
                </>
              ) : entry.error ? (
                <div>
                  <p role="alert" className="text-sm font-medium text-ball">
                    {entry.error}
                  </p>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setEntries((prev) => prev.filter((item) => item.id !== entry.id));
                      setQuestion(entry.question);
                      void ask(entry.question);
                    }}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand hover:text-brand disabled:opacity-50"
                  >
                    <RefreshIcon width={13} height={13} />
                    Try again
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5" role="status">
                  <div className="h-3 w-11/12 rounded bg-surface2 motion-safe:animate-pulse" />
                  <div className="h-3 w-3/5 rounded bg-surface2 motion-safe:animate-pulse" />
                  <p className="pt-1 text-xs text-muted">Reading the match data…</p>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
