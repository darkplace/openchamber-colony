import { describe, expect, test } from "bun:test";
import { isGitWorktreeError } from "./runtime.ts";

/**
 * A worktree that cannot be created must fall back to the shared checkout —
 * but only for that. A real git failure has to surface, or the colony silently
 * loses the isolation the worktree was there to give.
 */
describe("when a worktree is genuinely unavailable", () => {
  test("a directory that is not a repository falls back", () => {
    expect(isGitWorktreeError(new Error("fatal: no es un repositorio git (ni ningún padre en el punto de montaje /)"))).toBe(true);
    expect(isGitWorktreeError(new Error("fatal: not a git repository (or any of the parent directories): .git"))).toBe(true);
    expect(isGitWorktreeError({ message: "git worktree add failed" })).toBe(true);
  });

  test("a real git failure must not be swallowed", () => {
    // These mention git but are not "worktree unavailable".
    expect(isGitWorktreeError(new Error("fatal: unable to access 'http://x': Could not resolve host"))).toBe(false);
    expect(isGitWorktreeError(new Error("error: pathspec 'main' did not match any file(s) known to git"))).toBe(false);
    expect(isGitWorktreeError(new Error("fatal: authentication failed for git remote"))).toBe(false);
    expect(isGitWorktreeError(new Error("nothing to commit, working tree clean"))).toBe(false);
  });

  test("an unrelated error is never a worktree error", () => {
    expect(isGitWorktreeError(new Error("permission denied"))).toBe(false);
    expect(isGitWorktreeError(null)).toBe(false);
    expect(isGitWorktreeError(undefined)).toBe(false);
  });
});

/**
 * Closing the run must stop it, not pause it: a report that lands afterwards
 * has to be inert, or the queen keeps working on a colony the user ended.
 */
