import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColonyRuntime } from "./runtime.ts";
import { isLiveColony, modelsFilePath } from "./store.ts";
import { ColonyStore } from "./store.ts";
import { registerGates } from "./tools.ts";
import type { PluginContext, ToolHookEvent } from "./types.ts";

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "colony-gates-"));
  dirs.push(dir);
  return dir;
}

/**
 * A context that records the hooks the plugin registers, so a test can fire
 * them the way the host does. The runtime and store are the real ones: only
 * the host (tools, sessions, files) is a stand-in.
 */
function harness(dir: string): {
  rt: ColonyRuntime;
  store: ColonyStore;
  before: (event: ToolHookEvent) => Promise<unknown>;
} {
  const data = new Map<string, unknown>();
  let before: ((event: ToolHookEvent) => Promise<unknown>) | null = null;
  const ctx = {
    storage: {
      get: async (key: string) => data.get(key),
      set: async (key: string, value: unknown) => {
        data.set(key, value);
      },
      remove: async (key: string) => {
        data.delete(key);
      },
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
    tool: {
      hook: (name: string, handler: (event: ToolHookEvent) => Promise<unknown>) => {
        if (name === "execute.before") before = handler;
        return Promise.resolve({});
      },
    },
    model: { list: async () => [] },
  } as unknown as PluginContext;
  const store = new ColonyStore(ctx, "project-1", dir);
  const rt = new ColonyRuntime(ctx, store, true);
  registerGates(ctx, rt);
  if (!before) throw new Error("registerGates did not register execute.before");
  return { rt, store, before };
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("a closed colony releases its queen", () => {
  test("the queen may edit once the colony is done", async () => {
    const dir = await tempDir();
    const { store, before } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });

    // While it runs, the queen still coordinates: edits belong to a worker.
    await expect(before({ tool: "edit", sessionID: "ses_queen" })).rejects.toThrow("delegate edits");

    await store.mutate((state) => {
      state.status = "done";
    });
    // colony_start refuses to rebind a session that is still its queen, so a
    // blocked edit here was permanent: the session could never work again.
    await expect(before({ tool: "edit", sessionID: "ses_queen" })).resolves.toBeUndefined();
    await expect(before({ tool: "write", sessionID: "ses_queen" })).resolves.toBeUndefined();
  });

  test("a stranger session still may not edit a live colony's board", async () => {
    const dir = await tempDir();
    const { store, before } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });
    // Not the queen, so the edit gate never applied; a colony tool still does.
    await expect(before({ tool: "colony_plan", sessionID: "ses_other" })).rejects.toThrow("queen-only");
  });

  test("a closed colony keeps answering that it is closed", async () => {
    const dir = await tempDir();
    const { rt, store, before } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.status = "done";
    });
    // Edits are free again, but the colony tools keep their own answer.
    await expect(before({ tool: "edit", sessionID: "ses_queen" })).resolves.toBeUndefined();
    await expect(rt.message({ to: "queen", text: "hello" })).rejects.toThrow("closed");
  });

  test("a former worker may ask again once the colony is closed", async () => {
    const dir = await tempDir();
    const { store, before } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "retired",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });
    // The colony is closed; the same session is the user's chat now.
    await store.mutate((state) => {
      state.status = "done";
    });
    await expect(before({ tool: "question", sessionID: "ses_alpha" })).resolves.toBeUndefined();
  });
});

describe("the live colony predicate", () => {
  test("no colony and a done colony are both not live", async () => {
    const dir = await tempDir();
    const { store } = harness(dir);
    expect(isLiveColony(null)).toBe(false);
    const state = await store.ensure("Test colony");
    expect(isLiveColony(state)).toBe(true);
    await store.mutate((next) => {
      next.status = "done";
    });
    expect(isLiveColony(store.state)).toBe(false);
  });
});

describe("a project file alone does not revive a colony", () => {
  test("the language ships in the file, the predicate reads the run", async () => {
    const dir = await tempDir();
    await fs.mkdir(path.dirname(modelsFilePath(dir)), { recursive: true });
    await fs.writeFile(modelsFilePath(dir), JSON.stringify({ version: 1, language: "es" }), "utf8");
    const { store } = harness(dir);
    await store.ensure("Test colony");
    expect(isLiveColony(store.state)).toBe(true);
    await store.mutate((next) => {
      next.status = "done";
    });
    expect(isLiveColony(store.state)).toBe(false);
  });
});
