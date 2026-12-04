/**
 * The host's ready payload may carry a partial theme: tokens missing entirely
 * (a theme still resolving) or with undefined values (a theme without every
 * colour). Both used to leave the surfaces empty — one threw inside
 * applyHostTheme, the other painted black text on black.
 *
 * This fills every gap with readable defaults and passes through whatever
 * real values the host did send, so the surfaces always paint.
 */
const FALLBACK_TOKENS = {
  dark: {
    background: "#101014", elevated: "#1a1a21", foreground: "#ececf1", muted: "#9a9aa5", subtle: "#22222b",
    border: "#2a2a33", hover: "#22222b", selection: "#2b2b36", focus: "#f0c75e", primary: "#8e6bd6",
    mutedSurface: "#17171d", elevatedForeground: "#ececf1", active: "#2b2b36", selectionForeground: "#ffffff",
    primaryForeground: "#ffffff", primaryText: "#cbb8f2", successText: "#48b96f", warningText: "#d9a441",
    errorText: "#e05c5c", infoText: "#5aa9e6", success: "#48b96f", warning: "#d9a441", error: "#e05c5c",
    info: "#5aa9e6", radius: 9, font: "inherit", fontSize: "0.875rem", mono: "monospace",
  },
  light: {
    background: "#ffffff", elevated: "#f6f6f8", foreground: "#1c1c22", muted: "#61616b", subtle: "#ececf0",
    border: "#dcdce2", hover: "#ececf0", selection: "#e4e4ee", focus: "#8a6400", primary: "#5b3fb8",
    mutedSurface: "#f2f2f5", elevatedForeground: "#1c1c22", active: "#dcdce2", selectionForeground: "#1c1c22",
    primaryForeground: "#ffffff", primaryText: "#4b2fa9", successText: "#1d6b3c", warningText: "#7a5200",
    errorText: "#a32525", infoText: "#17558f", success: "#1d6b3c", warning: "#7a5200", error: "#a32525",
    info: "#17558f", radius: 9, font: "inherit", fontSize: "0.875rem", mono: "monospace",
  },
} as const;

export function withSafeTheme<T extends { theme?: { mode?: string; tokens?: Record<string, unknown> } }>(
  ctx: T,
): T & { theme: { mode: "dark" | "light"; tokens: Record<string, unknown> } } {
  const mode = ctx.theme?.mode === "light" ? "light" : "dark";
  const sent = ctx.theme?.tokens ?? {};
  const tokens: Record<string, unknown> = { ...FALLBACK_TOKENS[mode] };
  for (const [key, value] of Object.entries(sent)) {
    // A present-but-undefined value is as bad as a missing one.
    if (value !== undefined && value !== null) tokens[key] = value;
  }
  return { ...ctx, theme: { mode, tokens } };
}
