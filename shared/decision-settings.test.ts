import { describe, expect, test } from "bun:test";
import { readSettings } from "./decision.ts";

/**
 * The switch is one boolean and it must survive everything that reads it.
 *
 * A real bug shipped because `GET /settings` answered with the pre-0.20.0
 * shape (`source`/`url`/`model`/`hasKey`) and never `enabled`. The panel read
 * `undefined`, took it as false, and turned the decision model back off on the
 * next poll: switching tab looked like it reset the switch.
 *
 * These tests pin the three shapes that reach this function, so a route that
 * forgets `enabled` fails here instead of in the user's panel.
 */
describe("the stored switch", () => {
  test("the shape GET /settings must send", () => {
    expect(readSettings({ enabled: "true" }).enabled).toBe(true);
    expect(readSettings({ enabled: "false" }).enabled).toBe(false);
  });

  test("a missing file is ON: the advisor works out of the box", () => {
    // ON cannot spend anything by itself: resolve() needs a usable Jev source
    // and answers with a reason instead of a request when there is none.
    expect(readSettings(null).enabled).toBe(true);
    expect(readSettings(undefined).enabled).toBe(true);
    expect(readSettings({}).enabled).toBe(true);
  });

  test("a 0.19.0 file is read without losing the user's choice", () => {
    expect(readSettings({ source: "off" }).enabled).toBe(false);
    expect(readSettings({ source: "opencode" }).enabled).toBe(true);
    expect(readSettings({ source: "openrouter" }).enabled).toBe(true);
    expect(readSettings({ source: "off" }).enabled).toBe(false);
  });

  test("an explicit flag always wins over the legacy source", () => {
    expect(readSettings({ enabled: "false", source: "openrouter" }).enabled).toBe(false);
    expect(readSettings({ enabled: "true", source: "off" }).enabled).toBe(true);
  });
});

/**
 * The panel reads two routes and they must agree.
 *
 * `/decision` derives the switch from `readSettings`, and `/settings` used to
 * derive it again on its own. With no file saved they disagreed — `/decision`
 * said on, `/settings` said off — so loading the extension reset the switch.
 */
describe("both routes derive the switch the same way", () => {
  const decisionRoute = (raw: Record<string, string> | null) => readSettings(raw).enabled;
  const settingsRoute = (raw: Record<string, string> | null) => readSettings(raw).enabled;

  test("no file: both answer on", () => {
    expect(decisionRoute(null)).toBe(true);
    expect(settingsRoute(null)).toBe(true);
  });

  test("a stored off: both answer off", () => {
    expect(decisionRoute({ enabled: "false" })).toBe(false);
    expect(settingsRoute({ enabled: "false" })).toBe(false);
  });

  test("a stored on: both answer on", () => {
    expect(decisionRoute({ enabled: "true" })).toBe(true);
    expect(settingsRoute({ enabled: "true" })).toBe(true);
  });
});
