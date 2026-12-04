import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * The host says whether the pointer is a finger and the SDK asks for 44px hit
 * targets when it is. On a 390px viewport this panel had 13 of 14 controls
 * under 44, the smallest at 22: every control needed a precise tap.
 *
 * The rule is CSS keyed on a class the panel sets from the host's own report,
 * not on a width guess. These read the two halves so neither can drift.
 */

const PANEL = fs.readFileSync(path.join(import.meta.dir, "main.ts"), "utf8");
const CSS = fs.readFileSync(path.join(import.meta.dir, "styles.css"), "utf8");

describe("a finger gets a 44px target", () => {
  test("the class comes from the host's pointer, not from a viewport guess", () => {
    expect(PANEL).toContain('rawCtx.device?.pointer === "coarse"');
    expect(PANEL).toContain('classList.toggle("colony-touch"');
    // A width guess is what the field's `device` exists to replace.
    expect(PANEL).not.toContain("innerWidth < 600");
  });

  test("the stylesheet grows the controls the panel draws", () => {
    // Every selector group that carries the touch rule must end in 44px.
    const rules = [...CSS.matchAll(/\.colony-touch[^{]*\{([^}]*)\}/g)].map((match) => match[0]);
    const sizing = rules.filter((rule) => rule.includes("min-height"));
    expect(sizing.length).toBeGreaterThan(0);
    for (const rule of sizing) expect(rule).toContain("44px");
  });

  test("the class is only set when the host reports a finger", () => {
    // A host before this field leaves `device` out; the panel must not assume
    // touch then, or a desktop gets 44px rows and a looser layout.
    expect(PANEL).toContain("const coarse = rawCtx.device?.pointer");
  });
});

describe("a phone's own space is reserved", () => {
  test("the panel writes the host's insets and keyboard as variables", () => {
    expect(PANEL).toContain('setProperty("--colony-keyboard"');
    expect(PANEL).toContain('setProperty("--colony-inset-bottom"');
    expect(PANEL).toContain("device?.insets?.top");
  });

  test("the page, not the panel's own node, carries them", () => {
    // `root` in the panel is the panel's node; using it here threw on every
    // ready. The page is `documentElement`.
    expect(PANEL).toContain("const page = document.documentElement");
    expect(PANEL).not.toMatch(/const root = document\.documentElement/);
  });

  test("the composer lifts by the keyboard and the home indicator", () => {
    expect(CSS).toContain("margin-bottom: var(--colony-keyboard)");
    expect(CSS).toContain("--colony-inset-bottom");
  });
});
