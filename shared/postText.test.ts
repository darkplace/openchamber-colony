import { describe, expect, test } from "bun:test";
import { displayPostText } from "./postText.ts";
import { makeTranslator } from "./i18n.ts";

const post = (text: string, kind = "system") => ({ text, kind } as never);

/**
 * System lines are stored in one stable English shape and translated when they
 * are drawn. A shape with no rule shows the reader English in any language,
 * which is what the review line did.
 */
describe("a system line is drawn in the reader's language", () => {
  test("the queen's decision on a report is translated", () => {
    const es = makeTranslator("es");
    expect(displayPostText(post("[review] TASK-1 accepted"), es)).toBe("TASK-1 aceptada.");
    expect(displayPostText(post("[review] TASK-1 sent back"), es)).toBe("TASK-1 devuelta para rehacer.");
  });

  test("a note on a rework is carried, not dropped", () => {
    const es = makeTranslator("es");
    const text = displayPostText(post("[review] TASK-1 sent back: missing tests"), es);
    expect(text).toContain("TASK-1");
    expect(text).toContain("missing tests");
  });

  test("another language gets its own words", () => {
    const ja = makeTranslator("ja");
    const text = displayPostText(post("[review] TASK-1 accepted"), ja);
    expect(text).toContain("TASK-1");
    expect(text).not.toContain("accepted");
  });

  test("every shape the plugin emits has a rule", () => {
    // The list comes from the plugin's own posts; a new one without a rule
    // reaches the reader in English.
    const shapes = [
      '[colony] queen created for "A task"',
      "[spawn] @spec (worker) in /tmp/w: do the thing",
      "[retire] @spec archived",
      "[error] @spec: provider down",
      "[model] @spec -> x/y",
      "[plan] step one",
      "[done] finished",
      "[review] TASK-1 accepted",
    ];
    const es = makeTranslator("es");
    for (const shape of shapes) {
      const drawn = displayPostText(post(shape), es);
      expect(drawn).not.toContain("[");
    }
  });
});
