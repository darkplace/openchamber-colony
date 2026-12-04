/**
 * Token-economy helpers. Every board read ends up in a model's context, so the
 * defaults are deliberately small: the agent asks for more when it needs it.
 */

export const POST_PREVIEW_CHARS = 280;
export const POST_FULL_MAX = 4_000;
export const READ_DEFAULT_LIMIT = 10;
export const STATUS_POST_LIMIT = 5;
/** Screenshot lines a clipped post keeps; the rest are implied by "…". */
export const POST_SHOTS_KEPT = 2;

import { stripShots } from "./shots.ts";

export function clip(value: string, max: number): string {
  const text = String(value ?? "");
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}

export type CompactPost = {
  seq: number;
  ts: number;
  from: string;
  kind: string;
  text: string;
  chars?: number;
  /** Absolute paths of the screenshots this post flagged, if any. */
  shots?: string[];
};

/**
 * A board post with its body clipped; `chars` marks the original length.
 *
 * Screenshot lines are long and carry no meaning to a model reading the board
 * (it cannot see the file), so they are dropped from the body and reduced to
 * their paths. The panel shows the images instead.
 */
export function compactPost(
  post: { seq: number; ts: number; from: string; kind: string; text: string },
  max = POST_PREVIEW_CHARS,
  shots: string[] = [],
): CompactPost {
  const raw = String(post.text ?? "");
  const text = clip(shots.length > 0 ? stripShots(raw) : raw, max);
  const chars = raw.length;
  return {
    seq: post.seq,
    ts: post.ts,
    from: post.from,
    kind: post.kind,
    text,
    ...(text.length < chars ? { chars } : {}),
    ...(shots.length > 0 ? { shots: shots.slice(0, POST_SHOTS_KEPT) } : {}),
  };
}
