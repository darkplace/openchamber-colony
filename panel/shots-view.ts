import type { Post } from "../shared/types.ts";
import { parseShots, type Shot } from "../shared/shots.ts";

export type TimelineShot = Shot & {
  seq: number;
  ts: number;
  from: string;
  /** Data URL once the service answered, or null while loading / on failure. */
  src: string | null;
  failed?: boolean;
};

/**
 * Screenshots flagged on the board, oldest first. The board is already the
 * order of events, so a post's line position is its place in the timeline.
 */
export function timelineShots(posts: Post[]): TimelineShot[] {
  const out: TimelineShot[] = [];
  for (const post of posts) {
    for (const shot of parseShots(post.text)) {
      out.push({ ...shot, seq: post.seq, ts: post.ts, from: post.from, src: null });
    }
  }
  return out;
}

/**
 * The service answers raw bytes; the panel turns them into a data URL so the
 * image survives the iframe's CSP without widening it.
 */
export function toDataUrl(type: string, base64: string): string {
  return `data:${type};base64,${base64}`;
}

export function imageTypeFor(path: string): string {
  const ext = path.toLowerCase().split(".").pop() ?? "";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}
