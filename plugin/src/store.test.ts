import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColonyStore, modelsFilePath } from "./store.ts";
import type { PluginContext } from "./types.ts";

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "colony-store-"));
  dirs.push(dir);
  return dir;
}

function store(dir: string): ColonyStore {
  const data = new Map<string, unknown>();
  const ctx = {
    storage: {
      get: async (key: string) => data.get(key),
      set: async (key: string, value: unknown) => {
        data.set(key, value);
      },
      remove: async (key: string) => {
        data.delete(key);
      },
      // The host's shape: a prefix filter and a page. Without it the store's
      // prune throws, which is right in production but noisy here.
      scan: async (input: { prefix?: string; limit?: number }) => ({
        entries: [...data.keys()]
          .filter((key) => !input.prefix || key.startsWith(input.prefix))
          .slice(0, input.limit ?? 100)
          .map((key) => ({ key, value: data.get(key) })),
      }),
    },
  } as unknown as PluginContext;
  return new ColonyStore(ctx, "project-1", dir);
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("model choice on disk", () => {
  test("saving models writes .openchamber/colony.json", async () => {
    const dir = await tempDir();
    const s = store(dir);
    await s.saveModels({
      queen: { providerID: "commandcode", modelID: "deepseek/deepseek-v4.1-flash", variant: "high" },
      worker: null,
      rotation: [{ providerID: "opencode", modelID: "big-pickle" }],
    });
    const raw = JSON.parse(await fs.readFile(modelsFilePath(dir), "utf8"));
    expect(raw.models.queen).toBe("commandcode/deepseek/deepseek-v4.1-flash#high");
    expect(raw.models.rotation).toEqual(["opencode/big-pickle"]);
    expect(await s.models()).toEqual({
      queen: { providerID: "commandcode", modelID: "deepseek/deepseek-v4.1-flash", variant: "high" },
      worker: null,
      rotation: [{ providerID: "opencode", modelID: "big-pickle" }],
    });
  });

  test("saving models keeps the language and the decision switch", async () => {
    // Both live in the same file. Rebuilding it from the models alone deleted
    // them on every save, which is why the switch kept turning itself off.
    const dir = await tempDir();
    await fs.mkdir(path.dirname(modelsFilePath(dir)), { recursive: true });
    await fs.writeFile(
      modelsFilePath(dir),
      JSON.stringify({ version: 1, language: "es", decision: { enabled: true } }),
      "utf8",
    );
    const s = store(dir);
    await s.saveModels({
      queen: { providerID: "opencode", modelID: "big-pickle" },
      worker: null,
      rotation: [],
    });
    const raw = JSON.parse(await fs.readFile(modelsFilePath(dir), "utf8"));
    expect(raw.models.queen).toBe("opencode/big-pickle");
    expect(raw.language).toBe("es");
    expect(raw.decision).toEqual({ enabled: true });
  });

  test("a project file configures a fresh checkout", async () => {
    const dir = await tempDir();
    await fs.mkdir(path.dirname(modelsFilePath(dir)), { recursive: true });
    await fs.writeFile(
      modelsFilePath(dir),
      JSON.stringify({ version: 1, models: { queen: "commandcode/deepseek/deepseek-v4.1-flash", rotation: ["opencode/big-pickle"] } }),
    );
    const models = await store(dir).models();
    expect(models.queen?.modelID).toBe("deepseek/deepseek-v4.1-flash");
    expect(models.rotation).toHaveLength(1);
  });

  test("a missing or broken file falls back to storage", async () => {
    const dir = await tempDir();
    const s = store(dir);
    await s.saveModels({ queen: null, worker: { providerID: "a", modelID: "b" }, rotation: [] });
    await fs.writeFile(modelsFilePath(dir), "{ not json");
    expect((await s.models()).worker?.modelID).toBe("b");
  });
});

describe("session model shapes", () => {
  test("refFromSession accepts both id and modelID", async () => {
    const { refFromSession } = await import("./runtime.ts");
    expect(refFromSession({ providerID: "opencode", id: "big-pickle" })).toEqual({ providerID: "opencode", modelID: "big-pickle" });
    expect(refFromSession({ providerID: "opencode", modelID: "big-pickle" })).toEqual({ providerID: "opencode", modelID: "big-pickle" });
    expect(refFromSession({ providerID: "opencode", id: "x", variant: "default" })).toEqual({ providerID: "opencode", modelID: "x" });
    expect(refFromSession({ providerID: "opencode", id: "x", variant: "high" })).toEqual({ providerID: "opencode", modelID: "x", variant: "high" });
    expect(refFromSession({ providerID: "", id: "x" })).toBeNull();
  });
});

/**
 * A session that stops answering is exactly what a worker that exhausts its
 * steps or dies looks like from the store. Its task must not stay `doing`:
 * nobody is working on it and `colony_finish` then refuses forever.
 */
function watchingStore(
  dir: string,
  session: (id: string) => Promise<unknown>,
): ColonyStore {
  const data = new Map<string, unknown>();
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
    session: { get: async (input: { sessionID: string }) => session(input.sessionID) },
  } as unknown as PluginContext;
  return new ColonyStore(ctx, "project-1", dir);
}

