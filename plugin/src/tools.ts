import type { PluginContext, ToolHookEvent, ToolSpec } from "./types.ts";
import type { ColonyRuntime } from "./runtime.ts";
import { isLiveColony } from "./store.ts";
import { shellCommand, writesFiles } from "./queen-shell.ts";

const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const string = (description: string, maxLength = 8_000) => ({
  type: "string",
  description,
  maxLength,
});

const unbound = (name: string) => async () => {
  throw new Error(`${name} is not bound to a colony runtime.`);
};

/** Every tool this extension registers, in registration order. */
const tools: ToolSpec[] = [
  {
    name: "colony_start",
    description:
      "Start (or bind) the colony in this project. Call once as the queen before spawning workers. Optionally set the goal.",
    input: object({ title: string("Short colony title", 80), goal: string("What the colony must achieve", 2_000) }),
    execute: unbound("colony_start"),
  },
  {
    name: "colony_add",
    description:
      "Create a worker session in its own git worktree (or the shared checkout) and give it a task. Queen only.",
    input: object(
      {
        name: string("Kebab-case worker name, e.g. parser", 24),
        task: string("The worker's task and acceptance criteria", 8_000),
        role: { type: "string", enum: ["worker", "verifier", "monitor"], description: "Defaults to worker" },
        model: string("Optional provider/model, optionally #variant", 200),
        workspace: { type: "string", enum: ["branch", "share", "inherit"], description: "branch (default) creates a worktree; share/inherit use the queen's checkout" },
      },
      ["name", "task"],
    ),
    execute: unbound("colony_add"),
  },
  {
    name: "colony_spawn",
    description: "Alias for colony_add. Queen only.",
    input: object(
      {
        name: string("Kebab-case worker name", 24),
        task: string("The worker's task", 8_000),
        role: { type: "string", enum: ["worker", "verifier", "monitor"] },
        model: string("Optional provider/model", 200),
        workspace: { type: "string", enum: ["branch", "share", "inherit"] },
      },
      ["name", "task"],
    ),
    execute: unbound("colony_spawn"),
  },
  {
    name: "colony_post",
    description:
      "Post to the shared colony board. @name mentions wake that worker; @all wakes every active worker. Workers report here.",
    input: object(
      {
        text: string("The post; keep it short and specific", 4_000),
        to: string("Optional comma/space separated @names", 200),
        wake: { type: "boolean", description: "Wake mentioned workers (default true)" },
      },
      ["text"],
    ),
    execute: unbound("colony_post"),
  },
  {
    name: "colony_read",
    description: "Read the board, roster and plan. Use since to fetch only newer posts.",
    input: object({
      since: { type: "number", description: "Only posts with seq greater than this" },
      limit: { type: "number", description: "Max posts (1-200, default 50)" },
    }),
    execute: unbound("colony_read"),
  },
  {
    name: "colony_wait",
    description:
      "Wait for a worker to become idle/failed/retired, or for a new board post. Queen only. Blocks up to 120s.",
    input: object({
      member: string("Worker name; omit to wait for any new post", 32),
      timeoutMs: { type: "number", description: "Timeout 1000-120000 ms (default 60000)" },
      since: { type: "number", description: "Board seq baseline" },
    }),
    execute: unbound("colony_wait"),
  },
  {
    name: "colony_status",
    description: "Return the colony status: queen, counts, roster and the last posts.",
    input: object({}),
    execute: unbound("colony_status"),
  },
  {
    name: "colony_model",
    description: "Switch a worker's model without losing its context. Queen only.",
    input: object(
      {
        member: string("Worker name", 32),
        model: string("provider/model, optionally #variant", 200),
      },
      ["member", "model"],
    ),
    execute: unbound("colony_model"),
  },
  {
    name: "colony_retire",
    description: "Archive a worker and mark it retired. Queen only.",
    input: object(
      {
        member: string("Worker name", 32),
        removeWorktree: { type: "boolean", description: "Also remove the registered worktree (default false)" },
      },
      ["member"],
    ),
    execute: unbound("colony_retire"),
  },
  {
    name: "colony_report",
    description:
      "Report the result of your assigned task. Moves it to review with a structured outcome, summary, changed files and tests. Workers call it; the queen can report on its own task.",
    input: object(
      {
        taskID: string("Task id, e.g. TASK-1a2b3c", 40),
        outcome: { type: "string", enum: ["completed", "partial", "blocked"], description: "Result of this attempt" },
        summary: string("What changed and how to verify it", 4_000),
        files: { type: "array", description: "Modified files", items: { type: "string", maxLength: 500 } },
        tests: {
          type: "array",
          description: "Checks run",
          items: object(
            {
              name: string("Check name", 200),
              result: { type: "string", enum: ["passed", "failed", "not_run"] },
            },
            ["name"],
          ),
        },
      },
      ["taskID", "outcome", "summary"],
    ),
    execute: unbound("colony_report"),
  },
  {
    name: "colony_review",
    description: "Accept a task in review or send it back for rework. Queen only.",
    input: object(
      {
        taskID: string("Task id", 40),
        decision: { type: "string", enum: ["accept", "rework"] },
        note: string("Why, and what to change on rework", 1_000),
      },
      ["taskID", "decision"],
    ),
    execute: unbound("colony_review"),
  },
  {
    name: "colony_advise",
    description:
      "Ask the configured decision model whether a worker's report satisfies its task. Advisory only: it returns a score, a verdict and a reason, and you decide. Queen only. Reads the report from the task ledger unless you pass one.",
    input: object(
      {
        taskID: string("Task id, e.g. TASK-1a2b3c", 40),
        summary: string("The report to judge; defaults to the one on the task", 2_000),
      },
      ["taskID"],
    ),
    execute: unbound("colony_advise"),
  },
  {
    name: "colony_models",
    description:
      "Read or set the colony's model defaults. Without arguments it returns the saved queen/worker models. Queen only when setting; anyone can read.",
    input: object({
      queen: string("Queen model ref: provider/model, optionally #low|#medium|#high", 200),
      worker: string("Worker model ref: provider/model, optionally #effort", 200),
      rotation: { type: "array", description: "Worker models in rotation order", items: { type: "string", maxLength: 200 } },
    }),
    execute: unbound("colony_models"),
  },
  {
    name: "colony_tasks",
    description: "List the colony tasks, optionally filtered by status or owner.",
    input: object({
      status: { type: "string", enum: ["todo", "doing", "review", "done", "cancelled"] },
      owner: string("Worker name", 32),
    }),
    execute: unbound("colony_tasks"),
  },
  {
    name: "colony_plan",
    description:
      "Write or update the colony plan. Call it when workers are added, work moves, or the goal changes — never to report status: that comes from colony_tasks and the board. Queen only.",
    input: object({
      goal: string("Plan goal", 2_000),
      title: string("Four to eight words for the Overview header", 120),
      line: string("At most twelve words under the title", 200),
      threads: {
        type: "array",
        description: "One to six groups by the outcome they deliver, never by agent",
        items: object(
          {
            id: string("Thread id", 40),
            title: string("Short outcome, e.g. Split pane cards", 120),
            goal: string("What this group delivers", 400),
            tasks: { type: "array", description: "Worker names in this group", items: { type: "string", maxLength: 32 } },
          },
          ["title"],
        ),
      },
      steps: {
        type: "array",
        description: "Plan steps",
        items: object(
          {
            id: string("Step id", 40),
            title: string("Step title", 200),
            status: { type: "string", enum: ["todo", "doing", "done", "blocked"] },
            owner: string("Optional @name", 40),
          },
          ["title"],
        ),
      },
    }),
    execute: unbound("colony_plan"),
  },
  {
    name: "colony_finish",
    description:
      "Close the colony: archive active workers, mark it done and post the summary. Refuses while tasks are open unless force is true. Queen only.",
    input: object({
      summary: string("Final summary", 2_000),
      force: { type: "boolean", description: "Close even if tasks are still open; they are cancelled" },
    }),
    execute: unbound("colony_finish"),
  },
  {
    name: "colony_reset",
    description:
      "Start over in this project: archive the finished run so a new colony can begin. The old run stays on disk as history. Not needed before colony_start, which does this itself when the last colony is closed. Queen only.",
    input: object({}),
    execute: unbound("colony_reset"),
  },
  {
    name: "colony_message",
    description: "Send a direct message to the queen or a worker. Queen only.",
    input: object(
      {
        to: string("queen or worker name", 32),
        text: string("Message", 8_000),
      },
      ["to", "text"],
    ),
    execute: unbound("colony_message"),
  },
];

