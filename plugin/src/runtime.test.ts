import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColonyRuntime, worktreeRefusalReason } from "./runtime.ts";
import { ColonyStore } from "./store.ts";
import { registerPermissionGate } from "./permissions.ts";
import type { PluginContext } from "./types.ts";

const dirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "colony-runtime-"));
  dirs.push(dir);
  return dir;
}

function harness(dir: string): { rt: ColonyRuntime; store: ColonyStore; prompts: string[]; interrupted: string[]; switched: Array<{ sessionID: string; model?: { providerID: string; id?: string; modelID?: string; variant?: string } }> } {
  const data = new Map<string, unknown>();
  const prompts: string[] = [];
  const interrupted: string[] = [];
  const switched: Array<{ sessionID: string; model?: { providerID: string; id?: string; modelID?: string; variant?: string } }> = [];
  const ctx = {
    storage: {
      get: async (key: string) => data.get(key),
      set: async (key: string, value: unknown) => {
        data.set(key, value);
      },
      remove: async (key: string) => void data.delete(key),
      // The host answers a prefix scan with a page. Without it the store's prune
      // throws on every save, which is noisy rather than fatal, but a test that
      // exercises a second colony needs the save to succeed quietly.
      scan: async (input: { prefix?: string; limit?: number }) => ({
        entries: [...data.keys()]
          .filter((key) => !input.prefix || key.startsWith(input.prefix))
          .slice(0, input.limit ?? 100)
          .map((key) => ({ key, value: data.get(key) })),
      }),
    },
    session: {
      // The host creates a child with a parent and answers with the session;
      // a harness without it cannot exercise a spawn at all.
      create: async (input: { title?: string; parentID?: string; location?: { directory: string } }) => ({
        id: "ses_alpha",
        title: input.title ?? "@worker",
        location: { directory: input.location?.directory ?? dir },
      }),
      get: async () => ({ id: "ses_alpha", location: { directory: dir } }),
      move: async () => undefined,
      remove: async () => undefined,
      prompt: async (input: { sessionID: string; text: string }) => {
        prompts.push(`${input.sessionID}: ${input.text}`);
      },
      // The host stops a running turn here. A retire that does not call it
      // leaves the worker spending after the colony closed.
      interrupt: async (input: { sessionID: string }) => {
        interrupted.push(input.sessionID);
      },
      // Measured on OpenCode 2.4.3: a Model.Ref without `id` is refused with
      // 400 `Missing key at ["model"]["id"]`. The stub refuses the same way so
      // a regression fails the test instead of passing on a shape the host
      // never accepts.
      switchModel: async (input: { sessionID: string; model?: { providerID: string; id?: string; modelID?: string; variant?: string }; providerID?: string; modelID?: string }) => {
        switched.push(input);
        if (!input.model?.id) throw new Error('Missing key\n  at ["model"]["id"]');
      },
    },
    // The host answers a promise for a registration; a stub that returns
    // nothing would hide a dropped await.
    agent: {
      transform: async (fn: (editor: unknown) => void) => {
        fn({ update: (_id: string, apply: (agent: Record<string, unknown>) => void) => apply({}), remove: () => undefined });
        return {};
      },
      list: async () => ({ data: [{ id: "build", mode: "primary" }] }),
      get: async () => undefined,
    },
    model: { list: async () => [] },
    // `finish` asks the host for approval before closing a colony. The gate is
    // registered for real: a stand-in that skipped it would let the test pass
    // on a path the app never takes.
    permission: {
      hook: async () => undefined,
      assert: async () => undefined,
    },
  } as unknown as PluginContext;
  const store = new ColonyStore(ctx, "project-1", dir);
  void registerPermissionGate(ctx);
  return { rt: new ColonyRuntime(ctx, store, true), store, prompts, interrupted, switched };
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("a closed colony is inert", () => {
  test("a board post wakes the queen on an active colony, never on a closed one", async () => {
    const dir = await tempDir();
    const { rt, store, prompts } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });

    await rt.post({ text: "are you there?", wake: true }, undefined, "panel");
    expect(prompts.length).toBe(1);
    expect(prompts[0]).toContain("ses_queen");

    // Close the run: the user ended it. Nothing may wake anyone afterwards.
    await store.mutate((state) => {
      state.status = "done";
    });
    prompts.length = 0;
    await rt.post({ text: "one more thing", wake: true }, undefined, "panel");
    expect(prompts).toEqual([]);
  });

  test("a mention on a closed colony does not prompt the mentioned member", async () => {
    const dir = await tempDir();
    const { rt, store, prompts } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "waiting",
        task: "do things",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.status = "done";
    });
    await rt.post({ text: "@alpha where are we?", wake: true }, undefined, "panel");
    expect(prompts).toEqual([]);
  });

  test("a direct message to a closed colony is refused", async () => {
    const dir = await tempDir();
    const { rt, store, prompts } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.status = "done";
    });
    expect(rt.message({ to: "queen", text: "hello" })).rejects.toThrow("closed");
    expect(prompts).toEqual([]);
  });
});

