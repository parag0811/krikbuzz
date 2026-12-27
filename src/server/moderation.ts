import { llmComplete } from "./ai";

const BLOCKED_PATTERNS: RegExp[] = [
  /\b(fuck\w*|shit\w*|bitch\w*|bastard\w*|asshole\w*|dick\w*|cunt\w*|slut\w*|whore\w*|rape\w*|retard\w*)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|hope\s+you\s+die)\b/i,
  /\b(you\s+are\s+((so|such|really|very)\s+)?(an?\s+)?(stupid|idiot|dumb|ugly)|shut\s+up|stfu|nobody\s+likes\s+you|hate\s+you)\b/i,
];

export type ModerationVerdict = {
  allowed: boolean;
  reason: string;
  source: "local" | "ai" | "fallback";
};

export function localAbuseCheck(text: string): { blocked: boolean; reason: string } {
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(text)) {
      return { blocked: true, reason: "Abusive language is not allowed in chat" };
    }
  }
  const letters = text.replace(/[^a-z]/gi, "");
  if (letters.length > 20 && letters === letters.toUpperCase() && text === text.toUpperCase()) {
    return { blocked: true, reason: "Please do not shout or spam in chat" };
  }
  return { blocked: false, reason: "" };
}

export async function moderateMessage(text: string): Promise<ModerationVerdict> {
  const local = localAbuseCheck(text);
  if (local.blocked) {
    return { allowed: false, reason: local.reason, source: "local" };
  }

  const raw = await llmComplete({
    model: "qwen/qwen3.8-27b",
    maxTokens: 100,
    temperature: 0,
    timeoutMs: 3000,
    json: true,
    messages: [
      {
        role: "system",
        content:
          'You moderate a cricket fan chat. Decide if the message is abusive, hateful, threatening, sexual, or spam. Cricket banter, excitement and criticism of players or teams are allowed. Reply with JSON only: {"allowed": true} or {"allowed": false, "reason": "short reason"}.',
      },
      { role: "user", content: text },
    ],
  });

  if (!raw) {
    return { allowed: true, reason: "", source: "fallback" };
  }

  try {
    const parsed = JSON.parse(raw) as { allowed?: unknown; reason?: unknown };
    if (parsed.allowed === false) {
      const reason =
        typeof parsed.reason === "string" && parsed.reason.trim().length > 0
          ? parsed.reason.trim().slice(0, 160)
          : "Message blocked by moderation";
      return { allowed: false, reason, source: "ai" };
    }
    if (parsed.allowed === true) {
      return { allowed: true, reason: "", source: "ai" };
    }
    return { allowed: true, reason: "", source: "fallback" };
  } catch {
    return { allowed: true, reason: "", source: "fallback" };
  }
}