/** The names `tools` registers, for the registry test. */
export const TOOL_NAMES: readonly string[] = tools.map((tool) => tool.name);

export async function registerTools(ctx: PluginContext, runtime: ColonyRuntime): Promise<void> {
  // `transform` answers a promise for the registration, the host's own shape.
  // Dropping it hid a rejected registration and left the colony tools absent
  // with no error anywhere.
  await ctx.tool.transform((editor) => {
    for (const legacy of LEGACY_TOOLS) {
      try { editor.remove(legacy); } catch { /* already gone */ }
    }
    const existing = new Set((editor.list?.() ?? []).map((tool) => tool.name));
    for (const spec of tools) {
      const bound: ToolSpec = {
        ...spec,
        execute: (input, context) => runtime.tool(spec.name, input, context),
      };
      try {
        if (existing.has(spec.name)) {
          editor.update(spec.name, (tool) => {
            Object.assign(tool, bound);
          });
        } else {
          editor.add(bound);
        }
      } catch (error) {
        console.error(`[colony] could not register tool ${spec.name}`, error);
      }
    }
  });
}
/**
 * Tools a previous release registered under another name.
 *
 * Only names that no longer exist. `colony_report`, `colony_review` and
 * `colony_tasks` were listed here during the rename from `swarm_*` even though
 * they kept their name and are live tools: they were removed and re-added by
 * the two loops in `registerTools`, so the order carried their existence. A
 * test pins the registry instead of the order.
 */
