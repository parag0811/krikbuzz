import type { ChatMessage } from "@prisma/client";

export const CHAT_WINDOW_MS = 10000;
export const CHAT_MAX_MESSAGES = 5;

const g = globalThis as unknown as { __krikChatLimits?: Map<string, number[]> };
const attempts = g.__krikChatLimits ?? (g.__krikChatLimits = new Map<string, number[]>());

export function checkChatRateLimit(key: string): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((time) => now - time < CHAT_WINDOW_MS);
  if (recent.length >= CHAT_MAX_MESSAGES) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((CHAT_WINDOW_MS - (now - oldest)) / 1000));
    attempts.set(key, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  attempts.set(key, recent);

  if (attempts.size > 5000) {
    for (const [entryKey, times] of attempts) {
      if (times.every((time) => now - time >= CHAT_WINDOW_MS)) {
        attempts.delete(entryKey);
      }
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

export type ChatView = {
  id: string;
  matchId: string;
  user: { id: string; name: string };
  text: string;
  createdAt: string;
};

export function chatView(
  message: ChatMessage & { user: { id: string; name: string } },
): ChatView {
  return {
    id: message.id,
    matchId: message.matchId,
    user: { id: message.user.id, name: message.user.name },
    text: message.text,
    createdAt: message.createdAt.toISOString(),
  };
}
