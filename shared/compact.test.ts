import { describe, expect, test } from "bun:test";
import { compactPost, clip, POST_PREVIEW_CHARS } from "./compact.ts";
import { formatCost, formatTokens, usageOf } from "./usage.ts";
import type { ColonySnapshot } from "./types.ts";

const state = {
  queen: { sessionID: "ses_q", title: "Queen" },
  members: { parser: { name: "parser", sessionID: "ses_p" }, verifier: { name: "verifier", sessionID: "ses_v" } },
} as unknown as ColonySnapshot;

describe("compact board reads", () => {
  test("long posts are clipped and marked", () => {
    const post = { seq: 1, ts: 1, from: "queen", kind: "post", text: "x".repeat(900) };
    const compact = compactPost(post);
    expect(compact.text.length).toBe(POST_PREVIEW_CHARS);
    expect(compact.text.endsWith("…")).toBe(true);
    expect(compact.chars).toBe(900);
  });

  test("short posts are untouched", () => {
    const compact = compactPost({ seq: 2, ts: 1, from: "worker", kind: "post", text: "ok" });
    expect(compact.text).toBe("ok");
    expect(compact.chars).toBeUndefined();
  });

  test("clip leaves short text alone", () => {
    expect(clip("hello", 10)).toBe("hello");
    expect(clip("hello world", 6)).toBe("hello…");
  });
});

describe("usage", () => {
  test("sums sessions and computes the cache share", () => {
    const usage = usageOf(state, {
      ses_q: { cost: 0.02, tokens: { input: 1_000, output: 100, cache: { read: 3_000, write: 200 } } },
      ses_p: { cost: 0.01, tokens: { input: 500, output: 50, cache: { read: 500 } } },
    });
    expect(usage.cost).toBeCloseTo(0.03);
    expect(usage.input).toBe(1_500);
    expect(usage.cacheRead).toBe(3_500);
    expect(usage.cacheRate).toBeCloseTo(3_500 / 5_000);
    expect(usage.members.slice(0, 2).map((member) => member.name)).toEqual(["queen", "parser"]);
    expect(usage.members[0].cost).toBeCloseTo(0.02);
  });

  test("no sessions means no spend", () => {
    const usage = usageOf(state, {});
    expect(usage.cost).toBe(0);
    expect(usage.cacheRate).toBe(0);
  });

  test("formats cost and tokens", () => {
    expect(formatCost(0)).toBe("$0");
    expect(formatCost(0.0021)).toBe("$0.0021");
    expect(formatCost(1.234)).toBe("$1.23");
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(12_400)).toBe("12k");
    expect(formatTokens(2_400_000)).toBe("2.4M");
  });
});