describe("colony_wait only wakes on a post after the call", () => {
  test("a wait that starts after your own post does not return new-post", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });
    // The queen posts, then waits. The post is already on the board, and the
    // tool layer forwarded `since` as 0, so `seq > 0` was true and the wait
    // returned at once with its own post as "new-post".
    await rt.post({ text: "go ahead, parser", wake: false }, "ses_queen");
    const result = await rt.tool("colony_wait", { timeoutMs: 1_500 }, { sessionID: "ses_queen" });
    const waited = JSON.parse(result.content) as { done: boolean; reason: string; boardSeq: number };
    expect(waited.done).toBe(false);
    expect(waited.reason).toBe("timeout");
    expect(waited.boardSeq).toBe(store.state?.seq ?? -1);
  });

  test("two waits in a row both time out when nothing is posted", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });
    const first = await rt.tool("colony_wait", { timeoutMs: 1_200 }, { sessionID: "ses_queen" });
    expect((JSON.parse(first.content) as { reason: string }).reason).toBe("timeout");
    const second = await rt.tool("colony_wait", { timeoutMs: 1_200 }, { sessionID: "ses_queen" });
    expect((JSON.parse(second.content) as { reason: string }).reason).toBe("timeout");
  });

  test("a post made during the wait wakes it", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        task: "do things",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });
    // The store is read on each settle(), so posting from here is what the
    // board does while a queen waits.
    setTimeout(() => {
      void store.mutate((state) => store.addPost(state, "alpha", "post", "done with the parser"));
    }, 300);
    const result = await rt.tool("colony_wait", { timeoutMs: 4_000 }, { sessionID: "ses_queen" });
    const waited = JSON.parse(result.content) as { done: boolean; reason: string };
    expect(waited.done).toBe(true);
    expect(waited.reason).toBe("new-post");
  });

  test("an explicit since still means from that point", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      store.addPost(state, "system", "system", "first");
      store.addPost(state, "system", "system", "second");
    });
    // since: 1 leaves post #2 unseen, so the wait returns it at once.
    const result = await rt.tool("colony_wait", { since: 1, timeoutMs: 1_500 }, { sessionID: "ses_queen" });
    const waited = JSON.parse(result.content) as { done: boolean; reason: string };
    expect(waited.done).toBe(true);
    expect(waited.reason).toBe("new-post");
  });
});

describe("a retired worker stops working", () => {
  test("retire stops the turn before archiving it", async () => {
    const dir = await tempDir();
    const { rt, store, interrupted } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });

    // A colony that closes while a worker still runs must stop that turn.
    // Archiving alone hides the session and the host keeps executing it: a
    // real verifier went on running commands after its colony was closed.
    await rt.retire({ member: "alpha" });

    expect(interrupted).toEqual(["ses_alpha"]);
    expect(store.state?.members["alpha"].status).toBe("retired");
  });

  test("finish stops every worker it retires", async () => {
    const dir = await tempDir();
    const { rt, store, interrupted } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      for (const name of ["alpha", "beta"]) {
        state.members[name] = {
          name,
          role: "worker",
          sessionID: `ses_${name}`,
          agent: "colony-worker",
          status: "working",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
      }
    });

    await rt.finish({ summary: "done", sessionID: "ses_queen", force: true });

    // The queen's own turn is interrupted too. It used to be left running
    // because her session belongs to the user, and a turn in flight then kept
    // writing into a colony that had already closed.
    expect(interrupted.sort()).toEqual(["ses_alpha", "ses_beta", "ses_queen"]);
  });
});

