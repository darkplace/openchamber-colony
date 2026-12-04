/**
 * Screenshot lines in a worker's report or board post.
 *
 * The convention comes from Antigravity's swarm_pane skill and is deliberately
 * plain text: `Screenshot: <absolute path> | what changed`. A worker writes it
 * on its own line; the panel turns those lines into a timeline. Nothing else is
 * parsed, and the prose keeps working when the line is dropped.
 */

export type Shot = {
  path: string;
  caption: string;
};

/** Extensions the panel can show. SVG is left out on purpose: it is markup. */
const IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;
const SHOT_RE = /^\s*Screenshot:\s*(\S+?)(?:\s*\|\s*(.*))?\s*$/i;
/** One post rarely shows more than a handful of steps; more is a dump. */
const MAX_SHOTS = 6;
const CAPTION_MAX = 80;

export function parseShots(text: string): Shot[] {
  const shots: Shot[] = [];
  for (const line of String(text ?? "").split("\n")) {
    if (shots.length >= MAX_SHOTS) break;
    const match = SHOT_RE.exec(line);
    if (!match) continue;
    const path = match[1];
    // Only absolute, local image files: the panel must not fetch URLs, and a
    // relative path has no meaning from a worker's worktree.
    if (!path.startsWith("/") || !IMAGE_RE.test(path)) continue;
    shots.push({ path, caption: (match[2] ?? "").trim().slice(0, CAPTION_MAX) });
  }
  return shots;
}

/** The text without its screenshot lines, for posts that show shots separately. */
export function stripShots(text: string): string {
  return String(text ?? "")
    .split("\n")
    .filter((line) => !SHOT_RE.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** One line for a compact post: the prose, shots implied. */
export function compactShot(text: string): string {
  return stripShots(text).replace(/\s*\n\s*/g, " ").trim();
}
