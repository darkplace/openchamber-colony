/**
 * Colonies visible from this host, across project directories.
 *
 * The panel asks for one directory and used to see only that project's colony,
 * so a colony in a worktree, a sandbox or a clone was invisible. The service
 * already knows every bridge, so it can answer the wider question: which
 * colonies exist right now, and which one belongs to the directory in front of
 * the user.
 */

export type ColonySummary = {
  projectID: string;
  directory: string;
  canonical: string;
  /** Port of the bridge that answered, so the panel can address it again. */
  port: number;
  id: string;
  title: string;
  status: "active" | "done";
  queenSessionID: string | null;
  /** Header text: plan title, else line, else goal. */
  headline: string;
  counts: { active: number; waiting: number; posts: number; tasks: number; open: number };
  /** Members of a closed colony are history, not activity. */
  updatedAt: number;
  /** The colony the requested directory owns. Exactly one entry has this. */
  current: boolean;
};

type SnapshotLike = {
  id?: unknown;
  projectID?: unknown;
  projectDir?: unknown;
  title?: unknown;
  status?: unknown;
  updatedAt?: unknown;
  queen?: { sessionID?: unknown } | null;
  plan?: { title?: unknown; line?: unknown; goal?: unknown };
  counts?: { active?: unknown; waiting?: unknown; posts?: unknown };
  tasks?: Array<{ status?: unknown }>;
};

/** One line of text, never a paragraph. */
function clipText(value: string, max: number): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** A colony worth listing: it has a queen and an id, active or closed. */
export function summarize(input: {
  state: SnapshotLike | null;
  projectID: string;
  directory: string;
  canonical: string;
  port: number;
  current: boolean;
}): ColonySummary | null {
  const state = input.state;
  if (!state || typeof state.id !== "string" || !state.id) return null;
  const queenSessionID = typeof state.queen?.sessionID === "string" ? state.queen.sessionID : null;
  if (!queenSessionID) return null;
  const plan = state.plan ?? {};
  // A row in "running elsewhere" shows one line, so the headline is one line:
  // a title if the plan has one, else the goal's first sentence, clipped. The
  // full goal fell through here and painted 200 characters out of its frame.
  const goal = str(plan.goal);
  const firstSentence = goal.split(/(?<=[.!?])\s/)[0] ?? goal;
  const headline = clipText(str(plan.title) || str(plan.line) || firstSentence || str(state.title, "Colony"), 140);
  const tasks = Array.isArray(state.tasks) ? state.tasks : [];
  const open = tasks.filter((task) => task.status !== "done" && task.status !== "cancelled").length;
  const closed = state.status === "done";
  return {
    projectID: input.projectID,
    directory: input.directory,
    canonical: input.canonical,
    port: input.port,
    id: state.id,
    title: str(state.title, "Colony"),
    status: state.status === "done" ? "done" : "active",
    queenSessionID,
    headline,
    counts: {
      // A closed colony's roster is archived: counting them as "working"
      // would make every finished run look like it is still going.
      active: closed ? 0 : num(state.counts?.active),
      waiting: closed ? 0 : num(state.counts?.waiting),
      posts: num(state.counts?.posts),
      tasks: tasks.length,
      open,
    },
    updatedAt: num(state.updatedAt),
    current: input.current,
  };
}

/** Active first, then most recently touched; the current directory always leads. */
/**
 * The list the panel shows: this project's colony, and the ones still running
 * elsewhere.
 *
 * A closed colony used to travel too, so a fresh host with one project open
 * listed two finished runs from folders the user had never opened, under the
 * heading "Running elsewhere". A finished run is history; the panel already
 * treats it that way when it refuses to rejoin one.
 */
export function rankSummaries(list: ColonySummary[]): ColonySummary[] {
  return [...list]
    .filter((colony) => colony.current || colony.status !== "done")
    .sort((a, b) => {
      if (a.current !== b.current) return a.current ? -1 : 1;
      if (a.status !== b.status) return a.status === "active" ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
}