async function workerWithTask(dir: string, session: (id: string) => Promise<unknown>): Promise<ColonyStore> {
  const store = watchingStore(dir, session);
  await store.ensure("Test colony");
  await store.mutate((state) => {
    state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    state.members["verifier"] = {
      name: "verifier",
      role: "verifier",
      sessionID: "ses_verifier",
      agent: "colony-worker",
      status: "working",
      task: "check the parser",
      taskID: "TASK-9aad27",
      lastTurnAt: Date.now() - 5_000,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.tasks.push({
      id: "TASK-9aad27",
      title: "check the parser",
      description: "check the parser",
      status: "doing",
      owner: "verifier",
      createdBy: "queen",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  });
  return store;
}

describe("a member that stops working closes its task", () => {
  test("idle without a report cancels the task and says why", async () => {
    const dir = await tempDir();
    // The session is idle: the worker ended its turn and never reported.
    const store = await workerWithTask(dir, async (id) => ({ id, title: id, activity: "idle", time: { idle: 1 } }));
    await store.refresh();
    const task = store.state?.tasks.find((item) => item.id === "TASK-9aad27");
    expect(task?.status).not.toBe("doing");
    expect(task?.status).toBe("cancelled");
    expect(task?.reviewNote).toContain("finished without a report");
    expect(task?.report).toBeUndefined();
  });

  test("idle with a report sends it to review, whole", async () => {
    const dir = await tempDir();
    const store = await workerWithTask(dir, async (id) => ({ id, title: id, activity: "idle", time: { idle: 1 } }));
    const report = "Parser passes: 14 cases green, the header check included.";
    await store.mutate((state) => {
      const member = state.members.verifier;
      if (member) {
        member.lastReport = report;
        member.lastReportAt = Date.now();
      }
    });
    await store.refresh();
    const task = store.state?.tasks.find((item) => item.id === "TASK-9aad27");
    expect(task?.status).toBe("review");
    expect(task?.report?.summary).toBe(report);
    expect(task?.report?.outcome).toBe("completed");
    expect(task?.reviewNote).toBeUndefined();
  });

  test("a working member keeps its task doing", async () => {
    const dir = await tempDir();
    const store = await workerWithTask(dir, async (id) => ({ id, title: id, activity: "running", time: { busy: 2 } }));
    await store.refresh();
    expect(store.state?.tasks.find((item) => item.id === "TASK-9aad27")?.status).toBe("doing");
  });

  test("a freshly spawned worker keeps its task while it has not run a turn", async () => {
    const dir = await tempDir();
    // A session exists already and reads idle before the brief reaches it: the
    // panel refreshes the state many times in that window. Treating it as a
    // death cancelled every task at birth.
    const store = await workerWithTask(dir, async (id) => ({ id, title: id, activity: "idle", time: {} }));
    await store.mutate((state) => {
      const member = state.members.verifier;
      // The queen just sent the task back: the next round has not started.
      if (member) member.lastTurnAt = undefined;
    });
    await store.refresh();
    expect(store.state?.members.verifier?.status).toBe("waiting");
    expect(store.state?.tasks.find((item) => item.id === "TASK-9aad27")?.status).toBe("doing");
  });

  test("a session that disappeared also closes its task", async () => {
    const dir = await tempDir();
    const store = await workerWithTask(dir, async () => {
      throw new Error("session not found");
    });
    await store.refresh();
    expect(store.state?.members.verifier?.status).toBe("stopped");
    const task = store.state?.tasks.find((item) => item.id === "TASK-9aad27");
    expect(task?.status).toBe("cancelled");
    expect(task?.reviewNote).toContain("finished without a report");
  });

  test("a task already in review is left alone", async () => {
    const dir = await tempDir();
    const store = await workerWithTask(dir, async (id) => ({ id, title: id, activity: "idle", time: { idle: 1 } }));
    await store.mutate((state) => {
      const task = state.tasks.find((item) => item.id === "TASK-9aad27");
      if (task) task.status = "review";
    });
    await store.refresh();
    // Reconciling must not rewrite what the worker already reported.
    expect(store.state?.tasks.find((item) => item.id === "TASK-9aad27")?.status).toBe("review");
  });

  test("the queen sending a task back keeps the new round alive", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const prompts: string[] = [];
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
        get: async (input: { sessionID: string }) => ({ id: input.sessionID, title: input.sessionID, activity: "idle", time: { idle: 1 } }),
        prompt: async (input: { sessionID: string; text: string }) => {
          prompts.push(`${input.sessionID}: ${input.text}`);
        },
      },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["verifier"] = {
        name: "verifier",
        role: "verifier",
        sessionID: "ses_verifier",
        agent: "colony-worker",
        status: "waiting",
        task: "check the parser",
        taskID: "TASK-9aad27",
        lastReport: "First attempt: parser still fails the header case.",
        lastReportAt: Date.now() - 60_000,
        lastTurnAt: Date.now() - 5_000,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.tasks.push({
        id: "TASK-9aad27",
        title: "check the parser",
        description: "check the parser",
        status: "review",
        owner: "verifier",
        createdBy: "queen",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        report: { outcome: "completed", summary: "First attempt", files: [], tests: [], at: Date.now() - 60_000 },
      });
    });
    const { ColonyRuntime } = await import("./runtime.ts");
    const rt = new ColonyRuntime(ctx, store, true);
    await rt.review({ taskID: "TASK-9aad27", decision: "rework", note: "Header case first." }, "ses_queen");
    expect(prompts.length).toBe(1);
    // The worker sits idle until the rework prompt reaches it; the task must
    // survive that window instead of being cancelled as a dead worker.
    await store.refresh();
    const task = store.state?.tasks.find((item) => item.id === "TASK-9aad27");
    expect(task?.status).toBe("doing");
    expect(store.state?.members.verifier?.lastTurnAt).toBeUndefined();
  });

  test("a report the queen sent back is not this round's result", async () => {
    const dir = await tempDir();
    const store = await workerWithTask(dir, async (id) => ({ id, title: id, activity: "idle", time: { idle: 1 } }));
    const rejected = "First attempt: parser still fails the header case.";
    await store.mutate((state) => {
      const member = state.members.verifier;
      // The rejected report is older than the rework it triggered.
      if (member) {
        member.lastReport = rejected;
        member.lastReportAt = Date.now() - 60_000;
      }
      const task = state.tasks.find((item) => item.id === "TASK-9aad27");
      if (task) task.updatedAt = Date.now() - 30_000;
    });
    await store.refresh();
    const task = store.state?.tasks.find((item) => item.id === "TASK-9aad27");
    // Reviving it would put the queen in front of the same rejected report.
    expect(task?.status).toBe("cancelled");
    expect(task?.report).toBeUndefined();
  });
});

