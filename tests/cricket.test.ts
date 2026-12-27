import { describe, expect, it } from "vitest";
import {
  INNINGS_COUNT,
  OVERS_PER_INNINGS,
  WICKETS_PER_INNINGS,
  applyDelivery,
  ballText,
  bucketIndexForRuns,
  nextPrediction,
  oversText,
  parseBucket,
  pickDelivery,
  pointsFor,
  runRate,
  type Delivery,
  type ScoreState,
} from "../src/server/cricket";

function freshState(overrides: Partial<ScoreState> = {}): ScoreState {
  return {
    status: "live",
    innings: 1,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    deliveriesInOver: 0,
    overRuns: 0,
    target: null,
    ...overrides,
  };
}

function delivery(overrides: Partial<Delivery> = {}): Delivery {
  return {
    runs: 0,
    batterRuns: 0,
    extras: 0,
    extraType: null,
    legal: true,
    wicket: false,
    wicketType: null,
    ...overrides,
  };
}

describe("overs formatting", () => {
  it("formats legal balls as overs.balls", () => {
    expect(oversText(0)).toBe("0.0");
    expect(oversText(5)).toBe("0.5");
    expect(oversText(6)).toBe("1.0");
    expect(oversText(10)).toBe("1.4");
    expect(oversText(36)).toBe("6.0");
  });

  it("formats 10 legal balls as 1.4", () => {
    expect(oversText(10)).toBe("1.4");
  });
});

describe("run rate", () => {
  it("returns 0 before any legal ball", () => {
    expect(runRate(0, 0)).toBe(0);
    expect(runRate(12, 0)).toBe(0);
  });

  it("rounds to two decimals", () => {
    expect(runRate(60, 36)).toBe(10);
    expect(runRate(18, 12)).toBe(9);
    expect(runRate(1, 1)).toBe(6);
    expect(runRate(10, 12)).toBe(5);
    expect(runRate(50, 30)).toBe(10);
    expect(runRate(51, 30)).toBe(10.2);
    expect(runRate(1, 3)).toBe(2);
    expect(runRate(10, 18)).toBe(3.33);
  });
});

describe("bucket mapping", () => {
  it("maps over runs to buckets", () => {
    expect(bucketIndexForRuns(0)).toBe(0);
    expect(bucketIndexForRuns(5)).toBe(0);
    expect(bucketIndexForRuns(6)).toBe(1);
    expect(bucketIndexForRuns(10)).toBe(1);
    expect(bucketIndexForRuns(11)).toBe(2);
    expect(bucketIndexForRuns(24)).toBe(2);
  });

  it("parses labels and numeric buckets", () => {
    expect(parseBucket("0-5")).toBe(0);
    expect(parseBucket("6-10")).toBe(1);
    expect(parseBucket("11+")).toBe(2);
    expect(parseBucket(" 6-10 ")).toBe(1);
    expect(parseBucket(0)).toBe(0);
    expect(parseBucket(1)).toBe(1);
    expect(parseBucket(2)).toBe(2);
    expect(parseBucket("0")).toBe(0);
    expect(parseBucket("2")).toBe(2);
  });

  it("rejects invalid buckets", () => {
    expect(parseBucket(3)).toBeNull();
    expect(parseBucket(-1)).toBeNull();
    expect(parseBucket(1.5)).toBeNull();
    expect(parseBucket("3")).toBeNull();
    expect(parseBucket("0-6")).toBeNull();
    expect(parseBucket("")).toBeNull();
    expect(parseBucket(null)).toBeNull();
    expect(parseBucket(undefined)).toBeNull();
    expect(parseBucket({})).toBeNull();
  });
});

