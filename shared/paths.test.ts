import { describe, expect, test } from "bun:test";
import { samePath } from "./paths.ts";

/**
 * `samePath` is how the service decides which bridge owns a directory, so a
 * wrong answer shows another project's colony.
 */
describe("two paths name the same place", () => {
  test("a trailing separator does not make them different", () => {
    expect(samePath("/home/me/project/", "/home/me/project")).toBe(true);
  });

  test("a relative path is resolved against the working directory", () => {
    expect(samePath(".", process.cwd())).toBe(true);
  });

  test("two different folders are different", () => {
    expect(samePath("/home/me/one", "/home/me/two")).toBe(false);
  });

  test("an empty side is never a match", () => {
    // A bridge without a directory must not claim a session's folder.
    expect(samePath(null, "/home/me/project")).toBe(false);
    expect(samePath("/home/me/project", undefined)).toBe(false);
    expect(samePath("", "")).toBe(false);
  });
});
