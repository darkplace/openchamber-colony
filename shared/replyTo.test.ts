import { describe, expect, test } from "bun:test";
import { replyTarget } from "./replyTo.ts";
import type { Post } from "./types.ts";

function post(seq: number, from: string, mentions: string[] = []): Post {
  return { seq, from, mentions, text: `post ${seq}`, ts: seq * 1000, kind: "post" } as unknown as Post;
}

describe("the board names what a post answers only when it is certain", () => {
  test("a worker answers the post that named it", () => {
    const board = [post(1, "queen", ["parser"]), post(2, "parser", ["queen"])];
    expect(replyTarget(board[1], board)?.seq).toBe(1);
  });

  test("two candidates mean no answer, not a guess", () => {
    // Both the queen and the verifier named @parser, so the reply could be to
    // either. Showing one would state a fact the board does not have.
    const board = [post(1, "queen", ["parser"]), post(2, "verifier", ["parser"]), post(3, "parser", ["queen"])];
    expect(replyTarget(board[2], board)).toBeNull();
  });

  test("a post nobody named it answers nothing", () => {
    const board = [post(1, "queen", ["verifier"]), post(2, "parser", ["queen"])];
    expect(replyTarget(board[1], board)).toBeNull();
  });

  test("only earlier posts count", () => {
    // The one that names @parser comes after its reply, so it cannot be what the
    // reply answers. A later mention must not change the answer either.
    const board = [post(1, "parser", ["queen"]), post(2, "queen", ["parser"]), post(3, "verifier", ["parser"])];
    expect(replyTarget(board[0], board)).toBeNull();
    expect(replyTarget(board[1], board)?.seq).toBe(1);
  });

  test("the panel and the system are not answering anyone", () => {
    const board = [post(1, "queen", ["panel"]), post(2, "panel", ["queen"])];
    expect(replyTarget(board[1], board)).toBeNull();
  });

  test("a post does not answer itself", () => {
    const board = [post(1, "parser", ["parser"])];
    expect(replyTarget(board[0], board)).toBeNull();
  });
});
