import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * The kit's controls report a change and keep painting what they were mounted
 * with; the page has to call `update`. Five selects, the tab strip and two
 * switches in this panel saved the value and never told the control, so the
 * box and the state disagreed. This reads the panel's own source and fails on
 * a mount whose `onChange` never updates its handle.
 */

const PANEL = path.join(import.meta.dir, "..", "panel", "main.ts");
const source = fs.readFileSync(PANEL, "utf8");
// The status section is the other frame the kit draws into. It had the same
// hand-typed handle and `as never`, missed because the check only read one file.
const STATUS = fs.readFileSync(path.join(import.meta.dir, "..", "status", "main.ts"), "utf8");

/** The call text of every mount that needs an `update`, with its line. */
export function mounts(source: string): Array<{ name: string; line: number; body: string }> {
  const found: Array<{ name: string; line: number; body: string }> = [];
  const re = /mount(?:Tabs|Select|Switch|Checkbox|TextField|SearchField)\(/g;
  for (const match of source.matchAll(re)) {
    const start = match.index ?? 0;
    const open = source.indexOf("(", start);
    let depth = 0;
    let end = -1;
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end < 0) continue;
    const line = source.slice(0, start).split("\n").length;
    found.push({ name: match[0].replace("(", ""), line, body: source.slice(start, end + 1) });
  }
  return found;
}

describe("every kit control is told what it reported", () => {
  test("the panel mounts at least one control, so this test is not vacuous", () => {
    expect(mounts(source).length).toBeGreaterThan(4);
  });

  test("each mount's onChange calls update on its handle", () => {
    const offenders = mounts(source)
      .filter((mount) => mount.body.includes("onChange"))
      .filter((mount) => !/\.update\(/.test(mount.body))
      .map((mount) => `${mount.name} at line ${mount.line}`);
    // The doc: "they do not commit the new value themselves. Save the new value
    // and pass it back with `update`." A mount without it drifts.
    expect(offenders).toEqual([]);
  });

  test("no handle is typed by hand or silenced with `as never`", () => {
    // A hand-written `{ update: (next: {...}) => void }` accepts a shape the
    // kit may change; `as never` makes the compiler stop checking the mount at
    // all. Both hide a real break until the preview shows it.
    const invented = source.match(/update:\s*\(\s*(?:next|p):\s*\{/g) ?? [];
    expect(invented).toEqual([]);
    expect(source.includes("as never;")).toBe(false);
  });
});

describe("the status section follows the same rule", () => {
  test("its badge handle is the SDK's type, not a hand-typed one", () => {
    expect(STATUS).toContain("BadgeHandle");
    expect(STATUS).not.toMatch(/update:\s*\(\s*(?:next|p):\s*\{/);
    expect(STATUS.includes("as never;")).toBe(false);
  });
});

describe("a badge tone is one the SDK has", () => {
  test("the health tone is typed, not asserted", () => {
    // `as "error" | ...` narrowed a string to the SDK's union by hand. A new
    // health key would ship an invalid tone and the badge would not draw.
    expect(source).not.toMatch(/tone:\s*healthTone as/);
    expect(source).toContain("const healthTone: Tone");
  });
});
