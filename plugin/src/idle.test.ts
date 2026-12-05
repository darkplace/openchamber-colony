import { describe, expect, test } from "bun:test";

import { registerIdleHook } from "./idle.ts";
import type { ColonyRuntime } from "./runtime.ts";
import type { PluginContext } from "./types.ts";

function harness(options: { registerFails?: boolean; turnFails?: boolean } = {}) {
  const registered: Array<{ name: string; handler: (event: unknown) => unknown }> = [];
  const turns: string[] = [];
  const ctx = {
    session: {
      hook: async (name: string, handler: (event: unknown) => unknown) => {
        if (options.registerFails) throw new Error("unknown hook");
        registered.push({ name, handler });
        return {};
      },
    },
  } as unknown as PluginContext;
  const runtime = {
    turnEnd: async (input: { sessionID: string }) => {
      turns.push(input.sessionID);
      if (options.turnFails) throw new Error("storage down");
      return { ok: true };
    },
  } as unknown as ColonyRuntime;
  return { ctx, runtime, registered, turns };
}

describe("the idle hook is where a cut-short turn is caught", () => {
  test("it registers the host's own hook name and forwards the session", async () => {
    // The host documents session.hook("experimental.idle") and uses it itself.
    // No execution.* event reached the plugin for a real child turn, so this
    // hook is the only signal that survives. A typo would register nothing and
    // the silence would come back.
    const { ctx, runtime, registered, turns } = harness();
    await registerIdleHook(ctx, runtime);
    expect(registered.map((entry) => entry.name)).toEqual(["experimental.idle"]);
    await registered[0]!.handler({ sessionID: "ses_verifier", background: [] });
    expect(turns).toEqual(["ses_verifier"]);
  });

  test("an event without a session is ignored", async () => {
    const { ctx, runtime, registered, turns } = harness();
    await registerIdleHook(ctx, runtime);
    await registered[0]!.handler({ background: [] });
    expect(turns).toEqual([]);
  });

  test("a failing turn record does not fail the turn the host is ending", async () => {
    // A session hook that throws fails the execution; the host's own docs say
    // so. Losing a report is bad, killing the worker's turn while trying to
    // record it is worse.
    const { ctx, runtime, registered, turns } = harness({ turnFails: true });
    await registerIdleHook(ctx, runtime);
    await expect(registered[0]!.handler({ sessionID: "ses_verifier" })).resolves.toBeUndefined();
    expect(turns).toEqual(["ses_verifier"]);
  });

  test("a host without the hook still loads the extension", async () => {
    const { ctx, runtime } = harness({ registerFails: true });
    await expect(registerIdleHook(ctx, runtime)).resolves.toBeUndefined();
  });
});
