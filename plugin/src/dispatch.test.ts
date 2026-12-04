import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColonyRuntime } from "./runtime.ts";
import { ColonyStore } from "./store.ts";
import type { PluginContext } from "./types.ts";

/**
 * The service reaches the plugin through `/command`, with an op name it builds
 * as a string. Nothing checks the two sides agree until a real request fails,
 * so a rename on one side shows up as "Unknown colony command" at runtime.
 */
const OPS_THE_SERVICE_SENDS = ["turnEnd", "unretire"];

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "colony-dispatch-"));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function harness(dir: string): { rt: ColonyRuntime; store: ColonyStore } {
  const data = new Map<string, unknown>();
  const ctx = {
    storage: {
      get: async (key: string) => data.get(key),
      set: async (key: string, value: unknown) => data.set(key, value),
    },
    session: {
      prompt: async () => undefined,
      get: async (input: { sessionID: string }) => ({
        id: input.sessionID,
        title: input.sessionID,
        activity: "idle",
        time: { idle: 1 },
      }),
    },
    model: { list: async () => [] },
    permission: { hook: async () => undefined, assert: async () => undefined },
  } as unknown as PluginContext;
  const store = new ColonyStore(ctx, "project-1", dir);
  return { rt: new ColonyRuntime(ctx, store, true), store };
}

describe("every op the service sends is a command the plugin knows", () => {
  for (const op of OPS_THE_SERVICE_SENDS) {
    test(`${op} is dispatched, not rejected as unknown`, async () => {
      const dir = await tempDir();
      const { rt, store } = harness(dir);
      await store.ensure("Test colony");

      // A malformed call is fine here: what matters is that the op reaches a
      // handler. "Unknown colony command" is the failure this guards against.
      const failure = await rt.dispatch(op, {}).then(
        () => "",
        (error: unknown) => String((error as Error)?.message ?? error),
      );
      expect(failure).not.toContain("Unknown colony command");
    });
  }
});