describe("the stored colony fits the host's cap", () => {
  test("a board that outgrows 65,536 bytes is trimmed on save, not refused", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
        scan: async (input: { prefix?: string; limit?: number }) => ({
          entries: [...data.keys()]
            .filter((key) => !input.prefix || key.startsWith(input.prefix))
            .slice(0, input.limit ?? 100)
            .map((key) => ({ key, value: data.get(key) })),
        }),
        remove: async (key: string) => data.delete(key),
      },
    } as unknown as PluginContext;
    const instance = new ColonyStore(ctx, "project-1", dir);
    await instance.ensure("Test colony");
    await instance.mutate((state) => {
      for (let index = 0; index < 20; index += 1) {
        instance.addPost(state, "worker", "post", "x".repeat(3_800));
      }
    });

    const stored = [...data.entries()].find(([key]) => key.endsWith("/state"))?.[1];
    const bytes = new TextEncoder().encode(JSON.stringify(stored)).length;
    // 20 posts of 3,800 bytes is the shape that reached 78,785 in a real run.
    expect(bytes).toBeLessThanOrEqual(65_536);
  });
});

describe("reading the colony does not store it", () => {
  test("five reads in a row write nothing", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    let writes = 0;
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => {
          writes += 1;
          data.set(key, value);
        },
        scan: async (input: { prefix?: string; limit?: number }) => ({
          entries: [...data.keys()]
            .filter((key) => !input.prefix || key.startsWith(input.prefix))
            .slice(0, input.limit ?? 100)
            .map((key) => ({ key, value: data.get(key) })),
        }),
        remove: async (key: string) => data.delete(key),
      },
      session: {
        get: async (input: { sessionID: string }) => ({
          id: input.sessionID,
          title: input.sessionID,
          activity: "idle",
          time: { idle: 1 },
        }),
      },
      model: { list: async () => [] },
    } as unknown as PluginContext;
    const instance = new ColonyStore(ctx, "project-1", dir);
    await instance.ensure("Test colony");
    await instance.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "waiting",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });

    const before = writes;
    for (let index = 0; index < 5; index += 1) {
      await instance.refresh();
    }

    // Every read used to write twice: the panel read the state, the write
    // emitted a change, and the change made the panel read again.
    expect(writes).toBe(before);
  });

  test("a real change is still stored", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    let writes = 0;
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => {
          writes += 1;
          data.set(key, value);
        },
        scan: async (input: { prefix?: string; limit?: number }) => ({
          entries: [...data.keys()]
            .filter((key) => !input.prefix || key.startsWith(input.prefix))
            .slice(0, input.limit ?? 100)
            .map((key) => ({ key, value: data.get(key) })),
        }),
        remove: async (key: string) => data.delete(key),
      },
      model: { list: async () => [] },
    } as unknown as PluginContext;
    const instance = new ColonyStore(ctx, "project-1", dir);
    await instance.ensure("Test colony");
    const before = writes;
    await instance.mutate((state) => {
      instance.addPost(state, "queen", "post", "something happened");
    });
    expect(writes).toBeGreaterThan(before);
  });
});

