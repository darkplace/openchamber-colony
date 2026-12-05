import type {
  Member,
  MemberStatus,
  Post,
  PostKind,
  ColonyCounts,
  ColonyPlan,
  ColonySnapshot,
  ColonyState,
} from "../../shared/types.ts";
import fs from "node:fs/promises";
import path from "node:path";
import { normalizeModels, parseModelRef, type ColonyModels, type ModelsConfig } from "../../shared/models.ts";
import { fitToStorage } from "./storage-fit.ts";
import { normalizeLanguage } from "../../shared/language.ts";
import type { MessageLike, PluginContext, SessionInfo } from "./types.ts";

const BOARD_MAX = 200;
const TEXT_MAX = 4_000;

const queues = new Map<string, Promise<unknown>>();

function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  queues.set(key, next.catch(() => undefined));
  return next;
}

function activeKey(projectID: string): string {
  return `colony/${projectID}/active`;
}

function modelsKey(projectID: string): string {
  return `colony/${projectID}/models`;
}

/** Versionable, human-editable copy of the project's model choice. */
export function modelsFilePath(projectDir: string): string {
  return path.join(projectDir, ".openchamber", "colony.json");
}

type ModelsFile = {
  version?: number;
  models?: {
    queen?: string;
    worker?: string;
    rotation?: string[];
  };
  /**
   * Language the colony writes its prose in. It lives beside the models so a
   * clone that carries `.openchamber/colony.json` starts in the same language.
   */
  language?: string;
  /**
   * Whether the decision model is on. Where it goes is OpenChamber's decision,
   * so the file carries the switch and nothing else.
   */
  decision?: { enabled?: boolean };
};

function fromFile(raw: unknown): ColonyModels | null {
  if (!raw || typeof raw !== "object") return null;
  const models = (raw as ModelsFile).models;
  if (!models || typeof models !== "object") return null;
  const rotation = Array.isArray(models.rotation)
    ? models.rotation
        .map((item) => parseModelRef(item))
        .filter((item): item is NonNullable<ReturnType<typeof parseModelRef>> => Boolean(item))
        .slice(0, 8)
    : [];
  const queen = parseModelRef(models.queen);
  const worker = parseModelRef(models.worker);
  if (!queen && !worker && rotation.length === 0) return null;
  return { queen, worker, rotation };
}

