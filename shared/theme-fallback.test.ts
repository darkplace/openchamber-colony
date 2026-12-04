import { describe, expect, test } from "bun:test";
import { withSafeTheme } from "./theme-fallback.ts";

/**
 * The panel's CSS asks for these with `var(--oc-…, #hex)`. The hex is a second
 * copy of a colour the theme already provides, and it is a dark-theme value: on
 * the light theme it measured 2.6:1 wherever the variable was missing. The
 * fallback object is what guarantees the variable is never missing, so it has to
 * carry every name the panel asks for.
 */
const NAMES = [
  "--oc-bg", "--oc-border", "--oc-elevated", "--oc-error", "--oc-error-text",
  "--oc-fg", "--oc-focus", "--oc-font", "--oc-hover", "--oc-info", "--oc-mono",
  "--oc-muted", "--oc-primary", "--oc-primary-text", "--oc-success",
  "--oc-success-text", "--oc-warning", "--oc-warning-text",
];

const VAR_OF: Record<string, string> = {
  "--oc-bg": "background", "--oc-border": "border", "--oc-elevated": "elevated",
  "--oc-error": "error", "--oc-error-text": "errorText", "--oc-fg": "foreground",
  "--oc-focus": "focus", "--oc-font": "font", "--oc-hover": "hover", "--oc-info": "info",
  "--oc-mono": "mono", "--oc-muted": "muted", "--oc-primary": "primary",
  "--oc-primary-text": "primaryText", "--oc-success": "success",
  "--oc-success-text": "successText", "--oc-warning": "warning",
  "--oc-warning-text": "warningText",
};

describe("the theme fallback covers what the panel asks for", () => {
  for (const mode of ["dark", "light"] as const) {
    test(`every token the CSS names exists in ${mode}`, () => {
      // A host that sends nothing at all is the worst case the fallback is for.
      const ctx = withSafeTheme({ theme: { mode, tokens: {} } });
      for (const name of NAMES) {
        const key = VAR_OF[name];
        const value = ctx.theme.tokens[key];
        expect(typeof value === "string" || typeof value === "number").toBe(true);
        expect(String(value).length).toBeGreaterThan(0);
      }
    });
  }

  test("a real token the host sends is not overwritten", () => {
    const ctx = withSafeTheme({ theme: { mode: "light", tokens: { muted: "#123456" } } });
    expect(ctx.theme.tokens.muted).toBe("#123456");
  });

  test("a present-but-undefined token falls back instead of painting nothing", () => {
    const ctx = withSafeTheme({ theme: { mode: "light", tokens: { muted: undefined } } });
    expect(String(ctx.theme.tokens.muted).length).toBeGreaterThan(0);
  });

  test("the light muted is readable on the light background", () => {
    // The colour pair the panel actually paints secondary text with.
    const tokens = withSafeTheme({ theme: { mode: "light", tokens: {} } }).theme.tokens as Record<string, string>;
    const lum = (hex: string): number => {
      const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    };
    const a = lum(tokens.muted);
    const b = lum(tokens.background);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});