describe("storage does not fill up with old runs", () => {
  function countingStore(dir: string): { store: ColonyStore; data: Map<string, unknown>; scans: () => number } {
    const data = new Map<string, unknown>();
    let scans = 0;
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => {
          data.set(key, value);
        },
        remove: async (key: string) => {
          data.delete(key);
        },
        // The host's own shape: a prefix filter, a page, and a cursor.
        scan: async (input: { prefix?: string; limit?: number }) => {
          scans += 1;
          const all = [...data.keys()].filter((key) => !input.prefix || key.startsWith(input.prefix));
          return { entries: all.slice(0, input.limit ?? 100).map((key) => ({ key, value: data.get(key) })) };
        },
      },
    } as unknown as PluginContext;
    return { store: new ColonyStore(ctx, "project-1", dir), data, scans: () => scans };
  }

  test("writing a new colony keeps the newest few and drops the rest", async () => {
    // The host gives the extension 2 MiB; a trimmed colony is around 63 KB, so
    // 33 runs filled it and the next write was refused with nothing on screen.
    const dir = await tempDir();
    const { store, data } = countingStore(dir);
    // `ensure` reuses the active run; separate colonies are what a store
    // sees over time, so each one is written as its own state and then a new
    // colony starts.
    for (let run = 0; run < 8; run += 1) {
      await store.ensure(`Run ${run}`);
      await store.mutate((state) => {
        state.plan.goal = `goal ${run}`;
      });
      await store.clear();
    }
    const states = [...data.keys()].filter((key) => key.endsWith("/state"));
    // The active run plus the previous few. What matters is that the count
    // stops growing: it is the difference between a fixed 2 MiB and a
    // namespace that reaches it after enough runs.
    expect(states.length).toBeLessThanOrEqual(4);
    expect(states.length).toBeGreaterThanOrEqual(3);
    // The last run cleared the active pointer, so what is left is history: the
    // point is that eight runs did not leave eight states behind.
    expect(states.length).toBeLessThan(8);
  });

  test("pruning scans once per colony, not on every save", async () => {
    // `save` runs on every change; a scan there would be a storage read on the
    // hottest path in the store.
    const dir = await tempDir();
    const { store, scans } = countingStore(dir);
    await store.ensure("Run");
    for (let change = 0; change < 5; change += 1) {
      await store.mutate((state) => {
        state.plan.goal = `goal ${change}`;
      });
    }
    expect(scans()).toBe(1);
  });
});

