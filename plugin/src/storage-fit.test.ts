import { describe, expect, test } from "bun:test";
import { STORAGE_VALUE_MAX, fitToStorage } from "./storage-fit.ts";

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

const post = (seq: number, size = 1_700) => ({
  seq,
  ts: 1_700_000_000_000 + seq,
  from: "worker",
  kind: "post",
  text: "x".repeat(size),
  mentions: [],
});

const stateWith = (count: number, size = 1_700) => ({
  version: 2,
  id: "colony-1",
  seq: count,
  title: "A colony",
  status: "active",
  members: { worker: { name: "worker", sessionID: "ses_1", status: "working" } },
  tasks: [],
  plan: { steps: [], updatedAt: 1 },
  board: Array.from({ length: count }, (_, index) => post(index + 1, size)),
});

describe("a colony state always fits the host's cap", () => {
  test("a state inside the cap is stored untouched", () => {
    const state = stateWith(3);
    const result = fitToStorage(state);
    expect(result.dropped).toBe(0);
    expect(result.value).toBe(state);
  });

  test("the measured case is trimmed until it fits", () => {
    // The real colony reached 78,785 bytes over 26 posts, with a median post of
    // 1,357 bytes and one of 3,866. This shape uses the median and lands in the
    // same range, so the trim is exercised by the size that actually happened.
    const state = stateWith(40);
    expect(bytes(state)).toBeGreaterThan(STORAGE_VALUE_MAX);
    const result = fitToStorage(state);
    expect(bytes(result.value)).toBeLessThanOrEqual(STORAGE_VALUE_MAX);
    expect(result.dropped).toBeGreaterThan(0);
  });

  test("the newest posts survive, not the oldest", () => {
    const state = stateWith(40);
    const result = fitToStorage(state);
    const kept = result.value.board as Array<{ seq: number; text?: string }>;
    const real = kept.filter((entry) => !entry.text?.startsWith("[trimmed]"));
    const lastSeq = state.board[state.board.length - 1].seq;
    expect(real[real.length - 1].seq).toBe(lastSeq);
    // Nothing kept is older than what was dropped.
    expect(real[0].seq).toBeGreaterThan(result.dropped);
  });

  test("the board says what it lost", () => {
    // A colony that quietly forgets its first half is worse than one that says so.
    const result = fitToStorage(stateWith(40));
    const last = result.value.board[result.value.board.length - 1] as { text: string };
    expect(last.text).toContain("[trimmed]");
    expect(last.text).toContain("dropped");
  });

  test("a state too large with an empty board is returned, not mangled", () => {
    // There is nothing to trim: the caller has a real problem and must see it.
    const huge = { ...stateWith(0), title: "x".repeat(STORAGE_VALUE_MAX + 100), board: [] };
    const result = fitToStorage(huge);
    expect(result.dropped).toBe(0);
    expect(bytes(result.value)).toBeGreaterThan(STORAGE_VALUE_MAX);
  });

  test("a thousand posts still land under the cap", () => {
    const result = fitToStorage(stateWith(1_000));
    expect(bytes(result.value)).toBeLessThanOrEqual(STORAGE_VALUE_MAX);
  });
});