describe("a worker opens in the folder it works in", () => {
  test("the session ends up at the worktree, and the move is checked", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const created: Array<Record<string, unknown>> = [];
    const moved: string[] = [];
    let where = dir;
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
      },
      session: {
        prompt: async () => undefined,
        // The host ignores `location` for a session that has a parent: it
        // reports the parent's directory whatever was asked for. Anything
        // that asserts on the request alone passes while the worker works in
        // the wrong folder, which is the defect this test exists for.
        create: async (input: { location?: { directory: string } } & Record<string, unknown>) => {
          created.push(input);
          return { id: "ses_alpha", title: "@alpha", location: { directory: dir } };
        },
        move: async (input: { sessionID: string; directory: string }) => {
          moved.push(`${input.sessionID} -> ${input.directory}`);
          where = input.directory;
        },
        get: async () => ({ id: "ses_alpha", title: "@alpha", location: { directory: where } }),
      },
      worktree: {
        create: async () => ({ directory: "/tmp/opencode/colony-worktree" }),
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    void registerPermissionGate(ctx);
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });

    await rt.addWorker({ name: "alpha", task: "measure", role: "worker", workspace: "branch" });

    // The worker's folder is the worktree once the call returns, and the
    // roster says the same thing the host does.
    expect(where).toBe("/tmp/opencode/colony-worktree");
    expect(moved).toEqual(["ses_alpha -> /tmp/opencode/colony-worktree"]);
    expect(store.state?.members["alpha"].worktree).toBe("/tmp/opencode/colony-worktree");
    // `location` is still sent: it costs nothing and an older host honours it.
    expect(created[0].location).toEqual({ directory: "/tmp/opencode/colony-worktree" });
  });

  test("a move the host does not apply fails the spawn instead of reporting success", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
      },
      session: {
        prompt: async () => undefined,
        create: async () => ({ id: "ses_alpha", title: "@alpha", location: { directory: dir } }),
        move: async () => undefined,
        // The host accepted the move and kept the session where it was.
        get: async () => ({ id: "ses_alpha", title: "@alpha", location: { directory: dir } }),
        remove: async () => undefined,
      },
      worktree: {
        create: async () => ({ directory: "/tmp/opencode/colony-worktree" }),
        remove: async () => undefined,
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    void registerPermissionGate(ctx);
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });

    // The host's move is applied a moment later, so the check waits before it
    // gives up: this one never relocates, and the spawn must fail.
    await expect(
      rt.addWorker({ name: "alpha", task: "measure", role: "worker", workspace: "branch" }),
    ).rejects.toThrow(/worktree_not_applied/);
  }, 20_000);

  test("a move the host applies late is waited for, not called a failure", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    let where = dir;
    let reads = 0;
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
        remove: async () => undefined,
        scan: async () => ({ entries: [] }),
      },
      session: {
        prompt: async () => undefined,
        create: async () => ({ id: "ses_alpha", title: "@alpha", location: { directory: dir } }),
        // Measured on the running host: the session still reads its old folder
        // right after the move and the new one a moment later.
        move: async (input: { directory: string }) => {
          const target = input.directory;
          setTimeout(() => { where = target; }, 300);
        },
        get: async () => {
          reads += 1;
          return { id: "ses_alpha", location: { directory: where } };
        },
        remove: async () => undefined,
      },
      worktree: { create: async () => ({ directory: "/tmp/opencode/colony-late-move" }) },
      agent: {
        transform: async (fn: (editor: unknown) => void) => {
          fn({ update: (_id: string, apply: (a: Record<string, unknown>) => void) => apply({}), remove: () => undefined });
          return {};
        },
        list: async () => ({ data: [] }),
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });

    const member = await rt.addWorker({ name: "alpha", task: "measure", role: "worker", workspace: "branch" });

    expect(member.worktree).toBe("/tmp/opencode/colony-late-move");
    expect(where).toBe("/tmp/opencode/colony-late-move");
    // More than one read: the second saw the move the first could not.
    expect(reads).toBeGreaterThan(1);
  }, 20_000);
});

describe("a turn the host reported closes the member and the task", () => {
  test("the reply reaches the board without reading the conversation", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const reads: string[] = [];
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
      },
      session: {
        prompt: async () => undefined,
        // If Colony walks the conversation, this test records it.
        context: async (input: { sessionID: string }) => {
          reads.push(input.sessionID);
          return [];
        },
        get: async (input: { sessionID: string }) => ({ id: input.sessionID, title: input.sessionID, activity: "idle", time: { idle: 1 } }),
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        taskID: "TASK-1",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.tasks.push({
        id: "TASK-1",
        title: "measure",
        description: "measure",
        status: "doing",
        owner: "alpha",
        createdBy: "queen",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });

    await rt.turnEnd({ sessionID: "ses_alpha", summary: "Done: 4 files checked." });

    const state = store.state!;
    expect(state.members["alpha"].status).toBe("waiting");
    expect(state.members["alpha"].lastReport).toContain("4 files checked");
    expect(state.tasks.find((task) => task.id === "TASK-1")!.status).toBe("review");
    // The answer came from the host. Walking the conversation would repeat the
    // read and, worse, could return an older assistant message.
    expect(reads).toEqual([]);
  });

  test("a failed turn marks the member failed and says why", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });

    await rt.turnEnd({ sessionID: "ses_alpha", summary: "ProviderError: 429", failed: true });

    expect(store.state!.members["alpha"].status).toBe("failed");
    expect(store.state!.members["alpha"].lastReport).toContain("429");
  });
});