describe("a compacted session does not report the work it already reported", () => {
  /**
   * The list OpenCode 2.4.4 returned after a manual compaction, in the order the
   * API gives it (newest first), trimmed to what lastAssistantText reads.
   * Measured this session on a real session with a real model. The answer from
   * before the compaction ("1\n2…30") is gone: compaction removed it, and what
   * sits below the compaction entry belongs to the summariser's own turn.
   */
  const afterCompaction = [
    { type: "idle" },
    { type: "compaction", status: "completed", reason: "manual", summary: "## Objective\n- write 1 to 30" },
    { type: "idle" },
    { type: "assistant", content: [{ type: "text", text: "The user asked to write the numbers. I should just output them." }] },
    { type: "assistant", content: [{ type: "text", text: "" }] },
    { type: "user", content: [{ type: "text", text: "Write the numbers 1 to 30" }] },
  ];

  const withContext = (messages: unknown[]): ColonyStore => {
    const data = new Map<string, unknown>();
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => void data.set(key, value),
        remove: async (key: string) => void data.delete(key),
        scan: async (input?: { prefix?: string; limit?: number }) => ({ entries: [] as Array<{ key: string; value: unknown }> }),
      },
      session: { context: async () => messages },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", "/tmp");
    // lastAssistantText reloads first, which prunes through storage.scan. The
    // fake above answers it, but the store caches the failure; setting the
    // state directly keeps the test on the message walk it is about.
    return store;
  };

  test("it returns nothing instead of the summariser's own turn", async () => {
    // Below the compaction entry sits the assistant message that wrote the
    // summary, not the worker's answer. Returning it would report the colony's
    // own bookkeeping as the worker's work.
    const text = await withContext(afterCompaction).lastAssistantText("ses_1");
    expect(text).toBeNull();
  });

  test("an uncompacted session still returns its answer", async () => {
    const withoutCompaction = [
      { type: "idle" },
      { type: "assistant", content: [{ type: "text", text: "1\n2\n3\n…" }] },
      { type: "user", content: [{ type: "text", text: "Write the numbers 1 to 30" }] },
    ];
    const text = await withContext(withoutCompaction).lastAssistantText("ses_1");
    expect(text).toBe("1\n2\n3\n…");
  });

  test("a real answer after the compaction is the one returned", async () => {
    // The worker keeps working after being compacted. Its next turn lands above
    // the compaction entry, and that is the report.
    const withNewTurn = [
      { type: "assistant", content: [{ type: "text", text: "Trim moved to trim.ts; suite green." }] },
      { type: "idle" },
      ...afterCompaction,
    ];
    const text = await withContext(withNewTurn).lastAssistantText("ses_1");
    expect(text).toBe("Trim moved to trim.ts; suite green.");
  });
});

describe("a colony's spend is its own, not the chat's history", () => {
  const storeWith = (usageBase?: Record<string, { cost?: number; input?: number; cacheRead?: number }>) => {
    const data = new Map<string, unknown>();
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => void data.set(key, value),
        remove: async (key: string) => void data.delete(key),
        scan: async () => ({ entries: [] as Array<{ key: string; value: unknown }> }),
      },
      session: {
        get: async (input: { sessionID: string }) => ({
          id: input.sessionID,
          cost: 3.71,
          tokens: { input: 9_305_387, output: 100, cache: { read: 735_137_408, write: 0 } },
        }),
        context: async () => [],
      },
    } as unknown as PluginContext;
    return { store: new ColonyStore(ctx, "project-1", "/tmp"), data };
  };

  test("the session's starting totals are subtracted from what it has spent", async () => {
    // Measured on a running colony: $3.71 and 744.5M tokens, of which the five
    // workers together were under a cent. The queen's session is the user's own
    // chat, and its lifetime totals were being read as the colony's spend.
    const { store } = storeWith();
    await store.ensure("Usage");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_q", title: "Q" };
      state.usageBase = { ses_q: { cost: 3.7, input: 9_300_000, output: 0, cacheRead: 735_000_000, cacheWrite: 0 } };
    });
    await store.refresh();
    const usage = store.state!.usage!.ses_q!;
    expect(usage.cost).toBeCloseTo(0.01, 5);
    expect((usage.tokens?.input ?? 0) + (usage.tokens?.cache?.read ?? 0)).toBeLessThan(200_000);
  });

  test("without a baseline the totals pass through, which the panel marks as lifetime", async () => {
    const { store } = storeWith();
    await store.ensure("Usage");
    await store.mutate((state) => { state.queen = { sessionID: "ses_q", title: "Q" }; });
    await store.refresh();
    expect(store.state!.usage!.ses_q!.cost).toBeCloseTo(3.71, 5);
  });

  test("the snapshot keeps the usage it just refreshed", async () => {
    // `state()` refreshes and then takes a snapshot. The snapshot used to reload
    // from storage first, and `usage` is never stored (it would rewrite the
    // colony on every read), so it always came back empty. Measured end to end:
    // the sessions had cost $0.016 and $0.009 in the host's own table while the
    // overview printed $0.00.
    const { store } = storeWith();
    await store.ensure("Usage");
    await store.mutate((state) => { state.queen = { sessionID: "ses_q", title: "Q" }; });
    await store.refresh();
    const snapshot = await store.snapshot();
    expect(snapshot.usage?.ses_q?.cost).toBeCloseTo(3.71, 5);
  });
});
