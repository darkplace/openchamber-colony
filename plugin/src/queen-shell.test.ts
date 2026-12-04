import { describe, expect, test } from "bun:test";
import { shellCommand, writesFiles } from "./queen-shell.ts";

/**
 * The queen keeps shell so she can verify before she accepts. The one rule it
 * must not become a way around is that she does not author changes.
 *
 * This guard stops the plain commands a model reaches for. It is not a sandbox:
 * a shell can always be abused, and a list of words cannot promise otherwise.
 * What it must never do is block the checks the role exists to perform.
 */

const shell = (command: string, name = "shell") =>
  ({ tool: name, input: { command } }) as never;

describe("the command a shell call will run", () => {
  test("is read from the shell tool, whatever order the fields are named", () => {
    expect(shellCommand(shell("git log -1"))).toBe("git log -1");
    expect(shellCommand({ tool: "bash", args: { cmd: "ls" } } as never)).toBe("ls");
  });

  test("is null for a call that is not a shell", () => {
    expect(shellCommand({ tool: "read", input: { command: "git log" } } as never)).toBeNull();
    expect(shellCommand(undefined)).toBeNull();
  });

  test("is null when the call carries no command", () => {
    expect(shellCommand({ tool: "shell", input: {} } as never)).toBeNull();
  });
});

describe("what the queen must still be able to run", () => {
  const checks = [
    "git log --oneline -5",
    "git diff HEAD~1",
    "git status --short",
    "git show HEAD:src/index.ts",
    "bun test",
    "bun run check:events",
    "ls -la src",
    "cat package.json",
    "grep -n TODO src/index.ts",
    "git ls-remote origin",
  ];

  test("every read-only check is allowed", () => {
    // A guard that blocks these made the queen trust summaries she cannot
    // verify, which is the gap the role exists to close.
    for (const command of checks) {
      expect(writesFiles(command), command).toBe(false);
    }
  });
});

describe("what a queen must not do through shell", () => {
  const writes = [
    "sed -i 's/a/b/' src/index.ts",
    "perl -pi -e 's/a/b/' src/index.ts",
    "echo hello > src/index.ts",
    "printf x >> README.md",
    "tee src/index.ts < /tmp/x",
    "git commit -am done",
    "git merge docs",
    "git add -A",
    "git checkout -b other",
    "rm -rf src",
    "mv a b",
    "cp a b",
    "bun add zod",
    "npm install lodash",
    "patch -p1 < fix.diff",
    "dd if=/dev/zero of=file",
  ];

  test("every one that authors a change is refused", () => {
    for (const command of writes) {
      expect(writesFiles(command), command).toBe(true);
    }
  });

  test("pushing is allowed: it publishes and changes no file", () => {
    // The gate is about authoring changes in the tree. A push moves commits that
    // already exist, and the queen has to be able to check that the work left
    // the machine.
    expect(writesFiles("git push origin master")).toBe(false);
    expect(writesFiles("git push --force-with-lease")).toBe(false);
    // A push that would author a change first is caught by the git command.
    expect(writesFiles("git commit -am x && git push")).toBe(true);
  });

  test("a redirection inside a check is still caught", () => {
    // `bun test 2>&1` writes no file; `bun test > out.txt` does.
    expect(writesFiles("bun test 2>&1")).toBe(false);
    expect(writesFiles("bun test > out.txt")).toBe(true);
  });
});