describe("a report the queen never heard about", () => {
  test("a turn that answers without colony_report still wakes her", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const prompts: string[] = [];
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
      },
      session: {
        prompt: async (input: { sessionID: string; text: string }) => {
          prompts.push(`${input.sessionID}: ${input.text}`);
        },
        context: async () => [
          { type: "assistant", content: [{ type: "text", text: "Checked 4 files. All good." }] },
        ],
        get: async (input: { sessionID: string }) => ({ id: input.sessionID, title: input.sessionID, activity: "idle", time: { idle: 1 } }),
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        taskID: "TASK-1",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.tasks.push({
        id: "TASK-1",
        title: "measure",
        description: "measure",
        status: "doing",
        owner: "alpha",
        createdBy: "queen",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });

    // The worker answered in prose instead of calling colony_report.
    await rt.handleEvent({
      type: "session.execution.succeeded",
      properties: { sessionID: "ses_alpha" },
    } as never);

    expect(store.state!.tasks.find((task) => task.id === "TASK-1")!.status).toBe("review");
    // Without this wake the colony sat waiting on a report the queen was never
    // told about; that is exactly how a verifier was left hanging.
    expect(prompts.some((line) => line.includes("ses_queen") && line.includes("TASK-1"))).toBe(true);
  });
});

describe("a retire can be undone", () => {
  test("the member and its task come back as they were", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        taskID: "TASK-1",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.tasks.push({
        id: "TASK-1",
        title: "measure",
        description: "measure",
        status: "review",
        owner: "alpha",
        createdBy: "queen",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });

    await rt.retire({ member: "alpha" });
    expect(store.state!.members["alpha"].status).toBe("retired");
    expect(store.state!.tasks.find((t) => t.id === "TASK-1")!.status).toBe("cancelled");

    const result = await rt.unretire({ member: "alpha" });

    expect(store.state!.members["alpha"].status).toBe("working");
    expect(store.state!.members["alpha"].retiredAt).toBeUndefined();
    expect(store.state!.tasks.find((t) => t.id === "TASK-1")!.status).toBe("review");
    // The answer says what came back and what could not.
    expect(result.restored).toContain("task");
    expect(result.lost).toContain("turn");
  });

  test("a member retired before this version says so instead of guessing", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["beta"] = {
        name: "beta",
        role: "worker",
        sessionID: "ses_beta",
        agent: "colony-worker",
        status: "retired",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        retiredAt: Date.now(),
      };
    });

    // No beforeRetire: the old retire did not keep one. Restoring a guessed
    // status would be a lie, so it refuses and names the reason.
    await expect(rt.unretire({ member: "beta" })).rejects.toThrow(/previous state was not kept/);
  });

  test("a member that is not retired cannot be un-retired", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["gamma"] = {
        name: "gamma",
        role: "worker",
        sessionID: "ses_gamma",
        agent: "colony-worker",
        status: "waiting",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });
    await expect(rt.unretire({ member: "gamma" })).rejects.toThrow(/not retired/);
  });
});

describe("an undo tells the truth about the session", () => {
  test("a host that keeps the session archived is reported as lost", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
      },
      session: {
        prompt: async () => undefined,
        // update({archived:false}) is accepted, but the session stays archived:
        // the read-back is what decides, not the call.
        update: async () => undefined,
        get: async (input: { sessionID: string }) => ({
          id: input.sessionID,
          title: input.sessionID,
          activity: "idle",
          time: { archived: 1_700_000_000_000 },
        }),
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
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
        beforeRetire: { status: "waiting", at: Date.now() },
      };
    });

    const result = await rt.unretire({ member: "alpha" });

    expect(result.restored).not.toContain("session");
    expect(result.lost).toContain("session");
    // The roster still comes back: the state is Colony's, the session is the host's.
    expect(store.state!.members["alpha"].status).toBe("waiting");
  });
});

describe("changing a member's model", () => {
  test("sends a Model.Ref with `id`, which is the only shape the host accepts", async () => {
    const dir = await tempDir();
    const { rt, store, switched } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "waiting",
        task: "do things",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });

    const member = await rt.setModel({ member: "alpha", model: "opencode/big-pickle#high" });

    // The roster records what the host was told, and the host was told `id`.
    expect(member.model).toBe("opencode/big-pickle#high");
    expect(switched.length).toBe(1);
    expect(switched[0].sessionID).toBe("ses_alpha");
    expect(switched[0].model).toEqual({ providerID: "opencode", id: "big-pickle", variant: "high" });
    expect(switched[0].model).not.toHaveProperty("modelID");
  });
});

describe("a session the user puts away stops the colony waiting on it", () => {
  test("an archived session marks its member retired", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        task: "do things",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });

    // Measured on OpenCode 2.4.3: archiving posts `session.archived` with only
    // the session id, and no `session.updated` follows. Listening for the
    // latter left the member working after the user had archived its chat.
    await rt.handleEvent({
      type: "session.archived",
      data: { sessionID: "ses_alpha" },
    } as never);

    expect(store.state?.members["alpha"].status).toBe("retired");
    expect(store.state?.members["alpha"].retiredAt).toBeGreaterThan(0);
  });

  test("unarchiving the session gives the member back to the roster", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "retired",
        task: "do things",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        retiredAt: Date.now(),
      };
    });

    await rt.handleEvent({
      type: "session.unarchived",
      data: { sessionID: "ses_alpha" },
    } as never);

    expect(store.state?.members["alpha"].status).toBe("waiting");
  });
});

