import { languageInstruction } from "./language.ts";

/**
 * The language an agent must write in, as host instructions rather than prompt
 * text.
 *
 * The host keeps extension instructions in `guest-instructions.json` and gives
 * them to a session from its system prompt, under "From the extension Colony:".
 * That is where a standing rule belongs. An earlier version appended the same
 * sentence to every prompt through the `prompt` hook, so it rode every turn of
 * every session in the project, cost tokens each time, and kept appearing after
 * the colony was closed.
 *
 * Scope is the part that needs care. The host applies an entry to a session when
 * the session's directory is inside the entry's directory (instructions.ts,
 * `isInside`). A worker's worktree is a sibling of the project, not a child:
 * `/projects/app` never contains `/projects/app-other/worktree`. An entry keyed
 * on the project alone would leave every worker without the language. An entry
 * keyed on null reaches every project, so the text carries the directory it
 * belongs to and each entry can tell another colony's text from its own.
 */

/**
 * The rule for one colony, with the colony named so two of them can share the
 * one global entry the host gives an extension.
 *
 * It must not depend on where the reader stands: a worker runs in its own
 * worktree, a sibling of the project, and is still part of this colony. The
 * directory identifies the colony, it does not scope the reader.
 */
export function colonyInstructionText(directory: string, language: string): string {
  const instruction = languageInstruction(language);
  if (!instruction) return "";
  return [`Colony at ${directory}.`, instruction].join(" ");
}

export type InstructionWrite = { directory: string | null; text: string };

/**
 * What to write so that the queen and every worker of this colony get the
 * language, and no other colony does.
 *
 * `others` are the live colonies besides this one, with the text they need. The
 * global entry must carry all of them, because the host has one global slot per
 * extension: writing only this colony would drop the others mid-run.
 */
export function instructionWrites(
  directory: string,
  language: string,
  others: Array<{ directory: string; language: string }> = [],
): InstructionWrite[] {
  const own = colonyInstructionText(directory, language);
  const sections = [
    ...others.map((other) => colonyInstructionText(other.directory, other.language)),
    own,
  ].filter(Boolean);

  if (sections.length === 0) {
    // English needs nothing: clear what a previous pick left behind.
    return [{ directory: null, text: "" }];
  }
  return [{ directory: null, text: sections.join("\n\n") }];
}

/** True when the two directories name the same place. */
export function sameColonyDirectory(a: string, b: string): boolean {
  const trim = (value: string) => value.replace(/\/+$/, "");
  return trim(a) === trim(b);
}
