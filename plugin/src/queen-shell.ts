import type { ToolHookEvent } from "./types.ts";

/**
 * The command a shell tool call is about to run, if this call is one.
 *
 * The queen keeps shell so she can verify a claim before accepting it: `git
 * log`, the suite, a page. What shell must not become is a way around her one
 * rule, that she does not author changes.
 *
 * This is a guard, not a sandbox: a shell can be abused in ways no list of
 * words catches (`sh -c "$(printf ...)"`, a script the worker left, an editor).
 * It stops the plain cases a model reaches for, and the honest statement of its
 * limit is in this comment rather than in a promise it cannot keep.
 */
export function shellCommand(event: ToolHookEvent | undefined): string | null {
  if (!event) return null;
  const name = typeof event.tool === "string" ? event.tool : typeof event.name === "string" ? event.name : "";
  if (name !== "shell" && name !== "bash") return null;
  const input = event.input ?? event.args ?? undefined;
  if (!input || typeof input !== "object") return null;
  const record = input as Record<string, unknown>;
  for (const field of ["command", "cmd", "script"]) {
    const value = record[field];
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

/** Commands that edit files in place. */
const WRITE_COMMANDS = [
  // In-place editors and writers.
  /\bsed\s+[^|;&]*?\s-i/, // sed -i
  /\bsed\s+-i/, // sed -i (flags first)
  /\bperl\s+[^|;&]*?\s-[a-z]*i/, // perl -i
  /\bperl\s+-[a-z]*i/, // perl -i (flags first)
  /\btee\b/,
  /\btruncate\b/,
  /\bdd\b[^|;&]*\bof=/,
  /\bpatch\b/,
  /\bcp\b/, /\bmv\b/, /\brm\b/, /\bmkdir\b/, /\btouch\b/,
  // Git commands that change the tree or its history. `push` is NOT here: it
  // publishes commits that already exist and changes no file in the tree. The
  // queen must be able to see whether the work reached the remote, and a run
  // that lands locally and never pushes is the defect that started this.
  /\bgit\s+(add|commit|merge|rebase|cherry-pick|revert|reset|checkout|switch|restore|apply|am|stash|pull|clean|rm|mv)\b/,
  // Package managers that write lockfiles and node_modules.
  /\b(npm|pnpm|yarn|bun)\s+(install|add|remove|update|upgrade)\b/,
  // Redirections that create or overwrite a file. `>>` appends, `>` truncates.
  /(^|[^0-9&])>>?\s*[^\s|&]+/,
];

/** True when a command would change files, by the plain patterns above. */
export function writesFiles(command: string): boolean {
  const text = command.trim();
  if (!text) return false;
  return WRITE_COMMANDS.some((pattern) => pattern.test(text));
}
