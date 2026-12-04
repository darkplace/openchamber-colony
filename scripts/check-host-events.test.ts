import { describe, expect, test } from "bun:test";
import { pluginEventTypes, refusedTypes } from "./check-host-events.ts";
import fs from "node:fs";
import path from "node:path";

/**
 * The host drops an event type it does not know, and the only trace is one
 * warning line. This check reads that line, so a type in the subscription that
 * never reaches the plugin fails here instead of becoming a branch nobody can
 * reach.
 */

const bridgeSource = fs.readFileSync(path.join(import.meta.dir, "..", "plugin", "src", "bridge.ts"), "utf8");

describe("the plugin's event list", () => {
  test("is read from the real source, not a copy", () => {
    const types = pluginEventTypes(bridgeSource);
    // The list the code subscribes to, whatever it holds today.
    expect(types.length).toBeGreaterThan(5);
    expect(types).toContain("session.idle");
  });

  test("the type the host refused is not in it", () => {
    // Measured: the host's plugin event map has no `session.updated`, and it
    // was dropped with `ignoring unknown event types` 199 times.
    expect(pluginEventTypes(bridgeSource)).not.toContain("session.updated");
  });
});

describe("reading the host's refusal", () => {
  const line = (types: string[], plugin = "openchamber-colony") =>
    `timestamp=2026-12-03T22:22:39.796Z level=WARN run=ea46acbb message="ignoring unknown event types" pluginID=${plugin} types="${JSON.stringify(types).replace(/"/g, '\\"')}"`;

  test("a refused type is read from the warning", () => {
    expect([...refusedTypes(line(["session.updated"]))]).toEqual(["session.updated"]);
  });

  test("several refused types are all read", () => {
    expect([...refusedTypes(line(["a.b", "c.d"]))].sort()).toEqual(["a.b", "c.d"]);
  });

  test("another extension's refusal does not count", () => {
    expect(refusedTypes(line(["x.y"], "someone-else")).size).toBe(0);
  });

  test("a log without the warning refuses nothing", () => {
    expect(refusedTypes("timestamp=... msg=\"loading plugin\"").size).toBe(0);
  });

  test("a line cut by a rotate does not claim the type was accepted", () => {
    // Half a line has no parseable list: it must not add or hide anything.
    expect(refusedTypes('message="ignoring unknown event types" pluginID=openchamber-colony types="[\\"a').size).toBe(0);
  });
});
