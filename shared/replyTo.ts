import type { Post } from "./types.ts";

/**
 * The post a message answers, when the board can know it for a fact.
 *
 * A post says who it is addressed to (`mentions`) and who wrote it (`from`).
 * The colony answers the queen, and a worker answers the message that named it.
 * So the candidate is the earlier post that mentioned this author.
 *
 * Two candidates means two possible answers, and the panel cannot pick one
 * without guessing. It returns null then, rather than showing a guess as a fact:
 * the graph draws this relationship as an edge, and the board is the only place
 * it would otherwise be lost, so it is worth showing exactly when it is certain.
 */
export function replyTarget(post: Post, board: ReadonlyArray<Post>): Post | null {
  if (post.from === "system" || post.from === "panel") return null;
  let found: Post | null = null;
  for (const other of board) {
    if (other.seq >= post.seq) break;
    if (other.from === post.from) continue;
    if (!other.mentions.includes(post.from)) continue;
    // A second candidate makes it ambiguous: stop and answer nothing.
    if (found) return null;
    found = other;
  }
  return found;
}
