import type { ColonyRuntime } from "./runtime.ts";
import type { PluginContext } from "./types.ts";

/**
 * The host's idle hook is the one turn-end signal that survives a turn cut
 * short.
 *
 * Measured on a real verifier: it ran to its step cap, the host forced a
 * text-only answer that came back empty, and no `session.execution.*` event
 * reached the plugin. The member was left `waiting` with its task `doing` and
 * nobody was told. The host documents `experimental.idle` and uses it itself;
 * OpenChamber's own swarm extension relies on it for the same reason.
 *
 * It must never fail the turn it observes: a hook that throws fails the
 * execution. Every error is contained here.
 */
export async function registerIdleHook(ctx: PluginContext, runtime: ColonyRuntime): Promise<void> {
  try {
    await ctx.session.hook("experimental.idle", async (event) => {
      try {
        const input = event as { sessionID?: string } | null;
        if (!input || typeof input.sessionID !== "string" || !input.sessionID) return;
        await runtime.turnEnd({ sessionID: input.sessionID });
      } catch (error) {
        console.error("[colony] idle hook failed", error);
      }
    });
  } catch (error) {
    // An older host without the hook must not stop the extension from loading.
    console.error("[colony] could not register the idle hook", error);
  }
}
