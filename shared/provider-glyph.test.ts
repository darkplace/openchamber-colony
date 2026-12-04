import { describe, expect, test } from "bun:test";
import { providerHue, providerMonogram, providerShape, sameMark } from "./provider-glyph.ts";

/**
 * These tests exist because of one real failure: `openrouter`, `opencode` and
 * `openai` shared the monogram "OPE", and the first hue spread put two of them
 * sixteen degrees apart, which is the same green. A mark that cannot tell those
 * three apart is useless to this user in particular.
 */
const providers = [
  "openrouter",
  "opencode",
  "opencode-go",
  "commandcode",
  "openai",
  "deepseek",
  "freellmapi",
  "llama-cpp",
  "claude-agent",
  "inkling",
];

describe("the monogram", () => {
  test("takes one letter from each part of a two-word id", () => {
    expect(providerMonogram("opencode-go")).toBe("OG");
    expect(providerMonogram("llama-cpp")).toBe("LC");
    expect(providerMonogram("claude-agent")).toBe("CA");
  });

  test("takes three letters from one word, so prefixes stop colliding", () => {
    expect(providerMonogram("openrouter")).toBe("OPE");
    expect(providerMonogram("opencode")).toBe("OPE");
    expect(providerMonogram("openai")).toBe("OPE");
  });

  test("an empty id is still a mark", () => {
    expect(providerMonogram("")).toBe("?");
  });
});

describe("two providers must never look alike", () => {
  test("no two of the real providers share letters, hue and shape", () => {
    for (let i = 0; i < providers.length; i += 1) {
      for (let j = i + 1; j < providers.length; j += 1) {
        expect({ a: providers[i], b: providers[j], same: sameMark(providers[i], providers[j]) }).toEqual({
          a: providers[i],
          b: providers[j],
          same: false,
        });
      }
    }
  });

  test("the hue is stable across calls", () => {
    expect(providerHue("openrouter")).toBe(providerHue("openrouter"));
  });

  test("the hue is a real angle", () => {
    for (const provider of providers) {
      const hue = providerHue(provider);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
  });

  test("the three open* providers differ by shape or hue, since their letters match", () => {
    const marks = ["openrouter", "opencode", "openai"].map((id) => `${providerHue(id)}|${providerShape(id)}`);
    expect(new Set(marks).size).toBe(3);
  });

  test("the shape is one of four", () => {
    for (const provider of providers) {
      expect(["dot", "ring", "bar", "triangle"]).toContain(providerShape(provider));
    }
  });
});
