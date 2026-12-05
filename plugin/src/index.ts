import path from "node:path";

import { ensureAgents } from "./agents.ts";
import { startBridge } from "./bridge.ts";
import { registerPermissionGate } from "./permissions.ts";
import { registerIdleHook } from "./idle.ts";
import { registerPromptReminder } from "./reminder.ts";
import { ColonyRuntime } from "./runtime.ts";
import { ColonyStore } from "./store.ts";
import { registerGates, registerTools } from "./tools.ts";
import type { PluginContext } from "./types.ts";

/**
 * OpenCode plugin entry. OpenChamber copies this folder into its managed
 * OpenCode config while the extension is enabled.
 *
 * setup runs once per location (canonical checkout and every worktree), in the
 * same process. Tools are per location, so every location registers them.
 * Only the canonical location owns the loopback bridge and the event stream.
 */
export default {
  id: "openchamber-colony",
  async setup(ctx: PluginContext): Promise<void> {
    const canonical = path.resolve(ctx.location.directory) === path.resolve(ctx.location.project.canonical);
    await ensureAgents(ctx);
    await registerPermissionGate(ctx);

    const store = new ColonyStore(ctx, ctx.location.project.id, ctx.location.project.canonical);
    await store.init();
    const runtime = new ColonyRuntime(ctx, store, canonical);
    await registerTools(ctx, runtime);
    await registerGates(ctx, runtime);
    registerPromptReminder(ctx, runtime);
    await registerIdleHook(ctx, runtime);
    // Load the project's language before the first turn can ask for it.
    void runtime.refreshLanguage();

    if (canonical) {
      const bridge = await startBridge(ctx, runtime, store);
      console.log(`[colony] bridge ready on 127.0.0.1:${bridge.port} for ${ctx.location.project.id}`);
    } else {
      console.log(`[colony] worker location ready: ${ctx.location.directory}`);
    }
  },
};
