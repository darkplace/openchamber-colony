import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import type { PluginContext } from "./types.ts";
import { QUEEN_PERMISSIONS, QUEEN_SYSTEM, WORKER_PERMISSIONS, ensureAgents } from "./agents.ts";

function effectFor(rules: typeof QUEEN_PERMISSIONS, action: string): string | undefined {
  // Last match wins: that is how the host merges a permission list.
  let effect: string | undefined;
  for (const rule of rules) {
    if (rule.action === "*" || rule.action === action) effect = rule.effect;
  }
  return effect;
}

describe("who may talk to the user", () => {
  test("the queen may ask; it runs in the session the user reads", () => {
    expect(effectFor(QUEEN_PERMISSIONS, "question")).toBe("allow");
  });

  test("a worker may not ask: its child session has no reader", () => {
    expect(effectFor(WORKER_PERMISSIONS, "question")).toBe("deny");
  });

  test("the queen cannot edit, but she can run a shell", () => {
    // She verifies before she accepts: git log, the suite, a page. What she does
    // not do is author the change, which is the whole division of labour.
    expect(effectFor(QUEEN_PERMISSIONS, "edit")).toBe("deny");
    expect(effectFor(QUEEN_PERMISSIONS, "shell")).toBe("allow");
  });

  test("a worker still owns edits", () => {
    expect(effectFor(WORKER_PERMISSIONS, "edit")).toBe("allow");
  });

  test("only real actions are used; the host has no 'ask' or 'bash'", () => {
    for (const rule of [...QUEEN_PERMISSIONS, ...WORKER_PERMISSIONS]) {
      expect(["*", "edit", "shell", "external_directory", "question", "read", "webfetch", "websearch", "subagent", "skill"]).toContain(rule.action);
    }
  });
});

describe("the queen keeps shell and the web, and loses only edit", () => {
  test("a coordinator who cannot check a claim is trusting a summary", () => {
    // Decision from docs/16-queen-binding.md: the queen keeps bash and
    // websearch so she can verify before she accepts. The previous version of
    // this file asserted the opposite, which made her deny what she needs.
    const shell = QUEEN_PERMISSIONS.find((rule) => rule.action === "shell" && rule.resource === "*");
    expect(shell?.effect).toBe("allow");
    for (const action of ["webfetch", "websearch"]) {
      const rule = QUEEN_PERMISSIONS.find((item) => item.action === action && item.resource === "*");
      expect(rule?.effect).toBe("allow");
    }
    // The one thing she does not do: author the change.
    const edit = QUEEN_PERMISSIONS.find((rule) => rule.action === "edit" && rule.resource === "**");
    expect(edit?.effect).toBe("deny");
  });

  test("the prompt tells her to verify, not that she cannot", () => {
    expect(QUEEN_SYSTEM).toMatch(/you do have shell and the web/i);
    expect(QUEEN_SYSTEM).toMatch(/Never accept a report you can verify/i);
    expect(QUEEN_SYSTEM).toMatch(/git log/);
    // And it still says changing files is a worker's job.
    expect(QUEEN_SYSTEM).toMatch(/Do not edit files/i);
  });

  test("the same allow reaches the agent the host actually applies", () => {
    // QUEEN_PERMISSIONS is the export; the transform merges its own list into
    // the agent. Both must agree or the export is decoration.
    const source = fs.readFileSync(path.join(import.meta.dir, "agents.ts"), "utf8");
    const transform = source.slice(source.indexOf("await updateAgent(ctx, QUEEN_AGENT"));
    expect(transform).toContain('{ action: "shell", resource: "*", effect: "allow" }');
    expect(transform).toContain('{ action: "websearch", resource: "*", effect: "allow" }');
  });
});

function harness(): { ctx: PluginContext; agents: Record<string, Record<string, unknown>> } {
  const agents: Record<string, Record<string, unknown>> = {
    "colony-queen": { name: "Colony Queen", steps: 32 },
    "colony-worker": { name: "Colony Worker", steps: 48 },
  };
  const ctx = {
    agent: {
      transform: async (fn: (editor: unknown) => void) => {
        fn({
          update: (id: string, apply: (agent: Record<string, unknown>) => void) => {
            apply(agents[id] ?? {});
          },
          remove: () => undefined,
        });
      },
    },
  } as unknown as PluginContext;
  return { ctx, agents };
}

describe("no colony agent carries a step cap", () => {
  test("a cap written by an older version is removed when the extension loads", async () => {
    // The cap was ours, not the host's. Measured on a real verifier: 48 steps
    // cut it after it had verified everything, the host forced a text-only
    // answer that came back empty, and its task was left with no report. The
    // host stops a turn when the model stops calling tools; it needs no cap
    // from us. Deleting the key matters because an already-loaded agent keeps
    // whatever the previous version set.
    const { ctx, agents } = harness();
    await ensureAgents(ctx);
    expect("steps" in (agents["colony-queen"] ?? {})).toBe(false);
    expect("steps" in (agents["colony-worker"] ?? {})).toBe(false);
  });
});
