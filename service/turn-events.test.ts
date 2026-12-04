import { describe, expect, test } from "bun:test";
import { REPORT_TEXT_MAX, eventAction } from "./turn-events.ts";
import type { GuestSessionEventRequest } from "@openchamber/sdk";

const base = {
  v: 1 as const,
  requestId: "evt_1",
  event: {
    id: "evt_1",
    at: 1,
    session: { id: "ses_a", parentId: "ses_q" },
    project: { directory: "/projects/app" },
    linked: [],
  },
};

describe("a session event becomes one decision", () => {
  test("a finished turn carries the agent's reply already", () => {
    // Colony's manifest does not ask for `content` (see the "without the
    // content permission" block below), but a host that sends it anyway is used
    // as given: the service must not walk the conversation to find the same
    // text.
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-finished" },
      content: { type: "turn-finished", sessionTitle: "@spec", reply: "Done: 3 files checked.", replyTruncated: false },
    });
    expect(action).toEqual({
      kind: "turn",
      directory: "/projects/app",
      sessionId: "ses_a",
      outcome: "completed",
      summary: "Done: 3 files checked.",
    });
  });

  test("a truncated reply is reported as partial, and says so", () => {
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-finished" },
      content: { type: "turn-finished", sessionTitle: null, reply: "long", replyTruncated: true },
    });
    expect(action.kind).toBe("turn");
    if (action.kind !== "turn") throw new Error("expected a turn");
    expect(action.outcome).toBe("partial");
    expect(action.summary).toContain("truncated");
  });

  test("a turn with no reply still refreshes the board", () => {
    // A worker that exhausted its steps answers nothing. The task must not
    // stay in doing, and the panel must see the change.
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-finished" },
      content: { type: "turn-finished", sessionTitle: null, reply: "  ", replyTruncated: false },
    });
    expect(action).toEqual({ kind: "refresh", directory: "/projects/app" });
  });

  test("a failed turn reports its error", () => {
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-failed" },
      content: { type: "turn-failed", sessionTitle: null, error: { type: "ProviderError", message: "429" } },
    });
    expect(action.kind).toBe("failed");
    if (action.kind !== "failed") throw new Error("expected failed");
    expect(action.summary).toBe("ProviderError: 429");
  });

  test("a session with no directory cannot be routed", () => {
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-finished", project: { directory: null } },
      content: { type: "turn-finished", sessionTitle: null, reply: "x", replyTruncated: false },
    });
    expect(action).toEqual({ kind: "ignore" });
  });

  test("a question is not a turn", () => {
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "question-asked", question: { kind: "form", id: "frm" } },
    });
    expect(action).toEqual({ kind: "ignore" });
  });

  test("a body that is not an event is ignored, never guessed", () => {
    expect(eventAction(null)).toEqual({ kind: "ignore" });
  });

  test("a huge reply is clipped before it reaches the board", () => {
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-finished" },
      content: { type: "turn-finished", sessionTitle: null, reply: "x".repeat(REPORT_TEXT_MAX + 500), replyTruncated: false },
    });
    if (action.kind !== "turn") throw new Error("expected a turn");
    expect(action.summary.length).toBe(REPORT_TEXT_MAX);
  });
});

describe("without the content permission", () => {
  test("a finished turn refreshes instead of carrying a reply", () => {
    // The manifest no longer asks for `content`, which was a separate line the
    // user approves at install: "read what the agent says … in every project".
    // The plugin's own subscription records the reply, so the service only
    // re-reads state.
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-finished" },
    });
    expect(action).toEqual({ kind: "refresh", directory: "/projects/app" });
  });

  test("a failed turn with no error text also refreshes", () => {
    // The plugin's session.execution.failed carries the error; inventing a
    // summary here would post "The turn failed." over the real reason.
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-failed" },
    });
    expect(action).toEqual({ kind: "refresh", directory: "/projects/app" });
  });

  test("content is still used when a host sends it anyway", () => {
    const action = eventAction({
      ...base,
      event: { ...base.event, type: "turn-finished" },
      content: { type: "turn-finished", sessionTitle: null, reply: "Suite green.", replyTruncated: false },
    });
    expect(action.kind).toBe("turn");
    expect(action.kind === "turn" && action.summary).toBe("Suite green.");
  });
});