describe("prediction points", () => {
  it("awards 10 for the exact bucket", () => {
    expect(pointsFor(0, 0)).toBe(10);
    expect(pointsFor(1, 1)).toBe(10);
    expect(pointsFor(2, 2)).toBe(10);
  });

  it("awards 3 for an adjacent bucket", () => {
    expect(pointsFor(0, 1)).toBe(3);
    expect(pointsFor(1, 0)).toBe(3);
    expect(pointsFor(1, 2)).toBe(3);
    expect(pointsFor(2, 1)).toBe(3);
  });

  it("awards 0 when two buckets away", () => {
    expect(pointsFor(0, 2)).toBe(0);
    expect(pointsFor(2, 0)).toBe(0);
  });
});

describe("prediction window", () => {
  it("opens for the next over when no ball of it is bowled yet", () => {
    expect(nextPrediction(freshState())).toEqual({ innings: 1, over: 1 });
    expect(nextPrediction(freshState({ legalBalls: 6, deliveriesInOver: 0 }))).toEqual({
      innings: 1,
      over: 2,
    });
    expect(nextPrediction(freshState({ innings: 2 }))).toEqual({ innings: 2, over: 1 });
  });

  it("points at next over during an over", () => {
    expect(nextPrediction(freshState({ legalBalls: 7, deliveriesInOver: 1 }))).toEqual({
      innings: 1,
      over: 3,
    });
    expect(nextPrediction(freshState({ legalBalls: 30, deliveriesInOver: 0 }))).toEqual({
      innings: 1,
      over: 6,
    });
  });

  it("closes during the last over and outside live play", () => {
    expect(nextPrediction(freshState({ legalBalls: 30, deliveriesInOver: 1 }))).toBeNull();
    expect(nextPrediction(freshState({ legalBalls: 36, deliveriesInOver: 0 }))).toBeNull();
    expect(nextPrediction(freshState({ status: "break", deliveriesInOver: 0 }))).toBeNull();
  });
});

