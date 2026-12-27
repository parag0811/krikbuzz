import { describe, expect, it } from "vitest";
import { numbersIn, templateCommentary, type CommentaryFacts } from "../src/server/ai";
import { localAbuseCheck } from "../src/server/moderation";
import { checkChatRateLimit } from "../src/server/chat";

function facts(overrides: Partial<CommentaryFacts> = {}): CommentaryFacts {
  return {
    match: "Mumbai Falcons vs Chennai Lions",
    innings: 1,
    over: 2,
    ballInOver: 3,
    batter: "R. Sharma",
    bowler: "K. Pandya",
    runs: 4,
    extras: 0,
    extraType: null,
    wicket: false,
    wicketType: null,
    legal: true,
    text: "K. Pandya to R. Sharma, FOUR!",
    score: { runs: 22, wickets: 1, overs: "2.3" },
    ...overrides,
  };
}

describe("number guard helper", () => {
  it("extracts every number from text", () => {
    expect(numbersIn("R. Sharma scored 22 runs in 2.3 overs")).toEqual(["22", "2", "3"]);
    expect(numbersIn("No digits here")).toEqual([]);
  });
});

describe("template commentary fallback", () => {
  it("uses only facts for each outcome", () => {
    expect(templateCommentary(facts({ runs: 4 }))).toBe(
      "FOUR! R. Sharma finds the boundary off K. Pandya.",
    );
    expect(templateCommentary(facts({ runs: 6 }))).toBe(
      "SIX! R. Sharma sends K. Pandya over the rope.",
    );
    expect(templateCommentary(facts({ runs: 0 }))).toBe(
      "Dot ball. K. Pandya to R. Sharma, no run.",
    );
    expect(templateCommentary(facts({ runs: 1 }))).toBe("Single for R. Sharma off K. Pandya.");
    expect(
      templateCommentary(facts({ wicket: true, wicketType: "bowled", runs: 0 })),
    ).toBe("Wicket! R. Sharma is out bowled K. Pandya.");
    expect(
      templateCommentary(facts({ runs: 1, extras: 1, extraType: "wide", legal: false })),
    ).toBe("Wide! One extra run.");
  });
});

describe("local abuse moderation", () => {
  it("allows normal cricket banter", () => {
    expect(localAbuseCheck("What a shot! R. Sharma is on fire").blocked).toBe(false);
    expect(localAbuseCheck("That was a poor over from K. Pandya").blocked).toBe(false);
    expect(localAbuseCheck("Need 12 from 6 balls, come on!").blocked).toBe(false);
  });

  it("blocks abuse, threats and shouting", () => {
    expect(localAbuseCheck("You are an idiot").blocked).toBe(true);
    expect(localAbuseCheck("This is shit").blocked).toBe(true);
    expect(localAbuseCheck("kys now").blocked).toBe(true);
    expect(localAbuseCheck("WHAT A TERRIBLE DECISION BY THE UMPIRE").blocked).toBe(true);
  });
});

describe("chat rate limit", () => {
  it("allows five messages then blocks the sixth", () => {
    const key = `test-${Date.now()}-${Math.random()}`;
    for (let i = 0; i < 5; i += 1) {
      const result = checkChatRateLimit(key);
      expect(result.allowed).toBe(true);
      expect(result.retryAfterSec).toBe(0);
    }
    const blocked = checkChatRateLimit(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
    expect(blocked.retryAfterSec).toBeLessThanOrEqual(10);
  });

  it("keeps limits separate per key", () => {
    const a = `test-a-${Date.now()}`;
    const b = `test-b-${Date.now()}`;
    for (let i = 0; i < 5; i += 1) checkChatRateLimit(a);
    expect(checkChatRateLimit(a).allowed).toBe(false);
    expect(checkChatRateLimit(b).allowed).toBe(true);
  });
});