describe("a turn the provider aborted", () => {
  test("execution.failed marks the member failed and keeps the reason", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        task: "do things",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });

    // `session.error` is published by OpenCode but the host's plugin event map
    // does not serve it: it was dropped with `ignoring unknown event types` and
    // the handler could never run. The event a failed turn actually reaches the
    // plugin with is `execution.failed`, which is what this asserts.
    await rt.handleEvent({
      type: "session.execution.failed",
      properties: { sessionID: "ses_alpha", error: { message: "429 Too Many Requests" } },
    } as never);

    expect(store.state?.members["alpha"].status).toBe("failed");
    expect(store.state?.members["alpha"].lastReport).toContain("429");
  });
});

describe("a session the user deleted", () => {
  test("session.deleted with only a sessionID marks the member stopped", async () => {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "working",
        task: "do things",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    });

    // Measured on OpenCode 2.4.3: the stream carries `{sessionID}` and no
    // `info`. Requiring an info object made this branch unreachable, so a
    // deleted worker stayed on the roster as though its chat still existed.
    await rt.handleEvent({
      type: "session.deleted",
      data: { sessionID: "ses_alpha" },
    } as never);

    expect(store.state?.members["alpha"].status).toBe("stopped");
  });
});

describe("a colony start waits for its agents", () => {
  test("a refused agent registration fails the start instead of vanishing", async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const order: string[] = [];
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
      },
      agent: {
        // `transform` answers a promise for the registration, the host's own
        // shape. A registration that settles late must finish before the
        // queen is created, or the session starts with no colony agent.
        // Rejects on the last registration, the way the host refuses one. An
        // unawaited call drops the rejection and the queen is created as if
        // the colony agents existed.
        transform: async (fn: (editor: unknown) => void) => {
          fn({
            update: (_id: string, apply: (agent: Record<string, unknown>) => void) => apply({}),
            remove: () => undefined,
          });
          order.push("agents");
          if (order.filter((step) => step === "agents").length >= 3) {
            throw new Error("transform failed");
          }
          return {};
        },
        list: async () => ({ data: [{ id: "build", mode: "primary" }] }),
      },
      session: {
        prompt: async () => undefined,
        create: async () => {
          order.push("session");
          return { id: "ses_queen", title: "Colony Queen", location: { directory: dir } };
        },
        get: async () => ({ id: "ses_queen", model: { providerID: "opencode", id: "x" } }),
      },
      worktree: { create: async () => ({ directory: dir }) },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);

    // A refused registration must fail the start, not be dropped: with the
    // await missing the queen was created with no colony agent and no error.
    await expect(rt.createQueen({ title: "Test colony" })).rejects.toThrow("transform failed");
    expect(order).not.toContain("session");
  });
});

describe("a closed colony is not something to rejoin", () => {
  async function closedColony(): Promise<{ rt: ColonyRuntime; store: ColonyStore }> {
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("First run");
    await store.mutate((state) => {
      state.status = "done";
      state.queen = { sessionID: "ses_old_queen", title: "Colony Queen" };
    });
    return { rt, store };
  }

  test("createQueen archives the finished run instead of handing back its queen", async () => {
    const { rt, store } = await closedColony();
    // It used to refuse with colony_closed, and the only way out was a button in
    // the panel: a session that asked for a colony in a project with history was
    // stuck. Now the finished run stays as the record it is, and a new one
    // starts.
    const result = await rt.createQueen({ title: "Second run" });
    expect(result.created).toBe(true);
    expect(result.sessionID).not.toBe("ses_old_queen");
    expect(store.state!.title).toBe("Second run");
    expect(store.state!.status).not.toBe("done");
  });

  test("colony_start does the same", async () => {
    const { rt, store } = await closedColony();
    const result = await rt.startFromTool("ses_new", { title: "Second run" });
    expect(JSON.stringify(result)).not.toContain("colony_closed");
    expect(store.state!.queen?.sessionID).toBe("ses_new");
  });
});

describe("a worker added from the panel is not invisible to the queen", () => {
  test("the queen is told, so she does not spawn a second one for the same task", async () => {
    const dir = await tempDir();
    const { rt, store, prompts } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });

    // Measured in the smoke repo: the panel added @doc and the queen, not
    // knowing, added @documenter; both edited src/index.ts.
    await rt.addWorker({ name: "alpha", task: "document src/index.ts", role: "worker", workspace: "share", fromPanel: true });

    const toQueen = prompts.filter((line) => line.startsWith("ses_queen"));
    expect(toQueen.length).toBeGreaterThan(0);
    expect(toQueen.join(" ")).toMatch(/added from the panel/);
    expect(toQueen.join(" ")).toMatch(/Do not spawn another worker/);
  });

  test("a worker the queen spawns herself wakes nobody", async () => {
    const dir = await tempDir();
    const { rt, store, prompts } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });

    await rt.addWorker({ name: "beta", task: "document src/clamp.ts", role: "worker", workspace: "share" });

    // Her own spawn must not cost a queen turn: she already knows.
    expect(prompts.filter((line) => line.startsWith("ses_queen"))).toEqual([]);
  });
});

