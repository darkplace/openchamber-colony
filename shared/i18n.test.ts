import { describe, expect, test } from "bun:test";
import { makeTranslator } from "./i18n.ts";

describe("translator", () => {
  test("falls back to English and then to the key", () => {
    const es = makeTranslator("es");
    expect(es("tabs.board")).toBe("Tablero");
    // an unknown locale falls back to the English string
    expect(makeTranslator("xx")("tabs.board")).toBe(makeTranslator("en")("tabs.board"));
    expect(makeTranslator("xx")("nope.missing")).toBe("nope.missing");
  });

  test("interpolates and keeps unknown placeholders visible", () => {
    const t = makeTranslator("en");
    expect(t("counts.posts", { n: 3 })).toBe("3 posts");
    expect(t("counts.posts", {})).toBe("{n} posts");
  });

  test("normalizes locale variants", () => {
    expect(makeTranslator("es-ES")("tabs.members")).toBe("Miembros");
    expect(makeTranslator("EN_us")("tabs.members")).toBe("Members");
    expect(makeTranslator(null)("tabs.graph")).toBe("Graph");
  });
});
