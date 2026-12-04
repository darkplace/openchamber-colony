import { describe, expect, test } from "bun:test";
import { checkBlock, splitArgs } from "./check-ui-block.ts";

/**
 * The host drops a component called with the wrong number of arguments and
 * keeps the rest, so a broken block arrives with a warning instead of a result.
 * Six shipped before this check existed; these are the shapes that broke.
 */
describe("a UI block is checked before it is sent", () => {
  test("Card with three arguments is refused", () => {
    // The exact shape sent six times: title, children, and buttons as a third.
    const problems = checkBlock('root = Stack([c])\nc = Card("T", [Text("a")], [Button("b")])');
    expect(problems).toHaveLength(1);
    expect(problems[0].message).toContain("Card takes 2 argument(s), got 3");
  });

  test("prose pasted inside the code is refused", () => {
    const problems = checkBlock('root = Stack([c])\nc = Card("T", [Text("a") parameter>)');
    expect(problems.length).toBeGreaterThan(0);
  });

  test("a block that follows the catalog passes", () => {
    const source = [
      "root = Stack([aviso, c])",
      'aviso = Callout("Texto", "info", "Titulo")',
      'c = Card("Alcance", [Text("Una linea."), Row([Badge("A", "success")]), Row([Button("Ir", "primary", "a")])])',
    ].join("\n");
    expect(checkBlock(source)).toEqual([]);
  });

  test("every component in the catalog is known to the checker", () => {
    // A name in the docs and not here would pass unvalidated.
    const names = ["Stack", "Row", "Card", "Tabs", "Tab", "Details", "Text", "Badge", "Callout", "KeyValue", "Table", "Steps", "BarChart", "LineChart", "Series", "Stat", "Progress", "Choice", "Input", "DateInput", "Slider", "Button"];
    const source = ["root = Stack([x])", 'x = Text("a")'].join("\n");
    expect(checkBlock(source)).toEqual([]);
    for (const name of names) {
      // An unknown component is reported, so a missing entry cannot pass silently.
      const problems = checkBlock(`root = Stack([${name}("a")])`);
      expect(problems.every((p) => !p.message.includes("unknown component"))).toBe(true);
    }
  });

  test("a defined statement nobody reaches is reported", () => {
    const problems = checkBlock('root = Stack([a])\na = Text("x")\nb = Text("orphan")');
    expect(problems.some((p) => p.message.includes("`b` is defined and never used"))).toBe(true);
  });

  test("arguments split on top-level commas only", () => {
    expect(splitArgs('"a, b", [c, d], {e: 1, f: 2}')).toEqual(['"a, b"', "[c, d]", "{e: 1, f: 2}"]);
  });
});

  test("a word inside a string is prose, not a reference to a statement", () => {
    // This block was refused: "colony_add" and "deepseek-v4.1-flash" appear in
    // a message, and the checker counted them as statements nobody defined, so
    // every block that named a tool or a model failed.
    const block = [
      'root = Stack([a])',
      'a = Card("Models", [Text("Run colony_add on deepseek-v4.1-flash.")])',
    ].join("\n");
    expect(checkBlock(block)).toEqual([]);
  });
