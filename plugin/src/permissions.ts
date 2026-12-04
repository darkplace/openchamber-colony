import type { PermissionAPI, PluginContext } from "./types.ts";

/**
 * Sensitive colony operations. `colony_finish` closes the run and archives
 * every worker; `colony_reset` drops the active run. Both ask the user through
 * OpenCode's native permission prompt. Routine work (add, post, task updates)
 * never prompts.
 */
export const SENSITIVE_ACTIONS = new Set(["colony.finish", "colony.reset"]);

export type SensitiveAction = "colony.finish" | "colony.reset";

let hookReady = false;

export function permissionGateReady(): boolean {
  return hookReady;
}

export async function registerPermissionGate(ctx: PluginContext): Promise<void> {
  const permission = ctx.permission;
  if (!permission?.hook) return;
  try {
    // The hook runs for every permission evaluation. Only colony's own
    // sensitive actions are rewritten; an explicit deny stays final.
    await permission.hook("evaluate", (event) => {
      if (!SENSITIVE_ACTIONS.has(event.action)) return;
      if (event.effect === "deny") return;
      event.effect = "ask";
      event.message =
        event.action === "colony.finish"
          ? "Colony will archive its workers and close the run."
          : "Colony will archive its workers and delete the active run.";
    });
    hookReady = true;
  } catch (error) {
    console.error("[colony] could not register the permission gate", error);
  }
}

export type AuthorizeInput = {
  sessionID: string;
  action: SensitiveAction;
  resources: string[];
  metadata?: Record<string, unknown>;
};

/**
 * Ask before a sensitive operation. Fails closed: if the host has no
 * permission API, the caller must not mutate anything.
 */
export async function authorize(ctx: PluginContext, input: AuthorizeInput): Promise<void> {
  const permission = ctx.permission as PermissionAPI | undefined;
  if (!permission || typeof permission.assert !== "function") {
    throw new Error("Native permission approval is unavailable; no changes were made.");
  }
  if (!hookReady) {
    // The hook is what turns the assert into a visible prompt. Without it the
    // host could resolve silently, so fail closed instead of guessing.
    throw new Error("The permission gate is not registered; no changes were made.");
  }
  const resources = input.resources.filter(Boolean).slice(0, 20).map((item) => item.slice(0, 400));
  await permission.assert({
    action: input.action,
    sessionID: input.sessionID,
    resources: resources.length > 0 ? resources : [input.action],
    ...(input.metadata ? { metadata: input.metadata } : {}),
  });
}
