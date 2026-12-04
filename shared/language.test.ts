import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COLONY_LANGUAGES, languageInstruction, languageLabel, languageName, normalizeLanguage } from "./language.ts";

/**
 * The language is a prompt instruction, not a translation layer, so the tests
 * pin two things: which tag wins, and that the instruction never invites a
 * model to translate the data the board depends on.
 */
describe("normalizing a language tag", () => {
  test("keeps a known tag", () => {
    expect(normalizeLanguage("es")).toBe("es");
    expect(normalizeLanguage("pt-BR")).toBe("pt-BR");
    expect(normalizeLanguage("zh-CN")).toBe("zh-CN");
  });

  test("unknown, empty and malformed all become English", () => {
    expect(normalizeLanguage(null)).toBe("en");
    expect(normalizeLanguage(undefined)).toBe("en");
    expect(normalizeLanguage("")).toBe("en");
    expect(normalizeLanguage("   ")).toBe("en");
    expect(normalizeLanguage("klingon")).toBe("en");
  });

  test("tolerates case and separator drift", () => {
    expect(normalizeLanguage("ES")).toBe("es");
    expect(normalizeLanguage("pt_br")).toBe("pt-BR");
    expect(normalizeLanguage("es-419")).toBe("es");
    expect(normalizeLanguage("zh-hans")).toBe("zh-CN");
  });

  test("every tag the panel can render has a name", () => {
    // The list used to be typed here, and it still carried "it" after Italian
    // was removed: normalizeLanguage("it") falls back to English, so the
    // assertion passed against a label nothing could produce. Import the real
    // list instead of restating it.
    for (const tag of COLONY_LANGUAGES) {
      expect(languageName(tag), tag).not.toBe("");
      expect(languageName(tag), tag).not.toBe(tag);
    }
  });
});

describe("the instruction", () => {
  test("English needs none: the prompts are already English", () => {
    expect(languageInstruction("en")).toBe("");
  });

  test("names the language it wants", () => {
    expect(languageInstruction("es")).toContain("Spanish");
    expect(languageInstruction("ja")).toContain("Japanese");
    expect(languageInstruction("he")).toContain("Hebrew");
  });

  test("protects the data from being translated", () => {
    const instruction = languageInstruction("es");
    // A model that translates TASK-xxxxxx or a JSON key breaks the board.
    for (const token of ["TASK-xxxxxx", "JSON keys", "statuses", "tool names"]) {
      expect(instruction).toContain(token);
    }
  });

});

describe("the prose list is the host's list", () => {
  test("every language the picker offers is one OpenChamber has a locale for", () => {
    // Italian lived here for months with no host locale behind it: it was added
    // in the first commit with nothing to render it. The authority is the
    // host's own list, read from the checkout, not a copy.
    const host = readFileSync(
      join(import.meta.dir, "../.upstream/packages/ui/src/lib/i18n/runtime.ts"),
      "utf8",
    );
    const match = host.match(/export const LOCALES = \[([^\]]+)\]/);
    expect(match).not.toBeNull();
    const hostLocales = [...(match?.[1] ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(hostLocales.length).toBeGreaterThan(10);
    expect([...COLONY_LANGUAGES].sort()).toEqual([...hostLocales].sort());
  });

  test("every offered tag has a label a speaker recognises", () => {
    for (const tag of COLONY_LANGUAGES) {
      expect(languageLabel(tag), tag).not.toBe(tag);
      expect(languageName(tag), tag).not.toBe(tag);
    }
  });
});