describe("a report sent back for rework", () => {
  async function withReview(): Promise<{ rt: ColonyRuntime; store: ColonyStore; prompts: string[] }> {
    const dir = await tempDir();
    const h = harness(dir);
    await h.store.ensure("Test colony");
    await h.store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha",
        role: "worker",
        sessionID: "ses_alpha",
        agent: "colony-worker",
        status: "waiting",
        task: "do things",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.tasks.push({
        id: "TASK-aaaaaa",
        title: "Do things",
        description: "Do things",
        status: "review",
        owner: "alpha",
        createdBy: "queen",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        report: { outcome: "completed", summary: "done, maybe", files: [], tests: [], at: Date.now() },
        reportedAt: Date.now(),
      });
    });
    return { rt: h.rt, store: h.store, prompts: h.prompts };
  }

  test("the task goes back to doing and the worker is told why", async () => {
    const { rt, store, prompts } = await withReview();

    const task = await rt.review({ taskID: "TASK-aaaaaa", decision: "rework", note: "the edge case is missing" }, "ses_queen");

    expect(task.status).toBe("doing");
    // The worker must know, or it sits waiting on a task it thinks is done.
    const toWorker = prompts.filter((line) => line.startsWith("ses_alpha"));
    expect(toWorker.length).toBe(1);
    expect(toWorker[0]).toContain("sent back for rework");
    expect(toWorker[0]).toContain("the edge case is missing");
    expect(toWorker[0]).toContain("TASK-aaaaaa");
    // The board says it, for the user.
    const post = store.state?.board.at(-1);
    expect(post?.text).toContain("sent back");
  });

  test("rework clears the last turn so the rejected report is not read as a death", async () => {
    const { rt, store } = await withReview();
    await store.mutate((state) => {
      state.members["alpha"].lastTurnAt = Date.now();
    });

    await rt.review({ taskID: "TASK-aaaaaa", decision: "rework" }, "ses_queen");

    // The reconciliation reads "working with no turn" as a dead worker; a new
    // round must not look like one before it starts.
    expect(store.state?.members["alpha"].lastTurnAt).toBeUndefined();
  });

  test("accept closes the task and wakes nobody", async () => {
    const { rt, store, prompts } = await withReview();

    const task = await rt.review({ taskID: "TASK-aaaaaa", decision: "accept" }, "ses_queen");

    expect(task.status).toBe("done");
    expect(prompts.filter((line) => line.startsWith("ses_alpha"))).toEqual([]);
    expect(store.state?.board.at(-1)?.text).toContain("accepted");
  });

  test("a worker cannot review, and its report is not touched", async () => {
    const { rt } = await withReview();
    await expect(rt.review({ taskID: "TASK-aaaaaa", decision: "accept" }, "ses_alpha")).rejects.toThrow(/unauthorized/);
  });

  test("a retired worker is not woken by rework", async () => {
    const { rt, store, prompts } = await withReview();
    await store.mutate((state) => {
      state.members["alpha"].status = "retired";
    });

    const task = await rt.review({ taskID: "TASK-aaaaaa", decision: "rework" }, "ses_queen");

    // The task still goes back: the queen decided that, and the work is real
    // even if the worker that held it is gone.
    expect(task.status).toBe("doing");
    expect(prompts.filter((line) => line.startsWith("ses_alpha"))).toEqual([]);
  });
});

describe("a decision the user posts on the board", () => {
  test("the queen is told it is the user's instruction, not material to reinterpret", async () => {
    const dir = await tempDir();
    const { rt, store, prompts } = harness(dir);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
    });

    await rt.post({ text: "SPEC.md is authoritative: change the test to 90m." }, undefined, "panel");

    const toQueen = prompts.filter((line) => line.startsWith("ses_queen")).join("\n");
    expect(toQueen).toContain("The user posted on the colony board");
    expect(toQueen).toContain("Follow it as written");
    // The defect: the queen published a "final ruling from the user" that said
    // the opposite, and the worker obeyed the queen.
    expect(toQueen).toContain("Do not restate it as a ruling of your own");
    // The text itself must survive untouched: altering it is the same failure.
    expect(toQueen).toContain("SPEC.md is authoritative: change the test to 90m.");
  });
});