describe("applyDelivery", () => {
  it("adds runs and advances the legal ball count", () => {
    const result = applyDelivery(freshState(), delivery({ runs: 4, batterRuns: 4 }));
    expect(result.ballOver).toBe(1);
    expect(result.ballInOver).toBe(1);
    expect(result.inningsRuns).toBe(4);
    expect(result.overTotalRuns).toBe(4);
    expect(result.overEnded).toBe(false);
    expect(result.inningsEnded).toBe(false);
    expect(result.matchEnded).toBe(false);
    expect(result.next).toMatchObject({
      status: "live",
      innings: 1,
      runs: 4,
      wickets: 0,
      legalBalls: 1,
      deliveriesInOver: 1,
      overRuns: 4,
    });
  });

  it("ends the over on the sixth legal ball and resets over runs", () => {
    const state = freshState({
      runs: 20,
      legalBalls: 5,
      deliveriesInOver: 5,
      overRuns: 5,
    });
    const result = applyDelivery(state, delivery({ runs: 2, batterRuns: 2 }));
    expect(result.ballOver).toBe(1);
    expect(result.ballInOver).toBe(6);
    expect(result.overEnded).toBe(true);
    expect(result.overTotalRuns).toBe(7);
    expect(result.next).toMatchObject({
      status: "live",
      legalBalls: 6,
      deliveriesInOver: 0,
      overRuns: 0,
      runs: 22,
    });
  });

  it("counts wides as runs and deliveries but not as legal balls", () => {
    const wide = delivery({ runs: 1, batterRuns: 0, extras: 1, extraType: "wide", legal: false });
    const result = applyDelivery(freshState(), wide);
    expect(result.ballInOver).toBe(0);
    expect(result.overEnded).toBe(false);
    expect(result.inningsRuns).toBe(1);
    expect(result.overTotalRuns).toBe(1);
    expect(result.next).toMatchObject({
      runs: 1,
      legalBalls: 0,
      deliveriesInOver: 1,
      overRuns: 1,
      wickets: 0,
    });
  });

  it("includes extras in the over total used for prediction buckets", () => {
    const wide = delivery({ runs: 1, batterRuns: 0, extras: 1, extraType: "wide", legal: false });
    const afterWide = applyDelivery(freshState(), wide);
    const afterSix = applyDelivery(afterWide.next, delivery({ runs: 6, batterRuns: 6 }));
    expect(afterSix.overTotalRuns).toBe(7);
    expect(bucketIndexForRuns(afterSix.overTotalRuns)).toBe(1);
    expect(afterSix.next.overRuns).toBe(7);
    expect(afterSix.next.legalBalls).toBe(1);
    expect(afterSix.next.deliveriesInOver).toBe(2);
  });

  it("does not end the over when a wide is bowled on the last legal ball", () => {
    const state = freshState({ legalBalls: 5, deliveriesInOver: 5, overRuns: 5 });
    const wide = delivery({ runs: 1, extras: 1, extraType: "wide", legal: false });
    const result = applyDelivery(state, wide);
    expect(result.overEnded).toBe(false);
    expect(result.next.legalBalls).toBe(5);
    expect(result.next.deliveriesInOver).toBe(6);
    expect(result.next.overRuns).toBe(6);
    expect(nextPrediction(result.next)).toEqual({ innings: 1, over: 2 });
    const nextLegal = applyDelivery(result.next, delivery({ runs: 0 }));
    expect(nextLegal.overEnded).toBe(true);
    expect(nextLegal.next.legalBalls).toBe(6);
    expect(nextLegal.next.deliveriesInOver).toBe(0);
  });

  it("records a wicket and ends the innings on the third wicket", () => {
    const state = freshState({
      innings: 1,
      runs: 30,
      wickets: WICKETS_PER_INNINGS - 1,
      legalBalls: 9,
      deliveriesInOver: 3,
      overRuns: 2,
    });
    const result = applyDelivery(state, delivery({ wicket: true, wicketType: "bowled" }));
    expect(result.inningsWickets).toBe(WICKETS_PER_INNINGS);
    expect(result.inningsEnded).toBe(true);
    expect(result.matchEnded).toBe(false);
    expect(result.next).toMatchObject({
      status: "live",
      innings: 2,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      deliveriesInOver: 0,
      overRuns: 0,
      target: 31,
    });
  });

  it("ends the first innings after the final over and sets a target", () => {
    const state = freshState({
      innings: 1,
      runs: 47,
      wickets: 1,
      legalBalls: OVERS_PER_INNINGS * 6 - 1,
      deliveriesInOver: 5,
      overRuns: 3,
    });
    const result = applyDelivery(state, delivery({ runs: 1, batterRuns: 1 }));
    expect(result.ballOver).toBe(OVERS_PER_INNINGS);
    expect(result.ballInOver).toBe(6);
    expect(result.overEnded).toBe(true);
    expect(result.inningsEnded).toBe(true);
    expect(result.matchEnded).toBe(false);
    expect(result.inningsRuns).toBe(48);
    expect(result.next).toMatchObject({
      status: "live",
      innings: 2,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      target: 49,
    });
  });

  it("ends the match when the target is reached", () => {
    const state = freshState({
      innings: INNINGS_COUNT,
      runs: 38,
      wickets: 1,
      legalBalls: 20,
      deliveriesInOver: 2,
      overRuns: 4,
      target: 40,
    });
    const result = applyDelivery(state, delivery({ runs: 2, batterRuns: 2 }));
    expect(result.inningsRuns).toBe(40);
    expect(result.inningsEnded).toBe(true);
    expect(result.matchEnded).toBe(true);
    expect(result.next.status).toBe("break");
    expect(result.next.runs).toBe(40);
    expect(result.next.innings).toBe(2);
    expect(result.next.deliveriesInOver).toBe(0);
  });

  it("ends the match when the chasing side runs out of overs", () => {
    const state = freshState({
      innings: INNINGS_COUNT,
      runs: 50,
      wickets: 1,
      legalBalls: OVERS_PER_INNINGS * 6 - 1,
      deliveriesInOver: 5,
      overRuns: 2,
      target: 60,
    });
    const result = applyDelivery(state, delivery({ runs: 1, batterRuns: 1 }));
    expect(result.inningsRuns).toBe(51);
    expect(result.inningsEnded).toBe(true);
    expect(result.matchEnded).toBe(true);
    expect(result.next.status).toBe("break");
  });

  it("does not end the match early in a chase", () => {
    const state = freshState({
      innings: INNINGS_COUNT,
      runs: 10,
      legalBalls: 5,
      deliveriesInOver: 5,
      overRuns: 1,
      target: 60,
    });
    const result = applyDelivery(state, delivery({ runs: 6, batterRuns: 6 }));
    expect(result.overEnded).toBe(true);
    expect(result.inningsEnded).toBe(false);
    expect(result.matchEnded).toBe(false);
    expect(result.next).toMatchObject({
      status: "live",
      innings: 2,
      runs: 16,
      legalBalls: 6,
      deliveriesInOver: 0,
      overRuns: 0,
      target: 60,
    });
  });
});

