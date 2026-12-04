import { describe, expect, test } from "bun:test";
import { registerTools, TOOL_NAMES } from "./tools.ts";
import type { PluginContext } from "./types.ts";

/**
 * The registry is built by two loops: one removes names a previous release used,
 * one adds the current tools. A live tool whose name sat in the removal list
 * existed only because the removal ran first, which is not a contract.
 */
function harness(): { added: string[]; removed: string[]; registered: Promise<unknown> } {
  const added: string[] = [];
  const removed: string[] = [];
  const ctx = {
    tool: {
      // The host's own shape: `transform` answers a promise for the
      // registration. A stub that ran the callback and returned nothing made
      // a dropped await look correct.
      transform: (fn: (editor: unknown) => void) => {
        fn({
          remove: (name: string) => removed.push(name),
          list: () => [],
          add: (tool: { name: string }) => added.push(tool.name),
          update: () => undefined,
          namespace: () => undefined,
        });
        return Promise.resolve({});
      },
      hook: () => Promise.resolve({}),
    },
  } as unknown as PluginContext;
  const registered = registerTools(ctx, {} as never);
  return { added, removed, registered };
}

describe("the colony tools are registered and never removed", () => {
  test("every tool the colony exposes is added", async () => {
    const { added, registered } = harness();
    await registered;
    expect([...added].sort()).toEqual([...TOOL_NAMES].sort());
  });

  test("no live tool name is also a legacy name", async () => {
    // This is the defect: report, review and tasks were in both lists.
    const { removed, registered } = harness();
    await registered;
    const clash = removed.filter((name) => (TOOL_NAMES as readonly string[]).includes(name));
    expect(clash).toEqual([]);
  });

  test("a rejected registration reaches the caller instead of vanishing", async () => {
    // `transform` answers a promise. When the host refuses the registration,
    // dropping it left the colony tools missing with nothing in the log.
    const ctx = {
      tool: {
        transform: () => Promise.reject(new Error("transform failed")),
        hook: () => Promise.resolve({}),
      },
    } as unknown as PluginContext;
    await expect(registerTools(ctx, {} as never)).rejects.toThrow("transform failed");
  });
});
