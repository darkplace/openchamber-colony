import type { PluginContext } from "./types.ts";
import type { ColonyRuntime } from "./runtime.ts";

/**
 * The prompt hook: the one thing a model must be told before it reads a
 * message.
 *
 * A colony only exists once the queen calls colony_start, and a bound session
 * keeps the build agent until that happens. A model that reads "create a
 * colony" and starts investigating burns the first turns before the colony
 * exists, so a hint rides the turn that asks for one.
 *
 * The colony's language is not here. It is a standing rule, and standing rules
 * belong in the instructions the host gives every session from its system
 * prompt (`contributes.instructions`); the service writes it there. Appending
 * it to each prompt made it ride every turn of every session in the project,
 * cost tokens each time, and kept appearing after the colony closed.
 */
/**
 * A request to start a colony, not a mention of one.
 *
 * The first version ended with a bare `|\bcolony\b`, so every sentence that
 * named the project ("the Colony tools are broken", a complaint about Colony)
 * read as a request to start one. A creation verb has to be near the noun, and
 * a bare purpose word has to introduce work ("colony to review X"), never the
 * everyday "Colony de esto".
 */
export const COLONY_INTENT = new RegExp(
  [
    String.raw`\b(?:crea|crear|criad|monta|montar|lanza|lanzar|start|create|launch|spin\s*up)\b[^.!?\n]{0,40}\b(?:colonia|colony)\b`,
    String.raw`\b(?:colonia|colony)\b\s+(?:para|to|for|that)\b`,
  ].join("|"),
  "i",
);

const START_HINT =
  "This user is asking for a colony. Call colony_start before anything else: " +
  "it binds this session as the queen and switches it to the colony-queen agent. " +
  "Do not research, read files or search the web first; that work belongs to a worker. " +
  "If a colony already exists in this project, call colony_status instead of starting a second one.";

export function registerPromptReminder(ctx: PluginContext, runtime: ColonyRuntime): void {
  // The hook call returns a promise, and the official type says so. Calling it
  // without handling the result left a rejection uncaught: the reminder was
  // never registered and nothing said why.
  void ctx.session
    .hook("prompt", (event) => {
      const prompt = (event as { prompt?: { text?: string } } | undefined)?.prompt;
      if (!prompt) return;
      const text = prompt.text;
      if (typeof text !== "string" || !text.trim()) return;

      // A closed colony is history. Asking to start a second one while the
      // first still exists is the mistake this guard prevents, and it does not
      // apply once the first one is done.
      if (COLONY_INTENT.test(text) && !runtime.knownColony()) {
        prompt.text = `${text}\n\n[Colony: ${START_HINT}]`;
      }
    })
    .catch((error: unknown) => {
      console.error("[colony] could not register the prompt reminder", error);
    });
}
