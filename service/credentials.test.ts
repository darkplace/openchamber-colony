import { describe, expect, test } from "bun:test";
import { projectCredential } from "./credentials.ts";

/**
 * The credential reader projects whatever OpenCode stores into `{type, key}`.
 * These tests pin the shapes, because a misread credential is the difference
 * between a working decision model and a 401 that looks like a bad key.
 */
describe("projecting an OpenCode credential", () => {
  test("an api entry keeps its key", () => {
    expect(projectCredential({ type: "api", key: "sk-or-v1-abc" })).toEqual({ type: "api", key: "sk-or-v1-abc" });
  });

  test("a JSON string is parsed, because the column stores text", () => {
    expect(projectCredential(JSON.stringify({ type: "api", key: "k" }))).toEqual({ type: "api", key: "k" });
  });

  test("an oauth entry falls back to its access token", () => {
    expect(projectCredential({ type: "oauth", access: "at", refresh: "rt" })).toEqual({ type: "oauth", key: "at" });
  });

  test("an unusable entry is null, never an empty key", () => {
    expect(projectCredential({ type: "api", key: "   " })).toBeNull();
    expect(projectCredential({ type: "oauth" })).toBeNull();
    expect(projectCredential({})).toBeNull();
    expect(projectCredential(null)).toBeNull();
    expect(projectCredential("not json")).toBeNull();
  });

  test("trims a padded key", () => {
    expect(projectCredential({ type: "api", key: "  k  " })?.key).toBe("k");
  });
});
