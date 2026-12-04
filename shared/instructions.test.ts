import { describe, expect, test } from "bun:test";
import { colonyInstructionText, instructionWrites, sameColonyDirectory } from "./instructions.ts";

/**
 * The host hands an instruction to a session when the session's directory is
 * inside the entry's directory. A worker's worktree is a sibling of the
 * project, so this is what decides whether a worker ever learns the language.
 */
describe("the colony's language travels as host instructions", () => {
  test("the text names its colony, so two colonies can share one global entry", () => {
    const text = colonyInstructionText("/projects/app", "es");
    expect(text).toContain("/projects/app");
    expect(text).toContain("Spanish");
  });

  test("a worker in a sibling worktree is still told to write the language", () => {
    // The directory names the colony; it does not scope the reader. A worker's
    // worktree is a sibling of the project, and the text must not tell it to
    // ignore the rule because it stands somewhere else.
    const text = colonyInstructionText("/projects/app", "es");
    expect(text).not.toContain("another project");
    expect(text).not.toContain("ignore this");
  });

  test("English needs no instruction at all", () => {
    expect(colonyInstructionText("/projects/app", "en")).toBe("");
    expect(instructionWrites("/projects/app", "en")).toEqual([{ directory: null, text: "" }]);
  });

  test("a non-English colony writes one global entry", () => {
    // Null reaches every session, which is what a worker in a sibling worktree
    // needs: a project-scoped entry would stop at the project folder.
    const writes = instructionWrites("/projects/app", "es");
    expect(writes).toHaveLength(1);
    expect(writes[0].directory).toBeNull();
    expect(writes[0].text).toContain("Spanish");
  });

  test("starting a second colony keeps the first one's language", () => {
    // The host has one global slot per extension, so the entry has to carry
    // every live colony or the other one silently loses its language.
    const writes = instructionWrites("/projects/b", "ja", [{ directory: "/projects/a", language: "es" }]);
    expect(writes[0].text).toContain("/projects/a");
    expect(writes[0].text).toContain("Spanish");
    expect(writes[0].text).toContain("/projects/b");
    expect(writes[0].text).toContain("Japanese");
  });

  test("closing a colony drops only its section", () => {
    const writes = instructionWrites("/projects/b", "ja", [{ directory: "/projects/a", language: "en" }]);
    expect(writes[0].text).not.toContain("/projects/a");
    expect(writes[0].text).toContain("/projects/b");
  });

  test("a trailing slash does not make a different colony", () => {
    expect(sameColonyDirectory("/projects/app/", "/projects/app")).toBe(true);
    expect(sameColonyDirectory("/projects/app", "/projects/app2")).toBe(false);
  });
});