describe("pickDelivery", () => {
  it("maps random rolls to the weighted outcomes", () => {
    const at = (value: number) => pickDelivery(() => value);

    expect(at(0)).toMatchObject({ runs: 0, legal: true, wicket: false });
    expect(at(0.299)).toMatchObject({ runs: 0, legal: true, wicket: false });
    expect(at(0.3)).toMatchObject({ runs: 1, legal: true });
    expect(at(0.579)).toMatchObject({ runs: 1, legal: true });
    expect(at(0.581)).toMatchObject({ runs: 2, legal: true });
    expect(at(0.689)).toMatchObject({ runs: 2, legal: true });
    expect(at(0.691)).toMatchObject({ runs: 3, legal: true });
    expect(at(0.709)).toMatchObject({ runs: 3, legal: true });
    expect(at(0.711)).toMatchObject({ runs: 4, legal: true });
    expect(at(0.839)).toMatchObject({ runs: 4, legal: true });
    expect(at(0.841)).toMatchObject({ runs: 6, legal: true });
    expect(at(0.899)).toMatchObject({ runs: 6, legal: true });
    expect(at(0.901)).toMatchObject({ runs: 0, legal: true, wicket: true });
    expect(at(0.949)).toMatchObject({ runs: 0, legal: true, wicket: true });
    expect(at(0.951)).toMatchObject({ runs: 1, extras: 1, extraType: "wide", legal: false });
    expect(at(0.999)).toMatchObject({ runs: 1, extras: 1, extraType: "wide", legal: false });
  });
});

describe("ballText", () => {
  it("describes each delivery type", () => {
    expect(ballText(delivery({ runs: 0 }), "R. Sharma", "K. Pandya")).toBe(
      "K. Pandya to R. Sharma, no run",
    );
    expect(ballText(delivery({ runs: 1, batterRuns: 1 }), "R. Sharma", "K. Pandya")).toBe(
      "K. Pandya to R. Sharma, 1 run",
    );
    expect(ballText(delivery({ runs: 2, batterRuns: 2 }), "R. Sharma", "K. Pandya")).toBe(
      "K. Pandya to R. Sharma, 2 runs",
    );
    expect(ballText(delivery({ runs: 4, batterRuns: 4 }), "R. Sharma", "K. Pandya")).toBe(
      "K. Pandya to R. Sharma, FOUR!",
    );
    expect(ballText(delivery({ runs: 6, batterRuns: 6 }), "R. Sharma", "K. Pandya")).toBe(
      "K. Pandya to R. Sharma, SIX!",
    );
    expect(
      ballText(
        delivery({ wicket: true, wicketType: "caught" }),
        "R. Sharma",
        "K. Pandya",
      ),
    ).toBe("K. Pandya to R. Sharma, OUT! caught");
    expect(
      ballText(
        delivery({ runs: 1, extras: 1, extraType: "wide", legal: false }),
        "R. Sharma",
        "K. Pandya",
      ),
    ).toBe("K. Pandya bowls a wide");
  });
});
