import { prisma } from "./db";
import { bus } from "./bus";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type LlmOptions = {
  model?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  json?: boolean;
};

export function numbersIn(text: string): string[] {
  return text.match(/\d+/g) ?? [];
}

export async function llmComplete(opts: LlmOptions): Promise<string | null> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return null;

  const model = opts.model ?? "qwen/qwen3.8-27b";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 4000);
  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages: opts.messages,
        max_tokens: opts.maxTokens ?? 40,
        temperature: opts.temperature ?? 0.4,
        ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
        ...(opts.json ? { response_format: { type: "json_object" } } : {}),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.error("[ai] groq returned", res.status);
      return null;
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    return text && text.length > 0 ? text : null;
  } catch (err) {
    console.error("[ai] request failed:", err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export type CommentaryFacts = {
  match: string;
  innings: number;
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType: string | null;
  wicket: boolean;
  wicketType: string | null;
  legal: boolean;
  text: string;
  score: { runs: number; wickets: number; overs: string };
};

export function templateCommentary(facts: CommentaryFacts): string {
  const who = `${facts.bowler} to ${facts.batter}`;
  if (facts.wicket) {
    return `Wicket! ${facts.batter} is out ${facts.wicketType ?? "off"} ${facts.bowler}.`;
  }
  if (facts.extraType === "wide") return "Wide! One extra run.";
  if (facts.runs === 0) return `Dot ball. ${who}, no run.`;
  if (facts.runs === 1) return `Single for ${facts.batter} off ${facts.bowler}.`;
  if (facts.runs === 2) return `Two runs for ${facts.batter}.`;
  if (facts.runs === 3) return `Three runs for ${facts.batter}.`;
  if (facts.runs === 4) return `FOUR! ${facts.batter} finds the boundary off ${facts.bowler}.`;
  if (facts.runs === 6) return `SIX! ${facts.batter} sends ${facts.bowler} over the rope.`;
  return `${facts.runs} runs for ${facts.batter} off ${facts.bowler}.`;
}

export async function generateCommentary(
  facts: CommentaryFacts,
): Promise<{ text: string; source: "ai" | "template" }> {
  const fallback = templateCommentary(facts);
  const raw = await llmComplete({
    model: "qwen/qwen3.8-27b",
    maxTokens: 80,
    temperature: 0.6,
    timeoutMs: 4000,
    messages: [
      {
        role: "system",
        content:
          "You are a live cricket radio commentator. Write ONE short line about the given delivery, at most 15 words, present tense. Use only the facts given. Never invent players, numbers, pitch details or events. No hashtags and no emojis.",
      },
      { role: "user", content: JSON.stringify(facts) },
    ],
  });
  if (!raw) return { text: fallback, source: "template" };

  const clean = raw
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length < 4) return { text: fallback, source: "template" };

  const allowed = new Set(numbersIn(JSON.stringify(facts)));
  const used = numbersIn(clean);
  if (used.some((num) => !allowed.has(num))) {
    return { text: fallback, source: "template" };
  }
  return { text: clean.slice(0, 180), source: "ai" };
}

export function scheduleBallCommentary(input: {
  ballId: string;
  matchId: string;
  seq: number;
  facts: CommentaryFacts;
}): void {
  void (async () => {
    try {
      const { text } = await generateCommentary(input.facts);
      await prisma.ball.update({
        where: { id: input.ballId },
        data: { commentary: text },
      });
      bus.emit("commentary", {
        type: "commentary",
        matchId: input.matchId,
        seq: input.seq,
        text,
      });
    } catch (err) {
      console.error("[commentary]", err instanceof Error ? err.message : err);
    }
  })();
}
