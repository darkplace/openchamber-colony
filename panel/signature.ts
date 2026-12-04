import type { ColonySnapshot } from "../shared/types.ts";

/**
 * What the panel is showing, as one cheap string, so a poll can decide whether
 * anything the eye can see has moved.
 *
 * A ten-second poll that rebuilds the tree makes the board look like it reloads
 * and throws away scroll, focus and open state, so the repaint waits for a real
 * change. That is why this must name everything the panel draws.
 *
 * The pending questions belong here and were missing. They do not live in the
 * colony state: a question lives in the host and in the panel's own list, so
 * answering one changed nothing in this string and the answered question stayed
 * on screen. Measured in the preview: the answer was sent, the service dropped
 * the question, and its row was still there.
 */
export function signatureOf(
  state: ColonySnapshot | null,
  questions: ReadonlyArray<{ formId: string; at: number }>,
  phase: string,
  errorText: string,
  starting: boolean,
): string {
  const pending = questions.map((q) => `${q.formId}:${q.at}`).join(",");
  // Phase belongs here even with no state. Without it, "still loading" and
  // "ready, and there is no colony" produced the same string, so the poll saw
  // no change and never painted the empty state: measured in a clean 2.8.3
  // host, the header read "Aún sin colonia" and the body stayed blank forever.
  if (!state) return `none~${phase}~${errorText}~${starting ? "waiting" : "ready"}~${pending}`;
  const members = Object.values(state.members)
    .map((m) => `${m.name}:${m.status}:${m.taskID ?? ""}`)
    .join("|");
  const tasks = (state.tasks ?? []).map((t) => `${t.id}:${t.status}:${t.report?.outcome ?? ""}`).join("|");
  const lastPost = state.board[state.board.length - 1];
  // Usage belongs here: the snapshot carries fresh cost and tokens on every
  // read, but nothing else in this string moves while a turn runs, so the panel
  // skipped the repaint and the reader kept the number from the first paint.
  // Measured in a real colony: "0.00 · 0%" stayed on screen through a whole run.
  // Rounded, because a repaint for a sub-cent difference is not a change a
  // reader can see.
  const usage = Object.entries(state.usage ?? {})
    .map(([sessionID, entry]) => {
      const tokens = entry?.tokens ?? {};
      const cache = tokens.cache ?? {};
      return `${sessionID}:${(entry?.cost ?? 0).toFixed(4)}:${tokens.input ?? 0}:${tokens.output ?? 0}:${cache.read ?? 0}:${cache.write ?? 0}`;
    })
    .sort()
    .join("|");
  return [
    phase,
    errorText,
    starting ? "waiting" : "ready",
    state.status,
    state.counts.active,
    state.counts.waiting,
    state.board.length,
    lastPost ? `${lastPost.seq}:${lastPost.ts}` : "",
    members,
    tasks,
    `${state.plan.title ?? ""}|${state.plan.line ?? ""}|${(state.plan.threads ?? []).length}`,
    JSON.stringify(state.models ?? null),
    usage,
    pending,
  ].join("~");
}