function toFile(models: ColonyModels, keep: Record<string, unknown> = {}): ModelsFile {
  // `keep` is whatever else the file already held. The models are one part of
  // `.openchamber/colony.json`; rebuilding the file from this function alone
  // deleted the language and the decision switch every time the queen saved a
  // model, which is why both "reset themselves".
  return {
    ...(keep as ModelsFile),
    version: 1,
    models: {
      ...(models.queen ? { queen: `${models.queen.providerID}/${models.queen.modelID}${models.queen.variant ? `#${models.queen.variant}` : ""}` } : {}),
      ...(models.worker ? { worker: `${models.worker.providerID}/${models.worker.modelID}${models.worker.variant ? `#${models.worker.variant}` : ""}` } : {}),
      rotation: models.rotation.map((item) => `${item.providerID}/${item.modelID}${item.variant ? `#${item.variant}` : ""}`),
    },
  };
}

function stateKey(projectID: string, colonyID: string): string {
  return `colony/${projectID}/${colonyID}/state`;
}

function isState(value: unknown): value is ColonyState {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<ColonyState>;
  const version = (value as { version?: unknown }).version;
  return (
    (version === 1 || version === 2) &&
    typeof state.id === "string" &&
    typeof state.projectID === "string" &&
    typeof state.projectDir === "string" &&
    typeof state.title === "string" &&
    typeof state.createdAt === "number" &&
    typeof state.updatedAt === "number" &&
    (state.status === "active" || state.status === "done") &&
    (state.queen === null || (typeof state.queen === "object" && typeof state.queen.sessionID === "string")) &&
    Boolean(state.members) &&
    typeof state.members === "object" &&
    Array.isArray(state.board) &&
    Boolean(state.plan) &&
    typeof state.plan === "object" &&
    Array.isArray(state.plan.steps) &&
    typeof state.seq === "number"
  );
}

/**
 * v1 → v2: the task list is new. Existing states are valid without it, so the
 * upgrade is additive and never rewrites history.
 */
function normalizeState(state: ColonyState): ColonyState {
  return {
    ...state,
    version: 2,
    tasks: Array.isArray(state.tasks) ? state.tasks : [],
    usage: state.usage && typeof state.usage === "object" ? state.usage : {},
  };
}

function trimText(text: string): string {
  const clean = String(text ?? "").replace(/\u0000/g, "").trim();
  return clean.length > TEXT_MAX ? `${clean.slice(0, TEXT_MAX - 1)}…` : clean;
}

/**
 * A colony that still owns its sessions: it exists and has not been closed.
 *
 * A closed colony is history, not a role. Its queen session is the user's
 * session again, so every gate that would bind or restrict a session asks
 * this first instead of testing that a colony merely exists.
 */
export function isLiveColony(state: ColonyState | null): boolean {
  return state !== null && state.status !== "done";
}

export function parseMentions(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/(?:^|[^\w@])@([a-z][a-z0-9-]{0,23})\b/gi)) {
    found.add(match[1].toLowerCase());
  }
  return [...found];
}

export function newColonyId(): string {
  return `colony-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export class ColonyStore {
  state: ColonyState | null = null;

  constructor(
    private readonly ctx: PluginContext,
    readonly projectID: string,
    readonly projectDir: string,
  ) {}

  async init(): Promise<void> {
    const active = await this.ctx.storage.get(activeKey(this.projectID));
    if (typeof active !== "string") {
      this.state = null;
      return;
    }
    const raw = await this.ctx.storage.get(stateKey(this.projectID, active));
    this.state = isState(raw) ? normalizeState(raw) : null;
  }

  async reload(): Promise<void> {
    await this.init();
  }

  /**
   * Per-project model defaults. They live outside the run so a new colony
   * starts with the user's last choice instead of the host default.
   */
  async models(): Promise<ColonyModels> {
    const stored = normalizeModels(await this.ctx.storage.get(modelsKey(this.projectID)));
    // The project file wins over nothing: it is the versionable copy, so a
    // clone that carries it starts configured. A value set in the panel also
    // writes it, so both stay in step.
    const file = await this.readModelsFile();
    if (file) return file;
    return stored;
  }

  async saveModels(models: ColonyModels): Promise<ColonyModels> {
    const next: ModelsConfig = { ...normalizeModels(models), version: 1, updatedAt: Date.now() };
    await this.ctx.storage.set(modelsKey(this.projectID), next);
    await this.writeModelsFile(next);
    return next;
  }

  /**
   * The language saved for this project, from the same file the models live in.
   *
   * Read fresh on every turn rather than cached: the panel writes it while the
   * plugin is running, and a colony that keeps speaking yesterday's language
   * until a restart is a bug the user cannot explain.
   */
  async language(): Promise<string> {
    try {
      const raw = JSON.parse(await fs.readFile(modelsFilePath(this.projectDir), "utf8")) as ModelsFile;
      return normalizeLanguage(raw.language);
    } catch {
      return "en";
    }
  }

  /**
   * Whether the decision model is on for this project.
   *
   * Read fresh: the panel writes it while the colony runs, and a queen that
   * keeps consulting a model the user switched off is a bug nobody could
   * explain.
   */
  async decisionEnabled(): Promise<boolean> {
    try {
      const raw = JSON.parse(await fs.readFile(modelsFilePath(this.projectDir), "utf8")) as ModelsFile;
      return raw.decision?.enabled === true;
    } catch {
      return false;
    }
  }

  /** Best effort: a read-only checkout must still work from storage. */
  async readModelsFile(): Promise<ColonyModels | null> {
    try {
      const raw = JSON.parse(await fs.readFile(modelsFilePath(this.projectDir), "utf8"));
      return fromFile(raw);
    } catch {
      return null;
    }
  }

  private async writeModelsFile(models: ColonyModels): Promise<void> {
    try {
      const file = modelsFilePath(this.projectDir);
      await fs.mkdir(path.dirname(file), { recursive: true });
      // Read first: the language and the decision switch live in this same
      // file and must survive a model change.
      let keep: Record<string, unknown> = {};
      try {
        keep = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
      } catch {
        keep = {};
      }
      await fs.writeFile(file, `${JSON.stringify(toFile(models, keep), null, 2)}\n`, "utf8");
    } catch (error) {
      console.error("[colony] could not write .openchamber/colony.json", error);
    }
  }

  /**
   * Drop the states of earlier runs of this project, keeping the newest few.
   *
   * The host gives the extension 2 MiB and 2,000 keys. Every colony used to
   * leave its full state behind (a real one reached 63 KB trimmed), so around
   * 33 runs filled the namespace and the next write would be refused: the
   * colony would stop saving with no visible cause. The active run is never
   * touched, and a failure to prune is logged, never fatal.
   */
  private pruned: string | null = null;

  private async pruneStates(keep = 3): Promise<void> {
    if (!this.state) return;
    // Once per colony: `save` runs on every change, and a scan on each of them
    // is a storage read on a path that must stay cheap.
    if (this.pruned === this.state.id) return;
    this.pruned = this.state.id;
    const prefix = `colony/${this.projectID}/`;
    try {
      const found = await this.ctx.storage.scan({ prefix, limit: 200 });
      const states = found.entries
        .filter((entry) => entry.key.endsWith("/state"))
        .map((entry) => entry.key)
        .filter((key) => key !== stateKey(this.projectID, this.state!.id))
        // A colony id carries its creation time in base36, so the lexical order
        // is the order they were created in.
        .sort();
      const stale = states.slice(0, Math.max(0, states.length - keep));
      for (const key of stale) await this.ctx.storage.remove(key);
    } catch (error) {
      console.error("[colony] could not prune old colonies", error);
    }
  }

  private async save(): Promise<void> {
    if (!this.state) return;
    // The host stores one value up to 65,536 bytes. A colony is one value, and
    // a real run reached 78,785 bytes: the write was refused after the change
    // had already been applied in memory. The state is trimmed here, at the one
    // place that writes it, so the stored state is always accepted.
    const fitted = fitToStorage(this.state);
    if (fitted.dropped > 0) {
      this.state = fitted.value;
    }
    await this.ctx.storage.set(stateKey(this.projectID, this.state.id), this.state);
    await this.ctx.storage.set(activeKey(this.projectID), this.state.id);
    await this.pruneStates();
  }

  /**
   * Apply a change and store it, unless nothing changed.
   *
   * Every mutate wrote, and `refresh()` runs on every read: reading the state
   * stored it twice, which emitted a change, which made the panel read again.
   * A colony that sat idle wrote to storage in a loop.
   *
   * The comparison is on the serialized value, because the caller mutates the
   * shared object in place and there is no cheaper signal that the result is
   * the same. The state is bounded, so this is a hash of a few kilobytes.
   */
  async mutate<T>(fn: (state: ColonyState) => T | Promise<T>): Promise<T> {
    return enqueue(this.projectID, async () => {
      await this.reload();
      if (!this.state) throw new Error("No active colony. Start one first.");
      // `usage` is derived from the host on every read, so it is excluded from
      // the comparison: a refresh that only updated cost and tokens must not
      // count as a change worth storing.
      const before = JSON.stringify(this.state, (key, value) => (key === "usage" ? undefined : value));
      const result = await fn(this.state);
      if (this.state.board.length > BOARD_MAX) {
        this.state.board = this.state.board.slice(-BOARD_MAX);
      }
      if (JSON.stringify(this.state, (key, value) => (key === "usage" ? undefined : value)) === before) return result;
      this.state.updatedAt = Date.now();
      await this.save();
      return result;
    });
  }

  async ensure(title: string, goal?: string): Promise<ColonyState> {
    return enqueue(this.projectID, async () => {
      await this.reload();
      if (this.state) return this.state;
      const now = Date.now();
      const id = newColonyId();
      const plan: ColonyPlan = { goal: goal?.trim() || undefined, steps: [], updatedAt: now };
      const state: ColonyState = {
        version: 2,
        id,
        projectID: this.projectID,
        projectDir: this.projectDir,
        title: title.trim() || "Colony",
        createdAt: now,
        updatedAt: now,
        status: "active",
        queen: null,
        members: {},
        board: [],
        plan,
        tasks: [],
        seq: 0,
      };
      this.state = state;
      await this.save();
      return state;
    });
  }

  async clear(): Promise<void> {
    await enqueue(this.projectID, async () => {
      await this.ctx.storage.remove(activeKey(this.projectID));
      this.state = null;
    });
  }

  addPost(state: ColonyState, from: string, kind: PostKind, text: string): Post {
    const clean = trimText(text);
    const mentions = parseMentions(clean);
    const post: Post = {
      seq: ++state.seq,
      ts: Date.now(),
      from,
      kind,
      text: clean,
      mentions,
    };
    state.board.push(post);
    if (state.board.length > BOARD_MAX) state.board = state.board.slice(-BOARD_MAX);
    state.updatedAt = post.ts;
    return post;
  }

  member(state: ColonyState, name: string): Member | undefined {
    return state.members[name.toLowerCase()];
  }

  memberBySession(state: ColonyState, sessionID: string): Member | undefined {
    return Object.values(state.members).find((member) => member.sessionID === sessionID);
  }

  roleOf(state: ColonyState, sessionID: string): "queen" | Member | null {
    if (state.queen?.sessionID === sessionID) return "queen";
    return this.memberBySession(state, sessionID) ?? null;
  }

  async snapshot(bridge?: { port: number; canonical: string; projectID: string }): Promise<ColonySnapshot> {
    // `usage` is derived from the host and never written to storage, because it
    // changes on every read and storing it would make an idle colony write in a
    // loop. Reloading here threw it away: `state()` refreshes it and then this
    // call replaced the state with the stored copy, so every snapshot carried
    // `usage: {}` and the overview showed $0.00 on a colony that had spent.
    // A caller that needs the stored copy reloads first; this only loads when
    // nothing is in memory yet.
    if (!this.state) await this.reload();
    if (!this.state) {
      const empty: ColonyState = {
        version: 2,
        id: "",
        projectID: this.projectID,
        projectDir: this.projectDir,
        title: "Colony",
        createdAt: 0,
        updatedAt: 0,
        status: "active",
        queen: null,
        members: {},
        board: [],
        plan: { steps: [] },
        tasks: [],
        seq: 0,
      };
      return { ...empty, counts: emptyCounts(), bridge, models: await this.models() };
    }
    const copy = JSON.parse(JSON.stringify(this.state)) as ColonyState;
    const models = await this.models();
    return { ...copy, counts: countsOf(copy), bridge, models };
  }

  async refresh(): Promise<void> {
    if (!this.state) return;
    const sessions: Array<{ key: "queen" | string; sessionID: string }> = [];
    if (this.state.queen) sessions.push({ key: "queen", sessionID: this.state.queen.sessionID });
    for (const member of Object.values(this.state.members)) {
      sessions.push({ key: member.name, sessionID: member.sessionID });
    }
    const infos = new Map<string, SessionInfo | null>();
    const usage: Record<string, { cost?: number; tokens?: SessionInfo["tokens"] }> = {};
    await Promise.all(
      sessions.map(async ({ sessionID }) => {
        try {
          const info = await this.ctx.session.get({ sessionID });
          infos.set(sessionID, info);
          // Session totals are cumulative for the session. The queen's session
          // is the user's chat, so its lifetime cost is not this colony's: the
          // difference from where it stood when the colony took it is. Measured
          // before this, a fresh colony opened at $3.71 and 744M tokens, of
          // which the five workers together were under a cent.
          const base = this.state?.usageBase?.[sessionID];
          const tokens = info.tokens ?? {};
          usage[sessionID] = {
            cost: Math.max(0, (info.cost ?? 0) - (base?.cost ?? 0)),
            tokens: {
              input: Math.max(0, (tokens.input ?? 0) - (base?.input ?? 0)),
              output: Math.max(0, (tokens.output ?? 0) - (base?.output ?? 0)),
              reasoning: tokens.reasoning ?? 0,
              cache: {
                read: Math.max(0, (tokens.cache?.read ?? 0) - (base?.cacheRead ?? 0)),
                write: Math.max(0, (tokens.cache?.write ?? 0) - (base?.cacheWrite ?? 0)),
              },
            },
          };
        } catch {
          infos.set(sessionID, null);
        }
      }),
    );
    const snapshotUsage = usage;
    await this.mutate((state) => {
      state.usage = snapshotUsage;
      for (const { key, sessionID } of sessions) {
        const info = infos.get(sessionID);
        if (key === "queen") {
          if (!info && state.queen) state.queen = { ...state.queen };
          continue;
        }
        const member = state.members[key];
        if (!member) continue;
        if (!info) {
          // The session is gone: the member is stopped, and its task must not
          // stay in `doing` with nobody to finish it.
          if (member.status !== "retired") {
            member.status = "stopped";
            member.updatedAt = Date.now();
          }
          reconcileTask(state, member, member.updatedAt);
          continue;
        }
        member.worktree = info.location?.directory ?? member.worktree;
        // The host sends `model.id`; falling back keeps an older shape working.
        const modelID = info.model?.modelID ?? info.model?.id;
        member.model = info.model?.providerID && modelID ? `${info.model.providerID}/${modelID}` : member.model;
        const nextStatus = statusOf(info, member.status);
        if (nextStatus !== member.status) {
          member.status = nextStatus;
          member.updatedAt = Date.now();
        }
        reconcileTask(state, member, member.updatedAt);
      }
    });
  }

  async lastAssistantText(sessionID: string): Promise<string | null> {
    try {
      const messages = (await this.ctx.session.context({ sessionID })) as MessageLike[];
      const roleOf = (message: MessageLike): string | undefined =>
        message.info?.role ?? message.info?.type ?? message.type;
      // Everything below the last compaction is the history it summarised: the
      // model no longer sees it, and the summariser wrote its own turn there.
      // Measured on 2.4.4 (newest first): idle, compaction, idle, assistant,
      // assistant, user. Walking backwards reaches the summariser's assistant
      // turn BEFORE the compaction entry, so a guard written as "stop when you
      // see a compaction" never fires and the report becomes the summary's
      // reasoning. The rule is about age, not order of the walk.
      let olderThanCompaction = -1;
      for (let i = 0; i < messages.length; i += 1) {
        if (roleOf(messages[i]) === "compaction") olderThanCompaction = i;
      }
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const message = messages[i];
        // OpenCode 2.4 returns flat records ({ type: "assistant", content }),
        // while older builds nested them under info/parts. Accept both.
        const role = roleOf(message);
        if (olderThanCompaction >= 0 && i >= olderThanCompaction) continue;
        if (role === "compaction") continue;
        if (role !== "assistant") continue;
        const parts = message.parts ?? message.content ?? [];
        const text = parts
          .filter((part) => part.type === "text" && typeof part.text === "string")
          .map((part) => part.text ?? "")
          .join("\n")
          .trim();
        if (text) return text;
      }
    } catch {
      // A deleted session has no context; the caller keeps the previous report.
    }
    return null;
  }
}

function statusOf(info: SessionInfo, fallback: MemberStatus): MemberStatus {
  // A failure must survive archiving: a worker that died because the provider
  // was unreachable is not "retired" (a deliberate choice), it is broken and
  // the user needs to see why.
  if (info.outcome === "failed") return "failed";
  if (info.time?.archived) return "retired";
  if (info.activity === "running") return "working";
  // time.busy is never cleared when a turn ends: compare it with idle instead
  // of treating its presence as "still working".
  const busy = info.time?.busy ?? 0;
  const idle = info.time?.idle ?? 0;
  if (busy > 0 && busy > idle) return "working";
  if (info.activity === "idle" || idle > 0) return "waiting";
  return fallback;
}

const SETTLED: MemberStatus[] = ["waiting", "stopped", "retired", "failed"];

/**
 * Close a task whose owner is no longer working on it.
 *
 * A worker that dies mid-turn (provider error, steps exhausted, session gone)
 * never calls colony_report: its member settles and its task stayed `doing`
 * forever, with nobody working. The task ledger is reconciled here, on every
 * refresh, instead of waiting for an event a dead turn never sends.
 *
 * A member that reported for this round reached review, because that report is
 * the result the queen asked for. Without one, the task is cancelled with a
 * note that says why: inventing an empty report would look like a worker who
 * answered nothing and hide the death. A report older than the task's last
 * state change belongs to a round the queen sent back for rework, so it is not
 * this round's result and cannot stand in for one.
 */
function reconcileTask(state: ColonyState, member: Member, at: number): void {
  if (!SETTLED.includes(member.status) || !member.taskID) return;
  // A member that never started a turn has not failed: its brief is still in
  // flight, and the session reads idle from the moment it is created. Closing
  // the task here cancelled it at birth.
  if (member.lastTurnAt === undefined) return;
  const task = state.tasks.find((item) => item.id === member.taskID);
  if (!task || task.status !== "doing") return;
  const reportedAt = member.lastReportAt ?? 0;
  const report = reportedAt >= task.updatedAt ? member.lastReport?.trim() : undefined;
  state.tasks = state.tasks.map((item) => {
    if (item.id !== task.id) return item;
    if (report) {
      return {
        ...item,
        status: "review",
        report: { outcome: "completed", summary: report, files: [], tests: [], at },
        reportedAt: at,
        updatedAt: at,
      };
    }
    return {
      ...item,
      status: "cancelled",
      reviewNote: `@${member.name} finished without a report (${member.status})`,
      updatedAt: at,
    };
  });
}

function countsOf(state: ColonyState): ColonyCounts {
  const members = Object.values(state.members);
  return {
    members: members.length,
    // "Active" means working right now. Counting everyone who is not retired
    // made a finished colony read as still busy hours later.
    active: members.filter((member) => member.status === "working" || member.status === "starting").length,
    waiting: members.filter((member) => member.status === "waiting").length,
    retired: members.filter((member) => member.status === "retired").length,
    posts: state.board.length,
  };
}

function emptyCounts(): ColonyCounts {
  return { members: 0, active: 0, waiting: 0, retired: 0, posts: 0 };
}
