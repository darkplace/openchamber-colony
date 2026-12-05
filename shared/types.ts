import type { ColonyModels } from "./models.ts";

export type ColonyRole = "queen" | "worker" | "verifier" | "monitor";

export type MemberStatus =
  | "starting"
  | "working"
  | "waiting"
  | "stopped"
  | "retired"
  | "failed";

export type Member = {
  name: string;
  role: ColonyRole;
  sessionID: string;
  parentID?: string;
  worktree?: string;
  branch?: string;
  agent: string;
  model?: string;
  color?: string;
  task?: string;
  status: MemberStatus;
  createdAt: number;
  updatedAt: number;
  retiredAt?: number;
  lastPostSeq?: number;
  lastReport?: string;
  /**
   * When `lastReport` was written. A task sent back for rework keeps the old
   * report on the member, so the timestamp is what tells the current round's
   * report from a rejected one.
   */
  lastReportAt?: number;
  /**
   * When this member last started a turn. Absent means the brief was never
   * delivered: the session reads idle from the moment it is created, and that
   * is not the death the task reconciliation is looking for.
   */
  lastTurnAt?: number;
  /** Stable task this member owns; survives retirement and reassignment. */
  taskID?: string;
  /**
   * What the member and its task were before the last retire, so it can be
   * undone. Overwritten on each retire and cleared when the undo runs: a member
   * can be retired, restored and retired again, and the field never grows.
   */
  beforeRetire?: {
    status: MemberStatus;
    taskStatus?: TaskStatus;
    taskNote?: string;
    at: number;
  };
};

export type TaskStatus = "todo" | "doing" | "review" | "done" | "cancelled";

export type TaskOutcome = "completed" | "partial" | "blocked";

export type TaskReport = {
  outcome: TaskOutcome;
  summary: string;
  files: string[];
  tests: Array<{ name: string; result: "passed" | "failed" | "not_run" }>;
  at: number;
};

export type Task = {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  owner?: string;
  createdBy: "queen" | "panel";
  createdAt: number;
  updatedAt: number;
  reportedAt?: number;
  reviewedAt?: number;
  reviewNote?: string;
  report?: TaskReport;
};

export type PostKind = "post" | "system" | "report" | "error" | "permission";

export type Post = {
  seq: number;
  ts: number;
  from: string;
  kind: PostKind;
  text: string;
  mentions: string[];
};

export type PlanStep = {
  id: string;
  title: string;
  status: "todo" | "doing" | "done" | "blocked";
  owner?: string;
};

/**
 * A group of work by the outcome it delivers, never by agent. Antigravity's
 * swarm_pane calls these threads; the Graph draws one hex per thread and the
 * members of it hang underneath.
 */
export type PlanThread = {
  id: string;
  title: string;
  /** One sentence on what this group delivers. */
  goal?: string;
  /** Worker names that belong to it. */
  tasks: string[];
};

export type ColonyPlan = {
  goal?: string;
  /** Four to eight words for the Overview header. */
  title?: string;
  /** At most twelve words under the title. */
  line?: string;
  steps: PlanStep[];
  threads?: PlanThread[];
  updatedAt?: number;
};

export type ColonyState = {
  version: 2;
  id: string;
  projectID: string;
  projectDir: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  status: "active" | "done";
  queen: {
    sessionID: string;
    title: string;
    model?: string;
    /** Agent the session had before it was bound as queen; restored on close. */
    previousAgent?: string;
  } | null;
  members: Record<string, Member>;
  board: Post[];
  plan: ColonyPlan;
  tasks: Task[];
  /** Last observed per-session usage; refreshed with the session state. */
  usage?: Record<string, SessionUsage>;
  /**
   * What each session had already spent when the colony took it over. The
   * overview reports usage minus this, so a colony's figure is its own work.
   */
  usageBase?: Record<string, UsageBaseline>;
  seq: number;
};

/**
 * What a session had already spent when this colony started using it.
 *
 * OpenCode's session totals are cumulative for the whole session, and the
 * queen's session is the user's own chat: bound to a colony, it still carries
 * every token spent in it before. Measured on a real colony, 99.8% of the
 * "colony spend" was the chat's history, not the colony's work.
 */
export type UsageBaseline = {
  cost?: number;
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
};

export type SessionUsage = {
  cost?: number;
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cache?: { read?: number; write?: number };
  };
};

export type ColonyCounts = {
  members: number;
  active: number;
  waiting: number;
  retired: number;
  posts: number;
};

export type ColonySnapshot = ColonyState & {
  counts: ColonyCounts;
  bridge?: { port: number; canonical: string; projectID: string };
  /** Per-project model defaults, owned by the user. */
  models?: ColonyModels;
};

export type BridgeInfo = {
  port: number;
  token: string;
  directory: string;
  canonical: string;
  projectID: string;
  pid: number;
  startedAt: number;
};

export type ToolResult = { content: string };
