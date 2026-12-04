import { describe, expect, test } from "bun:test";
import { signatureOf } from "./signature.ts";
import type { ColonySnapshot } from "../shared/types.ts";

/** The smallest state the panel can draw. */
function state(overrides: Partial<ColonySnapshot> = {}): ColonySnapshot {
  return {
    id: "colony-1",
    projectID: "p1",
    status: "active",
    queen: null,
    members: {},
    board: [],
    tasks: [],
    plan: {},
    counts: { active: 0, waiting: 0 },
    ...overrides,
  } as unknown as ColonySnapshot;
}

describe("the poll repaints only on a real change", () => {
  test("answering a question changes the signature", () => {
    // The defect: a question is not in the colony state, so answering it left
    // this string identical and the answered row stayed on screen.
    const before = signatureOf(state(), [{ formId: "frm_1", at: 10 }], "ready", "", false);
    const after = signatureOf(state(), [], "ready", "", false);
    expect(before).not.toBe(after);
  });

  test("a new question changes the signature", () => {
    const before = signatureOf(state(), [], "ready", "", false);
    const after = signatureOf(state(), [{ formId: "frm_2", at: 20 }], "ready", "", false);
    expect(before).not.toBe(after);
  });

  test("nothing moving keeps the same signature", () => {
    const questions = [{ formId: "frm_1", at: 10 }];
    expect(signatureOf(state(), questions, "ready", "", false)).toBe(
      signatureOf(state(), questions, "ready", "", false),
    );
  });

  test("with no colony it still notices the question list", () => {
    expect(signatureOf(null, [{ formId: "a", at: 1 }], "ready", "", false)).not.toBe(
      signatureOf(null, [], "ready", "", false),
    );
  });

  test("a member changing status changes it", () => {
    const working = state({ members: { a: { name: "a", status: "working", taskID: "T1" } } } as never);
    const waiting = state({ members: { a: { name: "a", status: "waiting", taskID: "T1" } } } as never);
    expect(signatureOf(working, [], "ready", "", false)).not.toBe(signatureOf(waiting, [], "ready", "", false));
  });

  test("a new post changes it", () => {
    const one = state({ board: [{ seq: 1, ts: 5 }] } as never);
    const two = state({ board: [{ seq: 1, ts: 5 }, { seq: 2, ts: 9 }] } as never);
    expect(signatureOf(one, [], "ready", "", false)).not.toBe(signatureOf(two, [], "ready", "", false));
  });
});

describe("a project with no colony still moves when the phase does", () => {
  test("loading and ready are different signatures with no state", () => {
    // They used to be the same string, so the poll that follows the first
    // answer found "nothing changed" and never painted. Measured in a clean
    // 2.8.3 host: header said "Aún sin colonia", body stayed empty.
    const loading = signatureOf(null, [], "loading", "", false);
    const ready = signatureOf(null, [], "ready", "", false);
    expect(loading).not.toBe(ready);
  });

  test("the error text and a pending question still count with no state", () => {
    expect(signatureOf(null, [], "ready", "", false))
      .not.toBe(signatureOf(null, [], "ready", "boom", false));
    expect(signatureOf(null, [], "ready", "", false))
      .not.toBe(signatureOf(null, [{ formId: "frm_1", at: 1 }], "ready", "", false));
  });
});