describe("accepting a report tells the queen it is over", () => {
  /** A queen, a worker and a task sitting in review, ready to be accepted. */
  const setup = async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const prompts: string[] = [];
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => data.set(key, value),
      },
      session: {
        prompt: async (input: { sessionID: string; text: string }) => {
          prompts.push(`${input.sessionID}: ${input.text}`);
        },
        context: async () => [],
        get: async (input: { sessionID: string }) => ({ id: input.sessionID, title: input.sessionID, activity: "idle", time: { idle: 1 } }),
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
    await store.ensure("Test colony");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha", role: "worker", sessionID: "ses_alpha", agent: "colony-worker",
        status: "waiting", taskID: "TASK-a1b2c3", createdAt: Date.now(), updatedAt: Date.now(),
      };
      state.tasks.push({
        id: "TASK-a1b2c3", title: "measure", description: "measure", status: "review", owner: "alpha",
        createdBy: "queen", createdAt: Date.now(), updatedAt: Date.now(), reportedAt: Date.now(),
        report: { outcome: "completed", summary: "Done.", files: [], tests: [], at: Date.now() },
      });
    });
    return { rt, store, prompts };
  };

  test("accept wakes her, because nothing else told her the decision landed", async () => {
    const { rt, store, prompts } = await setup();
    const task = await rt.review({ taskID: "TASK-a1b2c3", decision: "accept" }, "ses_queen");
    expect(task.status).toBe("done");
    // Measured in a remote colony: the board read done while the queen still
    // described the work as in progress, because the only wake was the one sent
    // when the task ARRIVED in review.
    expect(prompts.some((line) => line.startsWith("ses_queen:") && line.includes("TASK-a1b2c3"))).toBe(true);
    expect(prompts.some((line) => line.includes("accepted"))).toBe(true);
  });

  test("rework still wakes the owner instead of the queen with a 'done' message", async () => {
    const { rt, prompts } = await setup();
    await rt.review({ taskID: "TASK-a1b2c3", decision: "rework" }, "ses_queen");
    expect(prompts.some((line) => line.startsWith("ses_alpha:") && line.includes("rework"))).toBe(true);
    expect(prompts.some((line) => line.includes("accepted"))).toBe(false);
  });
});

describe("a closed colony stays closed when the run ends late", () => {
  /** A colony closed with one worker that still has a turn in flight. */
  const closed = async () => {
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const prompts: string[] = [];
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => void data.set(key, value),
      },
      session: {
        prompt: async (input: { sessionID: string; text: string }) => { prompts.push(`${input.sessionID}: ${input.text}`); },
        synthetic: async (input: { sessionID: string; text: string }) => { prompts.push(`${input.sessionID}: ${input.text}`); },
        context: async () => [],
        get: async (input: { sessionID: string }) => ({ id: input.sessionID, title: input.sessionID, activity: "idle", time: { idle: 1 } }),
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
    await store.ensure("Closed");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members["alpha"] = {
        name: "alpha", role: "worker", sessionID: "ses_alpha", agent: "colony-worker",
        status: "waiting", createdAt: Date.now(), updatedAt: Date.now(),
      };
      state.status = "done";
    });
    return { rt, store, prompts };
  };

  test("a turn that ends after the close does not put the worker back to working", async () => {
    // Measured: the colony read done and its roster said a worker was digging,
    // with nothing left to close it again. The report called it a late
    // notification reopening a finished run.
    const { rt, store } = await closed();
    await rt.handleEvent({ type: "session.execution.started", properties: { sessionID: "ses_alpha" } } as never);
    expect(store.state!.members.alpha.status).toBe("waiting");
    expect(store.state!.status).toBe("done");
  });

  test("a late notice never wakes the queen of a finished run", async () => {
    const { rt, store, prompts } = await closed();
    await rt.handleEvent({ type: "session.execution.succeeded", properties: { sessionID: "ses_alpha" } } as never);
    await rt.message({ to: "queen", text: "keep going" }).catch(() => null);
    expect(prompts).toEqual([]);
    expect(store.state!.status).toBe("done");
  });
});

describe("closing a colony stops the queen too", () => {
  test("her turn is interrupted, and her session is not archived", async () => {
    // finish() interrupted every worker and left the queen running: her session
    // is the user's own, so it is neither archived nor retired, and a turn in
    // flight kept writing into a colony that had already closed.
    const dir = await tempDir();
    const data = new Map<string, unknown>();
    const interrupted: string[] = [];
    const archived: string[] = [];
    const ctx = {
      storage: {
        get: async (key: string) => data.get(key),
        set: async (key: string, value: unknown) => void data.set(key, value),
      },
      session: {
        prompt: async () => {},
        synthetic: async () => {},
        context: async () => [],
        get: async (input: { sessionID: string }) => ({ id: input.sessionID, title: input.sessionID, activity: "idle", time: { idle: 1 } }),
        interrupt: async (input: { sessionID: string }) => { interrupted.push(input.sessionID); },
        update: async (input: { sessionID: string; archived?: boolean }) => { if (input.archived) archived.push(input.sessionID); },
        switchAgent: async () => {},
      },
      model: { list: async () => [] },
      permission: { hook: async () => undefined, assert: async () => undefined },
    } as unknown as PluginContext;
    const store = new ColonyStore(ctx, "project-1", dir);
    const rt = new ColonyRuntime(ctx, store, true);
    await store.ensure("Closing");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen", previousAgent: "build" };
      state.members["alpha"] = {
        name: "alpha", role: "worker", sessionID: "ses_alpha", agent: "colony-worker",
        status: "working", createdAt: Date.now(), updatedAt: Date.now(),
      };
    });
    await rt.finish({ summary: "done", userInitiated: true, force: true });
    expect(interrupted).toContain("ses_alpha");
    expect(interrupted).toContain("ses_queen");
    // The user keeps their session; only the workers are archived.
    expect(archived).toContain("ses_alpha");
    expect(archived).not.toContain("ses_queen");
  });
});

