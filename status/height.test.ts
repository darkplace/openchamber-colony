import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * The status card is a frame the host sizes, so its height has to be true.
 *
 * The SDK docs say: "Call host.setHeight() when your content changes size."
 * This card's content never changes size: every line is `white-space: nowrap`
 * with an ellipsis, measured in the stand host at 300px wide with three-digit
 * counts in Ukrainian ("123 активних · 999 дописів"), which stayed one line.
 *
 * So the rule here is narrower than the docs' general one: measure once, after
 * the first paint, and never again. This file is the check that the pair stays
 * together — if the CSS ever lets a line wrap, the card would be clipped at the
 * height the host kept, and this test should fail first.
 */

const SOURCE = fs.readFileSync(path.join(import.meta.dir, "main.ts"), "utf8");
const STYLES = fs.readFileSync(path.join(import.meta.dir, "styles.css"), "utf8");

describe("the status card's height stays honest", () => {
  test("it is measured once, after the first paint", () => {
    const readyBody = SOURCE.slice(SOURCE.indexOf("host.onReady("), SOURCE.indexOf("host.onDirectory("));
    expect(readyBody).toMatch(/mounted = true;\s*render\(\);\s*fitHeight\(\)/);
  });

  test("it asks the host only when the number changed", () => {
    // Otherwise every poll would call into the host for the same height.
    expect(SOURCE).toContain("if (height === lastHeight) return;");
  });

  test("the clamp is inside the range the host accepts", () => {
    const clamp = SOURCE.match(/Math\.max\((\d+), Math\.min\((\d+), wanted\)\)/);
    expect(clamp).not.toBeNull();
    expect(Number(clamp?.[1])).toBeGreaterThanOrEqual(24);
    expect(Number(clamp?.[2])).toBeLessThanOrEqual(480);
  });

  test("no line can wrap, which is why measuring once is enough", () => {
    // If a rule that draws text loses nowrap, the card can grow after the
    // single measurement and be clipped. This is the assumption, stated.
    const textRules = [...STYLES.matchAll(/\.[a-z-]+[^{]*\{[^}]*text-overflow:\s*ellipsis[^}]*\}/g)];
    expect(textRules.length).toBeGreaterThan(0);
    for (const rule of textRules) {
      expect(rule[0], rule[0].slice(0, 40)).toContain("white-space: nowrap");
    }
  });
});
