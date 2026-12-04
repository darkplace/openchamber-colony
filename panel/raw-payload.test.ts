import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { GUEST_CLIPBOARD_TEXT_MAX, GUEST_TOAST_MAX } from "@openchamber/sdk";
import { clipboardBody, parseServiceBody, rawPayload, toastText } from "./raw-payload.ts";
import type { ColonySnapshot } from "../shared/types.ts";

/**
 * The host refuses an over-long clipboard string or toast whole, and copying
 * or toasting nothing while the panel says it succeeded is the defect. These
 * use the SDK's own limits, not copies of them.
 */

function state(board: number): ColonySnapshot {
  return {
    id: "colony-1",
    projectID: "p1",
    status: "active",
    queen: { sessionID: "ses_q", title: "Queen" },
    members: {},
    board: Array.from({ length: board }, (_, i) => ({
      seq: i + 1,
      at: 1_700_000_000_000 + i,
      from: "queen",
      kind: "post",
      text: "x".repeat(400),
    })),
    tasks: [],
    plan: {},
    counts: { active: 0, waiting: 0 },
  } as unknown as ColonySnapshot;
}

describe("what the clipboard gets", () => {
  test("a body that fits is copied whole", () => {
    const copy = clipboardBody("short", GUEST_CLIPBOARD_TEXT_MAX);
    expect(copy).toEqual({ body: "short", clipped: false });
  });

  test("a long body is cut to the host's limit and says so", () => {
    const body = "x".repeat(GUEST_CLIPBOARD_TEXT_MAX + 5_000);
    const copy = clipboardBody(body, GUEST_CLIPBOARD_TEXT_MAX);
    expect(copy.body.length).toBe(GUEST_CLIPBOARD_TEXT_MAX);
    expect(copy.clipped).toBe(true);
  });

  test("a real board overflows the limit, which is why the cut exists", () => {
    // 120 posts of 400 characters is the size a busy colony reaches.
    const { body } = rawPayload(state(120), "board");
    expect(body.length).toBeGreaterThan(GUEST_CLIPBOARD_TEXT_MAX);
    expect(clipboardBody(body, GUEST_CLIPBOARD_TEXT_MAX).clipped).toBe(true);
  });

  test("exactly at the limit is not a clip", () => {
    const body = "x".repeat(GUEST_CLIPBOARD_TEXT_MAX);
    expect(clipboardBody(body, GUEST_CLIPBOARD_TEXT_MAX).clipped).toBe(false);
  });
});

describe("what a toast may say", () => {
  test("a message that fits is unchanged", () => {
    expect(toastText("  saved  ", GUEST_TOAST_MAX)).toBe("saved");
  });

  test("a host error far past the limit still shows a toast", () => {
    // The host refused this length outright, so the command looked successful
    // everywhere except in the toast that was supposed to explain it.
    const long = `HTTP 500: ${"detail ".repeat(200)}`;
    const text = toastText(long, GUEST_TOAST_MAX);
    expect(text.length).toBeLessThanOrEqual(GUEST_TOAST_MAX);
    expect(text.endsWith("…")).toBe(true);
    expect(text.startsWith("HTTP 500:")).toBe(true);
  });

  test("the cut lands on a word boundary, not inside a word", () => {
    const text = toastText(`${"word ".repeat(200)}`, GUEST_TOAST_MAX);
    expect(text.endsWith("…")).toBe(true);
    expect(text.slice(0, -1).endsWith("word")).toBe(true);
  });
});

describe("what a service answer may be", () => {
  test("JSON is parsed", () => {
    expect(parseServiceBody('{"ok":true}')).toEqual({ ok: true });
  });

  test("an empty body is not a colony with no state", () => {
    // The service was restarted under the frame. `JSON.parse("")` threw a
    // SyntaxError whose message was a character position, and the panel lost
    // the reason it could have shown.
    expect(parseServiceBody("")).toBeNull();
    expect(parseServiceBody("   ")).toBeNull();
    expect(parseServiceBody(undefined)).toBeNull();
  });

  test("an HTML error page is null, not a crash", () => {
    expect(parseServiceBody("<html><body>502</body></html>")).toBeNull();
  });

  test("a body that is already an object passes through", () => {
    expect(parseServiceBody({ ok: true })).toEqual({ ok: true });
  });
});

describe("a service failure is not a successful answer", () => {
  test("the panel reads a 5xx as the service failing", () => {
    // The handler used to answer 200 with ok:false, so a broken service and a
    // colony that refused looked the same to the reader.
    const source = fs.readFileSync(path.join(import.meta.dir, "..", "service", "main.ts"), "utf8");
    expect(source).toContain("send(500, { ok: false, error:");
    expect(source).not.toMatch(/catch \(error\) \{\s*send\(200, \{ ok: false/);
  });
});