describe("a turn that ends without a report is told, not left silent", () => {
  async function workerWithoutReport(): Promise<{ rt: ColonyRuntime; store: ColonyStore; prompts: string[] }> {
    const dir = await tempDir();
    const { rt, store, prompts } = harness(dir);
    await store.ensure("Silence");
    await store.mutate((state) => {
      state.queen = { sessionID: "ses_queen", title: "Colony Queen" };
      state.members.verifier = {
        name: "verifier",
        role: "verifier",
        sessionID: "ses_verifier",
        parentID: "ses_queen",
        worktree: dir,
        agent: "colony-worker",
        color: "#7bc96f",
        task: "verify everything",
        taskID: "TASK-000001",
        status: "working",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.tasks.push({
        id: "TASK-000001",
        title: "verify everything",
        description: "verify everything",
        status: "doing",
        owner: "verifier",
        createdBy: "queen",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    });
    return { rt, store, prompts };
  }

  test("the task closes with a reason and the queen hears about it", async () => {
    // Measured on a real verifier: it ran to the step cap, its forced final
    // message was empty, no execution.* event arrived, and its task stayed
    // "doing" for good while the colony waited for a report nobody sent.
    const { rt, store, prompts } = await workerWithoutReport();
    await rt.turnEnd({ sessionID: "ses_verifier", summary: "" });
    const task = store.state?.tasks.find((item) => item.id === "TASK-000001");
    expect(task?.status).not.toBe("doing");
    expect(task?.status).toBe("cancelled");
    expect(task?.reviewNote).toContain("without a report");
    expect(prompts.join("\n")).toMatch(/ended with no report/);
    expect(store.state?.board.some((post) => post.kind === "system" && post.text.includes("[no-report]"))).toBe(true);
  });

  test("an interruption the host reports is not treated as a silent finish", async () => {
    // `finish` interrupts the workers itself. That turn ends without a report by
    // design and must not wake the queen about a colony that is closing.
    const { rt, store, prompts } = await workerWithoutReport();
    await rt.handleEvent({ type: "session.execution.interrupted", properties: { sessionID: "ses_verifier" } } as never);
    const task = store.state?.tasks.find((item) => item.id === "TASK-000001");
    expect(task?.status).toBe("doing");
    expect(prompts.join("\n")).not.toMatch(/ended with no report/);
  });
});


describe("the real start path measures the colony's own spend", () => {
  test("binding a queen from a session records her starting totals", async () => {
    // `createQueen` recorded a baseline but `startFromTool` did not, and that is
    // the path every colony started from a chat takes. Measured on a real run:
    // usageBase held only the worker's session, so the queen's lifetime cost
    // ($3.71, the chat's own history) was read as the colony's spend.
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await rt.startFromTool("ses_queen_chat", { title: "From a chat" });
    expect(store.state?.queen?.sessionID).toBe("ses_queen_chat");
    expect(store.state?.usageBase?.["ses_queen_chat"]).toBeDefined();
  });
});

describe("a worktree fallback says why", () => {
  test("a folder outside git is named, not left as a refusal with no reason", async () => {
    const dir = await tempDir();
    expect(await worktreeRefusalReason(dir)).toContain("not a git repository");
  });

  test("a git repository has no such reason", async () => {
    const dir = await tempDir();
    execFileSync("git", ["init", "-q", dir]);
    expect(await worktreeRefusalReason(dir)).toBeNull();
  });

  test("the spawn post carries the reason", async () => {
    // Measured on a real colony: five workers shared one checkout and the board
    // said "the host refused, no reason given". The project folder was not a
    // git repository, which is the fact the reader needed.
    const dir = await tempDir();
    const { rt, store } = harness(dir);
    await store.ensure("No repo");
    await store.mutate((state) => { state.queen = { sessionID: "ses_queen", title: "Q" }; });
    await rt.addWorker({ name: "alpha", task: "measure", role: "worker", workspace: "branch" });
    const post = store.state?.board.find((item) => item.text.includes("[spawn]"));
    expect(post?.text).toContain("is not a git repository");
    expect(post?.text).not.toContain("no reason given");
  });
});
