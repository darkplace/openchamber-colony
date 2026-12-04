import { describe, expect, test } from "bun:test";
import { englishKeys, isRTL, makeTranslator } from "./i18n.ts";
import { de } from "./locales/de.ts";
import { fr } from "./locales/fr.ts";
import { nl } from "./locales/nl.ts";
import { ptBR } from "./locales/pt-BR.ts";
import { zhCN } from "./locales/zh-CN.ts";
import { zhTW } from "./locales/zh-TW.ts";
import { uk } from "./locales/uk.ts";
import { ko } from "./locales/ko.ts";
import { pl } from "./locales/pl.ts";
import { ja } from "./locales/ja.ts";
import { tr } from "./locales/tr.ts";
import { ar } from "./locales/ar.ts";
import { he } from "./locales/he.ts";

/** Every locale file with its canonical code. */
const locales: Record<string, Record<string, string>> = {
  de, fr, nl, "pt-BR": ptBR, "zh-CN": zhCN, "zh-TW": zhTW, uk, ko, pl, ja, tr, ar, he,
};

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{([a-z0-9_]+)\}/gi)].map((m) => m[1] ?? "").sort();

describe("locales", () => {
  const en = makeTranslator("en");

  test("every populated locale agrees with the English key universe", () => {
    // Every English key, not just the ones a locale already has: a locale that
    // silently stops at an older release fell back to English for 27 strings
    // while this test passed, because it only looked at keys that were there.
    const english = englishKeys();
    for (const [code, dict] of Object.entries(locales)) {
      if (Object.keys(dict).length === 0) continue; // untranslated stubs
      // the brand name never translates
      expect(dict["brand.title"]).toBe("Colony");
      const missing = english.filter((key) => !(key in dict));
      expect(missing, `${code} is missing keys`).toEqual([]);
      for (const [key, value] of Object.entries(dict)) {
        const source = en(key);
        // a key the English dict does not know is drift
        expect(source, `${code} ${key}`).not.toBe(key);
        // every placeholder must survive translation untouched
        expect(placeholders(value), `${code} ${key}`).toEqual(placeholders(source));
      }
    }
  });

  test("populated locales translate, they do not copy English", () => {
    const keep = new Set(["brand.title"]);
    for (const [code, dict] of Object.entries(locales)) {
      if (Object.keys(dict).length === 0) continue;
      let translated = 0;
      let counted = 0;
      for (const [key, value] of Object.entries(dict)) {
        if (keep.has(key)) continue;
        counted += 1;
        if (value !== en(key)) translated += 1;
      }
      // at least 90% of strings must differ from the English source
      expect(translated / counted, code).toBeGreaterThan(0.9);
    }
  });

  test("locale codes normalize in any casing and region", () => {
    expect(makeTranslator("ES")("tabs.members")).toBe("Miembros");
    expect(makeTranslator("pt-br")("brand.title")).toBe("Colony");
    expect(makeTranslator("zh_cn")("brand.title")).toBe("Colony");
    // unknown locales fall back to English strings, never to raw keys
    expect(makeTranslator("xx")("tabs.board")).toBe(en("tabs.board"));
  });

  test("rtl is exactly Arabic and Hebrew", () => {
    expect(isRTL("ar")).toBe(true);
    expect(isRTL("he-IL")).toBe(true);
    expect(isRTL("en")).toBe(false);
    expect(isRTL("es")).toBe(false);
    expect(isRTL(null)).toBe(false);
  });
});
