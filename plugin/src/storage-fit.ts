/**
 * Keeping a colony inside the host's storage cap.
 *
 * OpenChamber stores one JSON value up to 65,536 bytes (`GUEST_STORAGE_VALUE_BYTES`
 * in `sdk/src/workspace.ts`). A colony is written as one value, and a real run
 * reached 78,785 bytes with 26 board posts and 4 tasks: the write was refused,
 * `mutate` rejected after the work had already been applied in memory, and the
 * stored board stayed behind. `BOARD_MAX = 200` allowed roughly 340 KB, five
 * times the cap, so the limit was never the count.
 *
 * The state is trimmed by measured bytes here, at the one place that writes it.
 * The board is the part that grows without bound, so it is what gets trimmed,
 * oldest first. What was dropped is stated on the board rather than vanishing.
 */
export const STORAGE_VALUE_MAX = 65_536;

/**
 * Headroom for the field this module adds while it trims.
 *
 * The measurement includes the note, so a note that grew the value past the cap
 * would defeat the purpose. One kilobyte is far more than a note needs and far
 * less than a post.
 */
export const TRIM_RESERVE = 1_024;

/** The marker appended to the board when old posts were dropped. */
export const TRIM_NOTE_PREFIX = "[trimmed]";

export type TrimResult<T> = {
  /** The value to store: always `<= STORAGE_VALUE_MAX` bytes of JSON. */
  value: T;
  /** How many board posts were dropped to fit. */
  dropped: number;
};

const bytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

type WithBoard = { board?: unknown[]; seq?: number };

/**
 * Fit a state value into the cap by dropping the oldest board posts.
 *
 * `board` is kept newest-last, the way the code appends to it, so trimming from
 * the front keeps the recent conversation and the sequence number continuous.
 * A state that is over the cap with an empty board cannot be trimmed further;
 * it is returned as is, and the caller has a real problem to report rather than
 * a silent failure.
 */
export function fitToStorage<T extends WithBoard>(state: T, max = STORAGE_VALUE_MAX): TrimResult<T> {
  if (bytesOf(state) <= max) return { value: state, dropped: 0 };

  const board = Array.isArray(state.board) ? state.board : [];
  if (board.length === 0) return { value: state, dropped: 0 };

  const budget = max - TRIM_RESERVE;
  let keep = board.length;
  // Drop from the front until the value fits. A loop over the count, not a
  // binary search: the size per post varies, and the count is bounded by the
  // board length.
  while (keep > 0) {
    const candidate = { ...state, board: board.slice(board.length - keep) };
    if (bytesOf(candidate) <= budget) break;
    keep -= 1;
  }

  const dropped = board.length - keep;
  if (dropped === 0) return { value: state, dropped: 0 };

  const note = `${TRIM_NOTE_PREFIX} ${dropped} older post${dropped === 1 ? "" : "s"} dropped to keep the colony inside the host's storage limit.`;
  const trimmed = {
    ...state,
    board: [...board.slice(board.length - keep), { seq: (state.seq ?? 0) + 1, ts: Date.now(), from: "system", kind: "system", text: note, mentions: [] }],
  };
  return { value: trimmed as T, dropped };
}