const LEGACY_TOOLS = [
  "swarm_start",
  "swarm_add",
  "swarm_spawn",
  "swarm_post",
  "swarm_read",
  "swarm_wait",
  "swarm_status",
  "swarm_model",
  "swarm_retire",
  "swarm_plan",
  "swarm_finish",
  "swarm_message",
];

const QUEEN_ONLY = new Set([
  "colony_add",
  "colony_spawn",
  "colony_wait",
  "colony_model",
  "colony_retire",
  "colony_plan",
  "colony_finish",
  "colony_reset",
  "colony_review",
  "colony_message",
]);

const QUEEN_BLOCKED = new Set(["edit", "write", "patch", "multiedit"]);
/** Asking the user belongs to the session they are reading: never a worker. */
const WORKER_BLOCKED = new Set(["question", "ask"]);

export function registerGates(ctx: PluginContext, runtime: ColonyRuntime): void {
  // `hook` returns a promise (OpenCode's own `Hooks` type). Without handling it,
  // a failure to register is an unhandled rejection and every gate silently does
  // not exist: the queen edits files and workers ask the user, with no error.
  void ctx.tool
    .hook("execute.before", async (event: ToolHookEvent) => {
    const tool = typeof event.tool === "string" ? event.tool : typeof event.name === "string" ? event.name : "";
    if (!tool) return;
    const sessionID = event.sessionID ?? event.info?.sessionID;
    if (!sessionID) return;
    const isColonyTool = tool.startsWith("colony_");
    const isEdit = QUEEN_BLOCKED.has(tool);
    const isQuestion = WORKER_BLOCKED.has(tool);
    // The queen keeps shell so she can verify. What shell must not become is a
    // way around the one rule she has: she does not author changes. This is a
    // guard against the obvious write commands, not a sandbox: a shell can
    // always be abused, and the honest limit is that it is checked, not solved.
    const command = shellCommand(event);
    if (!isColonyTool && !isEdit && !isQuestion && !command) return;

    await runtime.store.reload();
    const state = runtime.store.state;
    if (!state) {
      // No colony yet: only a colony tool is out of place. Edits in this
      // project belong to the user's own session and must never be blocked.
      if (isColonyTool && tool !== "colony_start") {
        throw new Error("No active colony. The queen must call colony_start first.");
      }
      return;
    }
    const role = runtime.store.roleOf(state, sessionID);
    // A closed colony is history: all its sessions are the user's again. The
    // queen may edit (blocking that trapped it for good, because colony_start
    // refuses to rebind a session that is still its queen), and a former
    // worker that runs again is a plain session, not a child nobody reads.
    // The colony_* tools keep their own answer below.
    if (!isLiveColony(state) && !isColonyTool) return;
    if (isQuestion && role !== "queen" && role !== null) {
      // A question in a child session has no reader: it would wait forever.
      // The worker reports blocked instead and the queen asks in chat.
      throw new Error("Workers cannot ask the user. Report outcome \"blocked\" with the question in the summary; the queen asks in the active session.");
    }
    if (tool === "colony_start" && role !== "queen" && role !== null) {
      throw new Error("Only the queen can start a colony.");
    }
    if (isEdit && role === "queen") {
      throw new Error("The queen coordinates; delegate edits to a worker.");
    }
    if (command && role === "queen" && writesFiles(command)) {
      throw new Error(
        "That shell command writes files, and the queen does not author changes. Give the exact command to the worker that owns the task.",
      );
    }
      if (QUEEN_ONLY.has(tool) && role !== "queen") {
        throw new Error(`${tool} is queen-only. Post to the board and let the queen decide.`);
      }
    })
    .catch((error: unknown) => {
      console.error("[colony] could not register the tool gates", error);
    });
}
