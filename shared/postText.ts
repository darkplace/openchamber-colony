import type { Translator } from "./i18n.ts";
import type { Post } from "./types.ts";
import { stripShots } from "./shots.ts";

function localizePlacement(placement: string, t: Translator): string {
  if (/shared checkout/i.test(placement)) return t("system.sharedCheckout");
  if (placement.startsWith("in ")) return t("system.inPath", { path: placement.slice(3) });
  return placement;
}

/**
 * System posts are stored in English so workers and the queen can read them.
 * The UI renders a localized form without changing the board text.
 */
export function displayPostText(post: Post, t: Translator, hideShots = false): string {
  // Screenshot lines are a machine convention; the timeline renders them, so a
  // board row shows the prose and a counter instead of a raw path.
  const source = hideShots ? stripShots(post.text) : post.text;
  if (post.kind !== "system" && post.kind !== "permission" && post.kind !== "error") {
    return source;
  }
  const text = source;
  const rules: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
    [/^\[colony\] queen created for "([\s\S]+)"$/, (m) => t("system.queenCreated", { title: m[1] })],
    [
      /^\[spawn\] @([a-z0-9-]+) \(([^)]+)\) (in .*?): ([\s\S]*)$/,
      (m) =>
        t("system.spawned", {
          name: m[1],
          role: m[2],
          placement: localizePlacement(m[3], t),
          task: m[4],
        }),
    ],
    [/^\[retire\] @([a-z0-9-]+) archived$/, (m) => t("system.retired", { name: m[1] })],
    [/^\[needs permission\] @([a-z0-9-]+): ([\s\S]*)$/, (m) => t("system.permissionFor", { name: m[1], detail: m[2] })],
    [/^\[error\] @([a-z0-9-]+): ([\s\S]*)$/, (m) => t("system.errorFor", { name: m[1], detail: m[2] })],
    [/^\[model\] @([a-z0-9-]+) -> ([\s\S]*)$/, (m) => t("system.modelFor", { name: m[1], model: m[2] })],
    [/^\[plan\] ([\s\S]*)$/, (m) => t("system.planSet", { summary: m[1] })],
    [/^\[done\] ([\s\S]*)$/, (m) => t("system.doneSummary", { summary: m[1] })],
    // The queen's decision on a report. The plugin posted "[review] TASK-x
    // accepted" and the panel had no rule for it, so the board showed that
    // sentence in English whatever the colony's language.
    [
      /^\[review\] ([A-Z0-9][A-Z0-9-]*) (accepted|sent back)(?:: ([\s\S]*))?$/,
      (m) => {
        if (m[2] === "accepted") return t("system.reviewAccepted", { id: m[1] });
        return m[3] ? t("system.reviewReworkNote", { id: m[1], note: m[3] }) : t("system.reviewRework", { id: m[1] });
      },
    ],
    [/^\[colony\] start acknowledged$/, () => t("system.startAck")],
  ];
  for (const [pattern, render] of rules) {
    const match = text.match(pattern);
    if (match) return render(match);
  }
  const prefix = text.match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
  if (prefix) {
    const key = `system.${prefix[1]}`;
    const label = t(key);
    if (label !== key) return `[${label}] ${prefix[2]}`;
  }
  return text;
}
