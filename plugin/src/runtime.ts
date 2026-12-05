import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import type { Member, MemberStatus, Post, ColonySnapshot, ColonyState, Task, ToolResult } from "../../shared/types.ts";
import { applyReport, applyReview, newTaskID, normalizeReport, normalizeTaskID, openTasks, type ReportInput, type ReviewDecision } from "../../shared/tasks.ts";
import { POST_FULL_MAX, POST_PREVIEW_CHARS, READ_DEFAULT_LIMIT, STATUS_POST_LIMIT, clip, compactPost, type CompactPost } from "../../shared/compact.ts";
import { parseShots } from "../../shared/shots.ts";
import { catalogFrom, formatModelRef, isValidModel, modelsUnset, normalizeModels, resolveWorkerModel, type ColonyModels, type ModelEntry, type ModelRef } from "../../shared/models.ts";
import { QUEEN_AGENT, WORKER_AGENT, QUEEN_PERMISSIONS, WORKER_PERMISSIONS, ensureAgents } from "./agents.ts";
import { ColonyStore, isLiveColony } from "./store.ts";
import { errorText } from "./bridge.ts";
import { readSettings, resolve, scoreReport } from "../../shared/decision.ts";
import { languageName } from "../../shared/language.ts";
import { authorize } from "./permissions.ts";
import type { PluginContext, PluginEvent, SessionInfo, ToolContext } from "./types.ts";

/**
 * Jev answers with a reason key so the sentence can be written in the colony's
 * language instead of being English by accident.
 */
const REASON_TEXT: Record<string, Record<string, string>> = {
  English: {
    complete: "the task is covered and the evidence is there",
    unverified: "the work may be done, but nothing proves it",
    missing: "part of the task is not addressed",
    failing: "a test or check failed",
    unclear: "the report does not say enough to judge",
  },
  Spanish: {
    complete: "la tarea está cubierta y la evidencia está ahí",
    unverified: "el trabajo puede estar hecho, pero nada lo demuestra",
    missing: "parte de la tarea no está atendida",
    failing: "una prueba o comprobación falló",
    unclear: "el informe no dice lo suficiente para juzgar",
  },
};

const NAME_RE = /^[a-z][a-z0-9-]{0,23}$/;
const RESERVED = new Set(["queen", "all", "panel", "system", "colony"]);
const MAX_WAIT_MS = 120_000;

type AddWorkerInput = {
  name?: string;
  task?: string;
  role?: string;
  model?: string;
  workspace?: string;
  dryRun?: boolean;
  /** True when the panel made the worker, so the queen hears about it. */
  fromPanel?: boolean;
};

function text(value: unknown, max = 4_000): string {
  // String({}) is "[object Object]", which then travels to the panel and is
  // shown to the user. An object has no readable text: take its message when
  // it has one, and otherwise say nothing.
  let raw: string;
  if (typeof value === "string") raw = value;
  else if (value === null || value === undefined) raw = "";
  else if (typeof value === "number" || typeof value === "boolean") raw = String(value);
  else if (typeof value === "object") {
    const message = (value as { message?: unknown }).message;
    raw = typeof message === "string" ? message : "";
  } else raw = "";
  return raw.replace(/\u0000/g, "").trim().slice(0, max);
}

function number(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseModel(value: string | undefined): { providerID: string; modelID: string; variant?: string } | null {
  const raw = value?.trim();
  if (!raw) return null;
  const [ref, variant] = raw.split("#", 2);
  const slash = ref.indexOf("/");
  if (slash <= 0 || slash === ref.length - 1) return null;
  return {
    providerID: ref.slice(0, slash),
    modelID: ref.slice(slash + 1),
    ...(variant ? { variant } : {}),
  };
}

export function refFromSession(model: SessionInfo["model"]): ModelRef | null {
  if (!model?.providerID) return null;
  // The live host reports `id`; older shapes used `modelID`.
  const modelID = model.modelID ?? model.id;
  if (!modelID) return null;
  return {
    providerID: model.providerID,
    modelID,
    // The host fills "default" when no effort was chosen: that is not a
    // variant worth persisting, it is the absence of one.
    ...(model.variant && model.variant !== "default" ? { variant: model.variant } : {}),
  };
}

function normalizeName(value: unknown): string {
  const name = text(value, 32).toLowerCase().replace(/\s+/g, "-");
  if (!NAME_RE.test(name)) throw new Error("Worker name must be kebab-case, 1-24 chars, starting with a letter.");
  if (RESERVED.has(name)) throw new Error(`"${name}" is reserved.`);
  return name;
}

function roleOfMember(role: string | undefined): Member["role"] {
  if (role === "verifier" || role === "monitor") return role;
  return "worker";
}

function colorOf(role: Member["role"]): string {
  if (role === "verifier") return "#7bc96f";
  if (role === "monitor") return "#9b7bd4";
  return "#e0a84f";
}

function memberSummary(member: Member): string {
  const worktree = member.worktree ? ` worktree=${member.worktree}` : "";
  return `@${member.name} (${member.role}, ${member.status})${worktree}`;
}

export class ColonyRuntime {
  private bridge: { port: number; canonical: string; projectID: string } | null = null;
  private onChange: (() => void) | null = null;
  private permissionSeen = new Set<string>();
  private pendingWakes: string[] = [];
  private wakeTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeWindowStart = 0;
  private wakeCount = 0;
  private stopped = false;

  constructor(
    private readonly ctx: PluginContext,
    readonly store: ColonyStore,
    readonly canonical: boolean,
  ) {}

  /** The project's prose language, kept for the synchronous prompt hook. */
  private language = "en";

  /**
   * The prompt hook must answer synchronously, so the language is read once and
   * refreshed whenever the panel saves a new one or the store reloads.
   */
  cachedLanguage(): string {
    return this.language;
  }

  async refreshLanguage(): Promise<string> {
    try {
      this.language = await this.store.language();
    } catch {
      /* keep the last known value */
    }
    return this.language;
  }

  setBridge(bridge: { port: number; canonical: string; projectID: string }): void {
    this.bridge = bridge;
  }

  setOnChange(fn: () => void): void {
    this.onChange = fn;
  }

  private changed(): void {
    this.onChange?.();
  }

  async state(): Promise<ColonySnapshot> {
    await this.store.refresh();
    // Cheap, and it keeps the prompt hook's synchronous answer current after a
    // language change saved from the panel.
    await this.refreshLanguage();
    return this.store.snapshot(this.bridge ?? undefined);
  }

  /** The host catalog, shaped for the panel select. */
  async modelCatalog(): Promise<ModelEntry[]> {
    try {
      return catalogFrom(await this.ctx.model.list());
    } catch {
      return [];
    }
  }

  async setModels(input: { queen?: unknown; worker?: unknown; rotation?: unknown }): Promise<ColonyModels> {
    const next = normalizeModels({
      queen: input.queen,
      worker: input.worker,
      rotation: input.rotation,
    });
    const catalog = await this.modelCatalog();
    for (const model of [next.queen, next.worker, ...next.rotation]) {
      if (!isValidModel(catalog, model)) {
        throw new Error(`unknown_model: ${formatModelRef(model)} is not in the host catalog.`);
      }
    }
    const saved = await this.store.saveModels(next);
    await this.applyModels(saved);
    this.changed();
    return saved;
  }

  /**
   * Push the queen default onto her live session. A worker takes the worker
   * default when its session is created, so a live worker keeps the model it
   * started with. Failures are logged, never fatal: a stale model must not
   * take the colony down.
   */
  /**
   * The live model of the queen session. Used only as a last resort when the
   * stored defaults and the roster carry nothing, so a worker never inherits
   * the host's global provider by accident.
   */
  private async queenSessionModel(sessionID: string | undefined): Promise<ModelRef | null> {
    if (!sessionID) return null;
    try {
      return refFromSession((await this.ctx.session.get({ sessionID })).model);
    } catch {
      return null;
    }
  }

  private async defaultAgentName(): Promise<string | undefined> {
    try {
      const list = await this.ctx.agent.list();
      const agents = Array.isArray(list?.data) ? list.data : [];
      const build = agents.find((agent) => agent.id === "build");
      if (build) return "build";
      const primary = agents.find((agent) => agent.mode === "primary" && !agent.hidden && agent.id !== QUEEN_AGENT);
      return primary?.id;
    } catch {
      return undefined;
    }
  }

  /** Give the bound session its old agent back. Best effort: the session may
   * have been archived or the colony closed from another client. */
  private async restoreQueenAgent(): Promise<void> {
    const queen = this.store.state?.queen;
    const agent = queen?.previousAgent;
    if (!queen || !agent || agent === QUEEN_AGENT) return;
    try {
      await this.ctx.session.switchAgent({ sessionID: queen.sessionID, agent });
    } catch (error) {
      console.error("[colony] could not restore the previous agent", error);
    }
  }

  private async applyModels(models: ColonyModels): Promise<void> {
    const queen = this.store.state?.queen;
    if (queen && models.queen) {
      try {
        await this.switchModel(queen.sessionID, models.queen);
      } catch (error) {
        console.error("[colony] could not apply the queen model", error);
      }
    }
  }

  /** True when this project already has a colony with a bound queen. */
  async hasColony(): Promise<boolean> {
    await this.store.reload();
    return Boolean(this.store.state?.queen);
  }

  /** Synchronous view of the cached state, for the prompt hook. */
  knownColony(): boolean {
    return Boolean(this.store.state?.queen);
  }

  async roleOfSession(sessionID: string): Promise<"queen" | Member | null> {
    await this.store.reload();
    if (!this.store.state) return null;
    return this.store.roleOf(this.store.state, sessionID);
  }

  async createQueen(args: { title?: string; goal?: string } = {}): Promise<{ sessionID: string; created: boolean }> {
    // `transform` answers a promise for the registration. Without the await a
    // rejected one vanished and the queen started with no colony agent.
    await ensureAgents(this.ctx);
    // A closed colony is history, not a block. Starting a new run archives the
    // finished one first: the run stays on disk as the record it is, and the
    // project is usable again from any session. Before this, the only way out
    // was a button in the panel, which meant an agent that asked for a colony
    // in a project with history was stuck, and the message told the user to
    // press something they had to find.
    await this.store.reload();
    if (this.store.state?.status === "done") {
      await this.reset({ userInitiated: true });
    }
    const state = await this.store.ensure(text(args.title, 80) || "Colony", text(args.goal, 2_000));
    if (state.queen) {
      return { sessionID: state.queen.sessionID, created: false };
    }
    const saved = await this.store.models();
    const session = await this.ctx.session.create({
      title: "Colony Queen",
      agent: QUEEN_AGENT,
      ...(saved.queen
        ? { model: { providerID: saved.queen.providerID, id: saved.queen.modelID, ...(saved.queen.variant ? { variant: saved.queen.variant } : {}) } }
        : {}),
      metadata: { colony: state.id, role: "queen" },
      permissions: QUEEN_PERMISSIONS,
    });
    // Remember what the session would be without the colony, so `finish` and
    // `reset` can hand it back. A fresh queen session already has the colony
    // agent, so the *default* agent is the right thing to restore.
    const previousAgent = await this.defaultAgentName();
    // Read before the mutate: the baseline is the session's state at the moment
    // it becomes the queen, not after her first turn.
    const sessionBase = await this.usageBaseline(session.id);
    await this.store.mutate((next) => {
      next.queen = {
        sessionID: session.id,
        title: session.title || "Colony Queen",
        ...(previousAgent ? { previousAgent } : {}),
      };
      // This session is the user's chat and already has its own history. Where
      // it stands now is the zero for this colony.
      next.usageBase = { ...(next.usageBase ?? {}), [session.id]: sessionBase };
      if (args.goal) next.plan.goal = text(args.goal, 2_000);
      this.store.addPost(next, "system", "system", `[colony] queen created for "${next.title}"`);
    });
    if (args.goal) {
      await this.prompt(
        session.id,
        `Start the colony for this goal:\n\n${text(args.goal, 2_000)}\n\nUse colony_start, then colony_add for the workers you need.`,
      );
    }
    this.changed();
    return { sessionID: session.id, created: true };
  }

  async startFromTool(sessionID: string, args: { title?: string; goal?: string }): Promise<ToolResult> {
    await ensureAgents(this.ctx);
    // Same as `createQueen`: a closed run is history, so it is archived rather
    // than refused. A session that asks for a colony in a project with past
    // runs must not depend on finding a button in the panel.
    await this.store.reload();
    if (this.store.state?.status === "done") {
      await this.reset({ userInitiated: true });
    }
    const state = await this.store.ensure(text(args.title, 80) || "Colony", text(args.goal, 2_000));
    if (state.queen && state.queen.sessionID !== sessionID) {
      throw new Error("This project already has a colony queen. Use colony_status or open the existing queen.");
    }
    if (!state.queen) {
      // Binding used to be a label: the session kept the build agent, its
      // permissions and its research instincts, so "queen" forced nothing.
      // Switch it to the queen agent and remember what to restore on close.
      let previousAgent: string | undefined;
      let sessionModel: ModelRef | null = null;
      try {
        const info = await this.ctx.session.get({ sessionID });
        // A session without an explicit agent runs the host default. Record
        // "build" only when the host actually offers it, so the session never
        // stays as colony-queen after the colony closes.
        // A session already wearing the colony agent (a second colony in the
        // same chat) has nothing to restore to: fall back to the default agent
        // instead of saving "colony-queen" as its past.
        previousAgent = info.agent && info.agent !== QUEEN_AGENT ? info.agent : await this.defaultAgentName();
        if (info.agent !== QUEEN_AGENT) {
          await this.ctx.session.switchAgent({ sessionID, agent: QUEEN_AGENT });
        }
        sessionModel = refFromSession(info.model);
      } catch (error) {
        console.error("[colony] could not switch the session to the queen agent", error);
      }
      // Whatever the bound session already runs on is the colony's model unless
      // the user configured another one. Without this snapshot, workers fall
      // back to the host global default, which may be a different provider
      // (freellmapi in this project) and fail on its own.
      const savedModels = await this.store.models();
      const inherited = savedModels.queen ?? sessionModel;
      if (!savedModels.queen && sessionModel) {
        await this.store.saveModels({ ...savedModels, queen: sessionModel });
      }
      // The real start path is this one, not `createQueen`: a colony started
      // from a session binds here. It recorded no baseline, so the overview
      // read the session's whole history as the colony's spend. Measured on a
      // run through this path: usageBase held only the worker's session and the
      // queen's own cost was never subtracted.
      const sessionBase = await this.usageBaseline(sessionID);
      await this.store.mutate((next) => {
        next.queen = {
          sessionID,
          title: "Colony Queen",
          ...(previousAgent ? { previousAgent } : {}),
          ...(inherited ? { model: formatModelRef(inherited) } : {}),
        };
        next.usageBase = { ...(next.usageBase ?? {}), [sessionID]: sessionBase };
        if (args.goal) next.plan.goal = text(args.goal, 2_000);
        this.store.addPost(next, "system", "system", `[colony] queen bound: "${next.title}"`);
      });
    } else {
      await this.store.mutate((next) => {
        if (args.goal) next.plan.goal = text(args.goal, 2_000);
        this.store.addPost(next, "system", "system", "[colony] start acknowledged");
      });
    }
    this.changed();
    // The queen asks for model/effort once per project, never again: tell it
    // whether this project already has a choice so it can skip the question.
    const models = await this.store.models();
    return {
      content: JSON.stringify({
        ok: true,
        colony: state.id,
        queen: sessionID,
        models: {
          configured: !modelsUnset(models),
          queen: models.queen ? formatModelRef(models.queen) : null,
          workers: models.rotation.length > 0 ? models.rotation.map(formatModelRef) : models.worker ? formatModelRef(models.worker) : null,
        },
      }),
    };
  }

  /**
   * The session's totals right now, as the baseline for this colony.
   *
   * A session's cost and tokens are cumulative for the session itself, and the
   * queen's session is the user's chat: it arrives carrying every token spent
   * before the colony existed. Recording where it started is what makes the
   * overview's figure mean "what this colony spent".
   */
  private async usageBaseline(sessionID: string): Promise<{ cost: number; input: number; output: number; cacheRead: number; cacheWrite: number }> {
    try {
      const info = await this.ctx.session.get({ sessionID });
      const tokens = info.tokens ?? {};
      return {
        cost: info.cost ?? 0,
        input: tokens.input ?? 0,
        output: tokens.output ?? 0,
        cacheRead: tokens.cache?.read ?? 0,
        cacheWrite: tokens.cache?.write ?? 0,
      };
    } catch {
      return { cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    }
  }

  async addWorker(input: AddWorkerInput): Promise<Member> {
    const name = normalizeName(input.name);
    const task = text(input.task, 8_000);
    if (!task) throw new Error("Worker task is required.");
    const role = roleOfMember(input.role);
    const workspace = input.workspace === "share" || input.workspace === "inherit" ? "share" : "branch";

    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony. Start one first.");
    const state = this.store.state;
    if (!state.queen) throw new Error("No queen. Create the queen first.");
    const existing = state.members[name];
    if (existing) {
      if (existing.status !== "retired" && existing.status !== "stopped") return existing;
      throw new Error(`@${name} already exists and is ${existing.status}. Pick another name or revive it.`);
    }

    const saved = await this.store.models();
    const queenModel = saved.queen ?? parseModel(state.queen.model) ?? (await this.queenSessionModel(state.queen.sessionID));
    // Inheritance chain: one-off override, then rotation, then the worker
    // default, then the queen. A worker that inherits the queen never lands on
    // the host's global provider by accident.
    const model = resolveWorkerModel(saved, Object.keys(state.members).length, queenModel, parseModel(input.model));
    const metadata = { colony: state.id, name, role, color: colorOf(role) };
    let worktree: string | undefined;
    let child: SessionInfo | null = null;
    let shared = workspace === "share";
    let worktreeRefusal = "";
    try {
      if (workspace === "branch") {
        const wtName = `colony-${name}-${Date.now().toString(36).slice(-5)}`;
        try {
          const created = await this.ctx.worktree.create({ projectID: this.store.projectID, name: wtName });
          worktree = created.directory;
        } catch (error) {
          if (isGitWorktreeError(error)) {
            shared = true;
            // Say the actionable fact when there is one. Measured on a real
            // colony: five workers shared one checkout and the board said "the
            // host refused, no reason given"; the project folder was
            // /home/lukemotion, which is not a git repository, so no worktree
            // could ever exist there. The host's own words are kept when the
            // folder is a repo and it refused for its own reason.
            const hostReason = errorText(error).trim();
            worktreeRefusal =
              (await worktreeRefusalReason(state.projectDir)) ??
              (hostReason && hostReason !== "Error" ? hostReason : "the host gave no reason");
          } else {
            throw error;
          }
        }
      }
      child = await this.ctx.session.create({
        parentID: state.queen.sessionID,
        title: `@${name}`,
        agent: WORKER_AGENT,
        ...(model ? { model: { providerID: model.providerID, id: model.modelID, ...(model.variant ? { variant: model.variant } : {}) } } : {}),
        // A child session ignores `location`: the host derives it from the
        // parent, so asking here changes nothing on 2.4.3 (a child asked for
        // /tmp/opencode and opened in the parent's directory). It is still
        // sent: it costs nothing and an older host honours it. The move below
        // is what actually puts the session in its worktree.
        ...(worktree ? { location: { directory: worktree } } : {}),
        metadata,
        permissions: WORKER_PERMISSIONS,
      });
      if (worktree && child.location?.directory !== worktree) {
        await this.ctx.session.move({ sessionID: child.id, directory: worktree });
        // The move is applied by the host's own scheduler: it answers at once
        // and relocates the session a moment later (measured: a session still
        // read its old folder right after the call and the new one seconds
        // after; the worker of a real colony ended up in its worktree). Reading
        // once turned that delay into a failed spawn, so the read is repeated
        // for a few seconds before the spawn is called off.
        let placed = await this.ctx.session.get({ sessionID: child.id });
        for (let attempt = 0; attempt < 20 && placed.location?.directory !== worktree; attempt += 1) {
          await sleep(250);
          placed = await this.ctx.session.get({ sessionID: child.id });
        }
        if (placed.location?.directory !== worktree) {
          throw new Error(`worktree_not_applied: session stayed in ${placed.location?.directory ?? "unknown"}`);
        }
      }
    } catch (error) {
      if (child) {
        try {
          await this.ctx.session.remove({ sessionID: child.id });
        } catch {
          // best effort
        }
      }
      if (worktree) {
        try {
          await this.ctx.worktree.remove({ projectID: this.store.projectID, directory: worktree, force: true });
        } catch {
          // best effort
        }
      }
      throw error;
    }

    const now = Date.now();
    const taskRecord: Task = {
      id: newTaskID(),
      title: task.length > 120 ? `${task.slice(0, 119)}…` : task,
      description: task,
      status: "doing",
      owner: name,
      createdBy: "queen",
      createdAt: now,
      updatedAt: now,
    };
    const member: Member = {
      name,
      role,
      sessionID: child.id,
      parentID: state.queen.sessionID,
      worktree: worktree ?? state.projectDir,
      agent: WORKER_AGENT,
      model: model ? formatModelRef(model) : undefined,
      color: colorOf(role),
      task,
      taskID: taskRecord.id,
      status: "starting",
      createdAt: now,
      updatedAt: now,
    };
    // A worker's session is fresh, so its baseline is zero in practice. It is
    // recorded anyway: the rule is one rule, and a host that reuses a session id
    // would otherwise hand the colony someone else's tokens again.
    const workerBase = await this.usageBaseline(child.id);
    await this.store.mutate((next) => {
      next.members[name] = member;
      next.usageBase = { ...(next.usageBase ?? {}), [child.id]: workerBase };
      next.tasks.push(taskRecord);
      const placement = worktree
        ? `in ${worktree}`
        : shared
          ? `in the shared checkout (no git worktree available: ${worktreeRefusal || "the host refused, no reason given"})`
          : "in the shared checkout";
      this.store.addPost(next, "queen", "system", `[spawn] @${name} (${role}) ${placement}: ${task}`);
    });

    if (!input.dryRun) {
      // The system prompt already carries the rules and the token policy; the
      // first message only adds what is unique to this worker. Repeating the
      // rules here would bill them twice on the first turn.
      const first = [
        `@${name} · ${role} · ${taskRecord.id}`,
        task,
        worktree ? `Worktree: ${worktree}` : `Shared checkout: ${state.projectDir}`,
      ].join("\n");
      await this.prompt(child.id, first);
      // A worker added from the panel is invisible to the queen until she looks,
      // and a queen that does not know about it spawns a second one for the
      // same work. Measured in the smoke repo: the panel added @doc and the
      // queen added @documenter for the same file, and both edited it.
      if (input.fromPanel) {
        await this.notifyQueen(
          `@${name} was added from the panel for ${taskRecord.id}: ${taskRecord.title}. Do not spawn another worker for this task; check colony_status before adding one.`,
          `Colony worker @${name}`,
          `panel-spawn:${name}`,
        );
      }
    }
    this.changed();
    return member;
  }

  /**
   * A child session finished a turn. The execution.* events carry no text for
   * 2.4.x children, so read the last assistant message ourselves. Both the
   * event and the polling fallback land here; the report is deduplicated.
   */
  /**
   * A turn ended. `known` is the reply the host already handed to the service
   * through `sessionEvents`; when it is there, it is the answer, and walking
   * the conversation again would only find the same text later.
   */
  private async finishTurn(name: string, sessionID: string, interrupted: boolean, known?: string): Promise<void> {
    // A closed colony is history: a turn that lands late must not reopen it.
    if (this.store.state?.status === "done") return;
    let report: string | null = known?.trim() ? known : null;
    if (!interrupted && !report) {
      // The execution event can arrive just before the assistant message is
      // readable. Retry briefly instead of losing the report.
      for (let attempt = 0; attempt < 4 && !report; attempt += 1) {
        if (attempt > 0) await sleep(300);
        report = await this.store.lastAssistantText(sessionID);
      }
    }
    // A task this turn moved to review must wake the queen, exactly as
    // colony_report does. Without this, a worker that answered without calling
    // colony_report left its task in review with nobody told, and the colony
    // sat waiting on a report the queen never heard about.
    const settled = await this.store.mutate<{ review?: string; cancelled?: string }>((next) => {
      const current = next.members[name];
      if (!current) return {};
      const before = current.status;
      current.status = "waiting";
      current.lastTurnAt ??= Date.now();
      current.updatedAt = Date.now();
      const fresh = Boolean(report) && report !== current.lastReport;
      if (fresh) {
        current.lastReport = text(report, 2_000);
        current.lastReportAt = Date.now();
      }
      const task = current.taskID ? next.tasks.find((item) => item.id === current.taskID) : undefined;
      if (task && (task.status === "todo" || task.status === "doing")) {
        if (fresh) {
          // The worker answered without calling colony_report: treat its last
          // answer as an implicit report so the task still reaches review.
          const summary = text(report, 4_000);
          const nextTask: Task = {
            ...task,
            status: "review",
            report: { outcome: "completed", summary, files: [], tests: [], at: Date.now() },
            reportedAt: Date.now(),
            updatedAt: Date.now(),
          };
          next.tasks = next.tasks.map((item) => (item.id === nextTask.id ? nextTask : item));
          this.store.addPost(next, name, "report", `${nextTask.id} [completed] ${summary}`);
          return { review: nextTask.id };
        }
        // The turn ended and said nothing. The task stayed "doing" for good and
        // nobody was told: measured on a real verifier that ran to the step cap,
        // whose forced final message was empty. Its work existed on disk and the
        // colony waited on a report that was never coming. A stop is not an
        // interruption the queen caused, so it must reach her like a report
        // would: closed, with the reason, on the board and in her context.
        if (interrupted) return {};
        const note = `@${name} finished without a report (${before === "starting" ? "never started" : before})`;
        const nextTask: Task = { ...task, status: "cancelled", reviewNote: note, updatedAt: Date.now() };
        next.tasks = next.tasks.map((item) => (item.id === nextTask.id ? nextTask : item));
        this.store.addPost(next, name, "system", `[no-report] ${nextTask.id} ${note}`);
        return { cancelled: nextTask.id };
      }
      if (fresh && !task) {
        this.store.addPost(next, name, "report", current.lastReport!);
      }
      // When the task is already in review or done, the structured report is
      // canonical; posting the transcript again would duplicate it.
      return {};
    });
    if (settled.review) {
      await this.notifyQueen(
        `${settled.review} completed. Review with colony_review or read with colony_tasks.`,
        `Colony ${settled.review}`,
        `task-review:${settled.review}`,
      );
    } else if (settled.cancelled) {
      await this.notifyQueen(
        `${settled.cancelled} ended with no report. Check the worker's session; the work may exist on disk. Reassign with colony_spawn or close it.`,
        `Colony ${settled.cancelled} has no report`,
        `task-noreport:${settled.cancelled}`,
      );
    }
    this.changed();
  }


  async post(input: { text?: string; to?: string; wake?: boolean }, fromSessionID?: string, fromOverride?: string): Promise<Post> {
    const body = text(input.text, 4_000);
    if (!body) throw new Error("Post text is required.");
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony. Start one first.");
    const state = this.store.state;
    let from = fromOverride ?? "panel";
    if (fromSessionID) {
      const role = this.store.roleOf(state, fromSessionID);
      if (role === "queen") from = "queen";
      else if (role && typeof role === "object") from = role.name;
    }
    const post = await this.store.mutate((next) => {
      const created = this.store.addPost(next, from, "post", body);
      const member = from === "queen" ? undefined : next.members[from];
      if (member) {
        member.lastPostSeq = created.seq;
        member.updatedAt = created.ts;
      }
      return created;
    });

    const mentions = post.mentions;
    const targets = new Set<string>();
    for (const mention of mentions) {
      if (mention === "all") {
        for (const member of Object.values(state.members)) {
          if (member.name === from) continue;
          if (member.status !== "retired" && member.status !== "stopped") targets.add(member.name);
        }
      } else if (state.members[mention] && state.members[mention].name !== from) {
        targets.add(mention);
      }
    }
    if (input.to) {
      for (const raw of input.to.split(/[\s,]+/)) {
        const name = raw.replace(/^@/, "").toLowerCase();
        if (name !== from && state.members[name]) targets.add(name);
      }
    }
    // A closed colony is history: posts land on the board as records, but
    // nothing wakes anyone — a wake here would reopen a run the user ended.
    const closed = state.status === "done";
    if (input.wake !== false && !closed && from === "panel") {
      // Measured in a smoke run: the panel posted "SPEC is authoritative, fix
      // the test" and the queen published "RULING (from the user, final): the
      // TEST is authoritative" — the opposite — and the worker obeyed. The
      // instruction is the user's, and it is not hers to reinterpret.
      await this.promptQueen(`The user posted on the colony board:\n${body}\n\nThis is the user's instruction in their own words. Follow it as written. Do not restate it as a ruling of your own, and if it conflicts with what you believe or with the plan, ask the user in the chat instead of deciding on their behalf.`);
    } else if (input.wake !== false && !closed && from !== "panel" && from !== "queen") {
      // A worker post only wakes the queen when it actually addresses her.
      // Waking on every post costs one full queen turn per post; the worker's
      // task report already notifies her once with the task id.
      const addressesQueen = post.mentions.includes("queen") || post.mentions.includes("all");
      if (addressesQueen) {
        await this.queueWake(`@${from} mentioned you on the board (seq ${post.seq}).`);
      }
    }
    for (const name of targets) {
      if (closed) break;
      const member = state.members[name];
      if (!member) continue;
      // The worker gets the mention itself, not a copy of the whole board.
      await this.prompt(
        member.sessionID,
        `@${from} mentioned you on the colony board:\n${body}\n\nUse colony_read if you need the surrounding context.`,
        this.messageID("mention", post.seq, name),
      );
    }
    this.changed();
    return post;
  }

  async read(args: { since?: number; limit?: number; full?: boolean } = {}): Promise<{
    colony: string;
    status: string;
    since: number;
    hasMore: boolean;
    posts: CompactPost[];
    members: Array<Pick<Member, "name" | "role" | "status" | "model" | "taskID">>;
    plan: ColonyState["plan"];
    tasks: Array<Pick<Task, "id" | "title" | "status" | "owner" | "report">>;
    queen: ColonyState["queen"];
  }> {
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    const state = this.store.state;
    const since = number(args.since, 0);
    const limit = Math.min(Math.max(number(args.limit, READ_DEFAULT_LIMIT), 1), 200);
    const source = since > 0 ? state.board.filter((post) => post.seq > since) : state.board;
    // The agent usually needs the tail, not the whole log: default to the last
    // `limit` posts and say whether older ones were left out.
    const window = source.slice(-limit);
    const max = args.full ? POST_FULL_MAX : POST_PREVIEW_CHARS;
    return {
      colony: state.id,
      status: state.status,
      since,
      hasMore: source.length > window.length,
      posts: window.map((post) => compactPost(post, max, parseShots(post.text).map((shot) => shot.path))),
      members: Object.values(state.members).map((member) => ({
        name: member.name,
        role: member.role,
        status: member.status,
        model: member.model,
        taskID: member.taskID,
      })),
      plan: state.plan,
      tasks: state.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        owner: task.owner,
        report: task.report,
      })),
      queen: state.queen,
    };
  }

  async status(): Promise<{
    colony: string;
    status: string;
    goal?: string;
    queen: ColonyState["queen"];
    counts: ColonySnapshot["counts"];
    members: Array<Pick<Member, "name" | "role" | "status" | "model" | "worktree" | "lastReport" | "taskID">>;
    tasks: Array<Pick<Task, "id" | "title" | "status" | "owner" | "report">>;
    lastPosts: CompactPost[];
  }> {
    const snapshot = await this.state();
    return {
      colony: snapshot.id,
      status: snapshot.status,
      goal: snapshot.plan.goal,
      queen: snapshot.queen,
      counts: snapshot.counts,
      members: Object.values(snapshot.members).map((member) => ({
        name: member.name,
        role: member.role,
        status: member.status,
        model: member.model,
        worktree: member.worktree,
        lastReport: member.lastReport,
        taskID: member.taskID,
      })),
      tasks: snapshot.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        owner: task.owner,
        report: task.report,
      })),
      lastPosts: snapshot.board.slice(-STATUS_POST_LIMIT).map((post) => ({
        seq: post.seq,
        from: post.from,
        kind: post.kind,
        ts: post.ts,
        text: clip(post.text, POST_PREVIEW_CHARS),
      })),
    };
  }

  async wait(args: { member?: string; timeoutMs?: number; since?: number } = {}): Promise<{
    done: boolean;
    reason: string;
    member?: Member;
    boardSeq: number;
  }> {
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    const name = args.member?.replace(/^@/, "").toLowerCase();
    // `since` is optional: 0 from an absent caller means "from here", not
    // "from the beginning". The baseline is the last post that already existed
    // when the wait began, so only a post after it wakes the wait. The old
    // default of 0 made every wait return at once with reason "new-post".
    const requested = number(args.since, 0);
    const baseline = requested > 0 ? requested : this.store.state.seq;
    const timeoutMs = Math.min(Math.max(number(args.timeoutMs, 60_000), 1_000), MAX_WAIT_MS);
    const member = name ? await this.requireMember(name) : undefined;
    const settle = async (): Promise<{ done: boolean; reason: string; member?: Member; boardSeq: number } | null> => {
      await this.store.refresh();
      const current = this.store.state;
      if (!current) throw new Error("No active colony.");
      if (member) {
        const target = current.members[member.name];
        if (!target) throw new Error(`Unknown worker @${name}.`);
        if (["waiting", "stopped", "retired", "failed"].includes(target.status)) {
          return { done: true, reason: target.status, member: target, boardSeq: current.seq };
        }
        return null;
      }
      return current.seq > baseline ? { done: true, reason: "new-post", boardSeq: current.seq } : null;
    };

    // Prefer the host's wait (returns when the turn ends, no polling). Fall
    // back to a bounded poll on older hosts or when wait is unavailable.
    if (member?.status === "working" || member?.status === "starting") {
      try {
        await Promise.race([
          this.ctx.session.wait({ sessionID: member.sessionID }),
          sleep(timeoutMs),
        ]);
      } catch {
        // Older hosts may not expose wait; the poll below still settles it.
      }
      const settled = await settle();
      if (settled) return settled;
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const settled = await settle();
      if (settled) return settled;
      await sleep(1_000);
    }
    return { done: false, reason: "timeout", boardSeq: this.store.state?.seq ?? 0 };
  }

  /**
   * Record a turn the host reported through `sessionEvents`.
   *
   * The service knows the session id, the directory and the reply without
   * asking anything, so this is the shortest path from a finished turn to a
   * member that is no longer working and a task that is no longer doing.
   */
  async turnEnd(input: { sessionID?: string; summary?: string; failed?: boolean }): Promise<{ ok: true }> {
    const sessionID = input.sessionID?.trim();
    if (!sessionID) throw new Error("sessionID is required.");
    await this.store.reload();
    const state = this.store.state;
    if (!state || state.status === "done") return { ok: true };
    const member = this.store.memberBySession(state, sessionID);
    if (!member) return { ok: true };
    if (input.failed) {
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current) return;
        current.status = "failed";
        current.lastTurnAt ??= Date.now();
        current.updatedAt = Date.now();
        current.lastReport = text(input.summary ?? "", 2_000) || "Turn failed";
        this.store.addPost(next, member.name, "error", `[error] @${member.name}: ${current.lastReport}`);
      });
      this.changed();
      return { ok: true };
    }
    await this.finishTurn(member.name, sessionID, false, input.summary);
    return { ok: true };
  }

  async report(input: { taskID?: string; outcome?: unknown; summary?: unknown; files?: unknown; tests?: unknown }, sessionID: string): Promise<Task> {
    const taskID = normalizeTaskID(input.taskID);
    if (!taskID) throw new Error("taskId is required.");
    const report = normalizeReport(input as ReportInput);
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    const state = this.store.state;
    const member = this.store.memberBySession(state, sessionID);
    const task = state.tasks.find((item) => item.id === taskID);
    if (!task) throw new Error(`not_found: ${taskID} is not in this colony.`);
    if (!member || task.owner !== member.name) {
      throw new Error(`unauthorized: ${taskID} is assigned to @${task.owner ?? "nobody"}.`);
    }
    const updated = await this.store.mutate((next) => {
      const current = next.tasks.find((item) => item.id === taskID);
      if (!current) throw new Error(`not_found: ${taskID}.`);
      const nextTask = applyReport(current, report);
      next.tasks = next.tasks.map((item) => (item.id === taskID ? nextTask : item));
      const owner = next.members[nextTask.owner ?? ""];
      if (owner) {
        owner.lastReport = report.summary;
        owner.lastReportAt = Date.now();
        owner.updatedAt = Date.now();
      }
      // A screenshot line is only recognised at the start of a line, so the
      // report header gets its own line whenever the summary carries one.
      const hasShots = parseShots(report.summary).length > 0;
      this.store.addPost(
        next,
        member.name,
        report.outcome === "blocked" ? "error" : "report",
        hasShots ? `${taskID} [${report.outcome}]\n${report.summary}` : `${taskID} [${report.outcome}] ${report.summary}`,
      );
      return nextTask;
    });
    this.changed();
    // One short notice per report, keyed by the report time so a retry or a
    // duplicate event cannot wake the queen twice.
    // A blocked worker must not die quietly in a child session nobody reads.
    // The queen is the only role that can ask the user, and it runs in the
    // session they are looking at, so the notice carries the reason verbatim.
    const blocked = updated.report?.outcome === "blocked";
    await this.notifyQueen(
      blocked
        ? `${updated.id} is blocked: ${clip(updated.report?.summary ?? "", 600)}\nAsk the user in this session — you are the only one who can. Do not leave it on the board.`
        : `${updated.id} ${updated.report?.outcome ?? "completed"}. Review with colony_review or read with colony_tasks.`,
      blocked ? `Colony ${updated.id} blocked` : `Colony ${updated.id}`,
      `task-review:${updated.id}:${updated.reportedAt ?? updated.updatedAt}`,
    );
    return updated;
  }

  /**
   * The queen asks the decision model about one report.
   *
   * It reads the source from the project file, which the settings page writes,
   * so the queen and the user are looking at the same model. The answer is
   * translated here — the queen writes in the colony's language and Jev answers
   * with keys — and it carries no authority: the queen still decides.
   */
  async adviseFromTool(input: { taskID: string; summary: string }): Promise<ToolResult> {
    const taskID = normalizeTaskID(input.taskID);
    if (!taskID) throw new Error("taskID is required.");
    await this.store.reload();
    const state = this.store.state;
    if (!state) throw new Error("No active colony.");
    const task = state.tasks.find((item) => item.id === taskID);
    if (!task) throw new Error(`Unknown task: ${taskID}`);
    const report = task.report;
    const summary = input.summary || report?.summary || "";
    if (!summary.trim()) {
      throw new Error("This task has no report yet. Wait for colony_report, or pass the report as summary.");
    }

    const enabled = await this.store.decisionEnabled();
    const resolved = resolve(readSettings({ enabled: String(enabled) }));
    if ("error" in resolved) {
      return { content: JSON.stringify({ ok: false, code: "NOT_CONFIGURED", advice: resolved.error }) };
    }
    if (!resolved.usable) {
      return { content: JSON.stringify({ ok: false, code: "NO_CREDENTIAL", advice: "The selected decision source has no usable credential." }) };
    }

    const scored = await scoreReport(resolved, {
      task: task.description || task.title,
      summary,
      files: report?.files ?? [],
      tests: (report?.tests ?? []).map((test) => `${test.name ?? ""}:${test.result ?? ""}`),
    });
    if ("error" in scored) {
      return { content: JSON.stringify({ ok: false, code: "FAILED", advice: scored.error }) };
    }

    // The reason arrives as a key, so the queen reads it in the colony's
    // language instead of a hard-coded English sentence.
    const verdict = scored.decision.verdict ?? "unsure";
    const reasonKey = scored.decision.reasonKey;
    const table = REASON_TEXT[languageName(this.cachedLanguage())] ?? REASON_TEXT.English;
    const reason = reasonKey ? table?.[reasonKey] ?? reasonKey : "";
    return {
      content: JSON.stringify({
        ok: true,
        verdict,
        score: scored.decision.score,
        reason,
        model: scored.model ?? null,
        advisory: true,
        note: "Advisory only. You decide.",
      }),
    };
  }

  async review(input: { taskID?: string; decision?: unknown; note?: unknown }, sessionID: string): Promise<Task> {
    const taskID = normalizeTaskID(input.taskID);
    if (!taskID) throw new Error("taskId is required.");
    const decision: ReviewDecision = input.decision === "rework" ? "rework" : "accept";
    const note = text(input.note, 1_000) || undefined;
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    if (this.store.roleOf(this.store.state, sessionID) !== "queen") {
      throw new Error("unauthorized: only the queen reviews tasks.");
    }
    const updated = await this.store.mutate((next) => {
      const current = next.tasks.find((item) => item.id === taskID);
      if (!current) throw new Error(`not_found: ${taskID}.`);
      const nextTask = applyReview(current, decision, note);
      next.tasks = next.tasks.map((item) => (item.id === taskID ? nextTask : item));
      // Rework opens a new round on the same task. The member still carries
      // the rejected report and sits `waiting` until its next turn starts, so
      // the reconciliation must not read that window as a death.
      const owner = nextTask.owner ? next.members[nextTask.owner] : undefined;
      if (decision === "rework" && owner) owner.lastTurnAt = undefined;
      this.store.addPost(
        next,
        "queen",
        "system",
        `[review] ${taskID} ${decision === "accept" ? "accepted" : "sent back"}${note ? `: ${note}` : ""}`,
      );
      return nextTask;
    });
    this.changed();
    // The queen was woken when the task ARRIVED in review, not when it left.
    // On accept she was told nothing, so a queen who was waiting for that
    // decision kept waiting on a turn that had already ended: measured, the
    // task read done on the board while the queen still described it as in
    // progress. Rework already prompts the owner; accept has to tell the queen.
    if (decision === "accept") {
      await this.notifyQueen(
        `${updated.id} accepted. The board has it as done; nothing is waiting on it.`,
        `Colony ${updated.id} accepted`,
        `task-accepted:${updated.id}`,
      );
    }
    if (decision === "rework" && updated.owner) {
      const member = this.store.state?.members[updated.owner];
      if (member && member.status !== "retired") {
        await this.prompt(
          member.sessionID,
          [
            `Task ${updated.id} was sent back for rework.`,
            note ? `Review note: ${note}` : "Review the last report and fix what is missing.",
            `Call colony_report with taskId "${updated.id}" when it is ready again.`,
          ].join("\n"),
          this.messageID("rework", updated.id, updated.updatedAt),
        );
      }
    }
    return updated;
  }

  async tasks(args: { status?: string; owner?: string } = {}): Promise<Task[]> {
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    const status = text(args.status, 20);
    const owner = text(args.owner, 32).replace(/^@/, "").toLowerCase();
    return this.store.state.tasks.filter((task) => {
      if (status && task.status !== status) return false;
      if (owner && task.owner !== owner) return false;
      return true;
    });
  }

  async setModel(args: { member?: string; model?: string }): Promise<Member> {
    const name = args.member?.replace(/^@/, "").toLowerCase();
    if (!name) throw new Error("member is required.");
    const model = parseModel(args.model);
    if (!model) throw new Error("model must be provider/model (optionally #variant).");
    const member = await this.requireMember(name);
    await this.switchModel(member.sessionID, model);
    await this.store.mutate((state) => {
      const current = state.members[name];
      if (current) {
        current.model = formatModelRef(model);
        current.updatedAt = Date.now();
      }
      this.store.addPost(state, "system", "system", `[model] @${name} -> ${model.providerID}/${model.modelID}`);
    });
    this.changed();
    return (await this.store.state)!.members[name];
  }

  private async switchModel(sessionID: string, model: { providerID: string; modelID: string; variant?: string }): Promise<void> {
    // Measured on OpenCode 2.4.3: the model route takes a Model.Ref, `{ id,
    // providerID, variant }`, and answers 400 `Missing key at ["model"]["id"]`
    // for `modelID`. Older builds took the flat providerID/modelID pair, so
    // that stays as the fallback and nothing else is guessed.
    try {
      await this.ctx.session.switchModel({
        sessionID,
        model: {
          providerID: model.providerID,
          id: model.modelID,
          ...(model.variant ? { variant: model.variant } : {}),
        },
      });
    } catch {
      await this.ctx.session.switchModel({
        sessionID,
        providerID: model.providerID,
        modelID: model.modelID,
      });
    }
  }

  /**
   * Stop a turn that is still running. Archiving is not stopping: the host
   * keeps executing a session that is merely hidden, so a retired worker used
   * to burn tokens until its turn ended on its own. Observed in a real colony:
   * a verifier kept running commands and writing to the board after the colony
   * was closed. Interrupt first, archive second. Best effort: a session that
   * already ended has nothing to stop.
   */
  private async stopTurn(sessionID: string): Promise<void> {
    try {
      await this.ctx.session.interrupt({ sessionID });
    } catch {
      // Already idle, already gone, or an older host without interrupt.
    }
  }

  async retire(args: { member?: string; removeWorktree?: boolean }): Promise<Member> {
    const name = args.member?.replace(/^@/, "").toLowerCase();
    if (!name) throw new Error("member is required.");
    const member = await this.requireMember(name);
    await this.stopTurn(member.sessionID);
    try {
      await this.ctx.session.update({ sessionID: member.sessionID, archived: true });
    } catch {
      // The session may already be gone; the roster still needs the retired mark.
    }
    await this.store.mutate((state) => {
      const current = state.members[name];
      if (!current) return;
      const at = Date.now();
      // Keep what it was, so the retire can be undone. The task's own status and
      // note are recorded too: a member can have been working on a task in
      // review, and guessing that back is worse than storing it.
      const task = current.taskID ? state.tasks.find((item) => item.id === current.taskID) : undefined;
      current.beforeRetire = {
        status: current.status,
        ...(task ? { taskStatus: task.status, taskNote: task.reviewNote } : {}),
        at,
      };
      current.status = "retired";
      current.retiredAt = at;
      current.updatedAt = at;
      if (task && task.status !== "done") {
        task.status = "cancelled";
        task.updatedAt = at;
        task.reviewNote = "worker retired";
      }
      this.store.addPost(state, "system", "system", `[retire] @${name} archived`);
    });
    if (args.removeWorktree && member.worktree) {
      try {
        await this.ctx.worktree.remove({ projectID: this.store.projectID, directory: member.worktree, force: true });
      } catch {
        // Keep the roster entry even if the worktree was already removed.
      }
    }
    this.changed();
    return (await this.store.state)!.members[name];
  }

  /**
   * Undo a retire.
   *
   * The member goes back to the status it had, and its task to the one it had,
   * with the note it carried. The session is unarchived, which OpenCode supports:
   * it emits `session.unarchived`. What cannot come back is a worktree removed
   * with the retire, and a turn that was interrupted. The answer says which of
   * those happened, so the user is not told "restored" about something that is
   * not there.
   */
  async unretire(args: { member?: string }): Promise<{ member: Member; restored: string[]; lost: string[] }> {
    const name = args.member?.replace(/^@/, "").toLowerCase();
    if (!name) throw new Error("member is required.");
    const member = await this.requireMember(name);
    if (member.status !== "retired") throw new Error(`@${name} is not retired.`);
    const before = member.beforeRetire;
    if (!before) {
      throw new Error(`@${name} was retired before this version, so its previous state was not kept.`);
    }

    const restored: string[] = [];
    const lost: string[] = [];

    // The session first: unarchiving is what makes the member usable again.
    // `archived: false` is the only route the contract offers, and OpenCode does
    // publish a `session.unarchived` event, so the state exists. Whether this
    // call is what clears it is not verified on a live host here, so the answer
    // is read back rather than assumed.
    try {
      await this.ctx.session.update({ sessionID: member.sessionID, archived: false });
      const after = await this.ctx.session.get({ sessionID: member.sessionID });
      if (after.time?.archived) lost.push("session");
      else restored.push("session");
    } catch {
      lost.push("session");
    }

    await this.store.mutate((state) => {
      const current = state.members[name];
      if (!current) return;
      const at = Date.now();
      current.status = before.status;
      delete current.retiredAt;
      delete current.beforeRetire;
      current.updatedAt = at;
      const task = current.taskID ? state.tasks.find((item) => item.id === current.taskID) : undefined;
      if (task && before.taskStatus && task.status === "cancelled") {
        task.status = before.taskStatus;
        task.reviewNote = before.taskNote;
        task.updatedAt = at;
      }
      this.store.addPost(state, "system", "system", `[unretire] @${name} restored`);
    });

    if (before.taskStatus) restored.push("task");
    if (member.worktree) {
      // The folder is on disk; the only way to know it survived is to look.
      try {
        const { stat } = await import("node:fs/promises");
        await stat(member.worktree);
      } catch {
        lost.push("worktree");
      }
    }
    // The turn that was interrupted to archive it is over. It cannot resume.
    lost.push("turn");

    this.changed();
    return { member: (await this.store.state)!.members[name], restored, lost };
  }

  async setPlan(args: { goal?: string; title?: string; line?: string; steps?: unknown; threads?: unknown }): Promise<ColonyState["plan"]> {
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    const threads = Array.isArray(args.threads)
      ? args.threads
          .map((thread, index) => {
            const item = thread as Record<string, unknown>;
            const title = text(item.title, 120);
            if (!title) return null;
            const tasks = Array.isArray(item.tasks)
              ? item.tasks.map((name) => text(name, 32).replace(/^@/, "").toLowerCase()).filter(Boolean).slice(0, 12)
              : [];
            return {
              id: text(item.id, 40) || `t-${index + 1}`,
              title,
              goal: text(item.goal, 400) || undefined,
              tasks,
            };
          })
          .filter((thread): thread is NonNullable<typeof thread> => Boolean(thread))
          .slice(0, 6)
      : undefined;
    const steps = Array.isArray(args.steps)
      ? args.steps
          .map((step, index) => {
            const item = step as Record<string, unknown>;
            const title = text(item.title, 200);
            if (!title) return null;
            return {
              id: text(item.id, 40) || `step-${index + 1}`,
              title,
              status: ["todo", "doing", "done", "blocked"].includes(String(item.status))
                ? (String(item.status) as "todo" | "doing" | "done" | "blocked")
                : "todo",
              owner: text(item.owner, 40) || undefined,
            };
          })
          .filter((step): step is NonNullable<typeof step> => Boolean(step))
      : undefined;
    await this.store.mutate((state) => {
      if (args.goal !== undefined) state.plan.goal = text(args.goal, 2_000);
      if (args.title !== undefined) state.plan.title = text(args.title, 120);
      if (args.line !== undefined) state.plan.line = text(args.line, 200);
      if (threads) state.plan.threads = threads;
      if (steps) state.plan.steps = steps;
      state.plan.updatedAt = Date.now();
      const summary = state.plan.steps.map((step) => `${step.status === "done" ? "x" : " "} ${step.title}`).join(" | ");
      this.store.addPost(state, "system", "system", `[plan] ${summary || state.plan.goal || "updated"}`);
    });
    this.changed();
    return (await this.store.state)!.plan;
  }

  async reset(input: { sessionID?: string; userInitiated?: boolean } = {}): Promise<{ reset: true }> {
    await this.store.reload();
    const state = this.store.state;
    if (state) {
      if (!input.userInitiated) {
        await authorize(this.ctx, {
          sessionID: input.sessionID || state.queen?.sessionID || "",
          action: "colony.reset",
          resources: [`colony ${state.id}`, state.plan.goal ?? "no goal"],
          metadata: { colony: state.id, members: Object.keys(state.members).length },
        });
      }
      for (const member of Object.values(state.members)) {
        if (member.status === "retired" || member.status === "stopped") continue;
        try {
          await this.ctx.session.update({ sessionID: member.sessionID, archived: true });
        } catch {
          // The session may already be gone; the active pointer still clears.
        }
      }
    }
    await this.restoreQueenAgent();
    await this.store.clear();
    this.changed();
    return { reset: true };
  }

  async finish(args: { summary?: string; sessionID?: string; force?: boolean; userInitiated?: boolean } = {}): Promise<{ summary: string; retired: number }> {
    const summary = text(args.summary, 2_000) || "Colony finished.";
    let retired = 0;
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    const pending = openTasks(this.store.state.tasks);
    if (pending.length > 0 && !args.force) {
      throw new Error(
        `cap_reached: ${pending.length} task(s) still open (${pending
          .slice(0, 5)
          .map((task) => task.id)
          .join(", ")}). Report, review or cancel them first.`,
      );
    }
    if (!args.userInitiated) {
      await authorize(this.ctx, {
        sessionID: args.sessionID || this.store.state.queen?.sessionID || "",
        action: "colony.finish",
        resources: [`colony ${this.store.state.id}`, summary],
        metadata: { colony: this.store.state.id, summary },
      });
    }
    const members = Object.values(this.store.state.members);
    for (const member of members) {
      if (member.status === "retired" || member.status === "stopped") continue;
      // A closed colony must not leave a turn running: archiving hides the
      // session, the host keeps executing it, and the bill keeps growing.
      await this.stopTurn(member.sessionID);
      try {
        await this.ctx.session.update({ sessionID: member.sessionID, archived: true });
      } catch {
        // best effort
      }
      retired += 1;
    }
    // The queen's turn is the user's own session, so it is neither archived nor
    // retired, but a turn that is still running when the colony closes keeps
    // writing into it: measured, finish() interrupted every worker and left the
    // queen running, and the run then looked reopened. Stop it before the agent
    // goes back.
    if (this.store.state.queen?.sessionID) {
      await this.stopTurn(this.store.state.queen.sessionID);
    }
    // The user's session goes back to what it was before it was bound.
    await this.restoreQueenAgent();
    await this.store.mutate((state) => {
      const at = Date.now();
      for (const member of Object.values(state.members)) {
        if (member.status !== "retired" && member.status !== "stopped") {
          member.status = "retired";
          member.retiredAt = at;
          member.updatedAt = at;
        }
      }
      for (const task of state.tasks) {
        if (task.status === "todo" || task.status === "doing" || task.status === "review") {
          task.status = "cancelled";
          task.updatedAt = at;
          task.reviewNote = "colony closed";
        }
      }
      state.status = "done";
      this.store.addPost(state, "queen", "system", `[done] ${summary}`);
    });
    this.changed();
    return { summary, retired };
  }

  async message(args: { to?: string; text?: string }): Promise<{ to: string; sessionID: string }> {
    const body = text(args.text, 8_000);
    if (!body) throw new Error("text is required.");
    const to = (args.to ?? "queen").replace(/^@/, "").toLowerCase();
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    if (this.store.state.status === "done") throw new Error("The colony is closed.");
    if (to === "queen") {
      if (!this.store.state.queen) throw new Error("No queen.");
      await this.promptQueen(body);
      return { to, sessionID: this.store.state.queen.sessionID };
    }
    const member = this.store.state.members[to];
    if (!member) throw new Error(`Unknown member @${to}.`);
    await this.prompt(member.sessionID, body);
    return { to, sessionID: member.sessionID };
  }

  async handleEvent(event: PluginEvent): Promise<void> {
    const sessionID = eventSessionID(event);
    if (!sessionID) return;
    await this.store.reload();
    const state = this.store.state;
    if (!state) return;
    // A closed colony is history. Turns keep ending after it closes, and the
    // one below used to put the member back to "working": measured, the colony
    // read done while its roster said someone was digging, and nothing was left
    // to close it again. Every other write path already refuses a closed run;
    // this one was the door left open.
    if (!isLiveColony(state)) return;
    const member = this.store.memberBySession(state, sessionID);
    if (!member) return;

    // OpenCode 2.4 publishes execution.* for a turn; session.idle is not
    // emitted for every child run. Both paths converge on finishTurn().
    if (event.type === "session.execution.started") {
      if (member.status === "retired") return;
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current) return;
        current.status = "working";
        current.lastTurnAt = Date.now();
        current.updatedAt = Date.now();
      });
      this.changed();
      return;
    }

    if (
      event.type === "session.execution.succeeded" ||
      event.type === "session.idle" ||
      event.type === "session.execution.interrupted"
    ) {
      // Once a turn has failed, a trailing idle must not turn it back into
      // "waiting": the member stays failed until it is reused or retired.
      if (member.status === "retired" || member.status === "failed") return;
      await this.finishTurn(member.name, sessionID, event.type === "session.execution.interrupted");
      return;
    }

    if (event.type === "session.execution.failed") {
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current) return;
        current.status = "failed";
        current.lastTurnAt ??= Date.now();
        current.updatedAt = Date.now();
        const detail = text(
          (event.properties?.error as { message?: string } | undefined)?.message ?? event.data?.error,
          1_000,
        );
        // Keep the reason on the roster so the panel can show it without the
        // user opening the session.
        current.lastReport = detail || "Turn failed";
        this.store.addPost(next, member.name, "error", `[error] @${member.name}: ${detail || "turn failed"}`);
      });
      this.changed();
      return;
    }

    if (event.type === "permission.asked") {
      const requestID = text(event.properties?.requestID ?? event.data?.requestID ?? event.properties?.id, 120);
      if (requestID && this.permissionSeen.has(requestID)) return;
      if (requestID) {
        if (this.permissionSeen.size > 200) this.permissionSeen.clear();
        this.permissionSeen.add(requestID);
      }
      const detail = text(event.properties?.permission ?? event.data?.permission, 500);
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (current) current.status = "waiting";
        this.store.addPost(next, member.name, "permission", `[needs permission] @${member.name}${detail ? `: ${detail}` : ""}`);
      });
      this.changed();
      return;
    }

    // OpenCode 2.4 reports an archive as `session.archived`, carrying only the
    // session id, and it does not post `session.updated` for it. A retire made
    // from the sidebar left the member listed as working, and the colony kept
    // waiting on a session the user had put away.
    if (event.type === "session.archived" || event.type === "session.unarchived") {
      const archived = event.type === "session.archived";
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current) return;
        current.status = archived ? "retired" : "waiting";
        current.updatedAt = Date.now();
        if (archived) current.retiredAt = Date.now();
      });
      this.changed();
      return;
    }

    // `session.deleted` is the only event left in this branch. `session.updated`
    // was here too, and the host's plugin event map does not carry it: it was
    // dropped before reaching this code, with `ignoring unknown event types` in
    // the log. An archive arrives as `session.archived`, handled above.
    if (event.type === "session.deleted") {
      // A delete on 2.4 carries only `{ sessionID }`, not an `info` object.
      // `eventSessionInfo` answers with the payload itself in that case, which
      // is why this branch works; the test below pins it.
      const info = eventSessionInfo(event);
      if (!info) return;
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current) return;
        current.status = "stopped";
        current.worktree = info.location?.directory ?? current.worktree;
        current.updatedAt = Date.now();
      });
      this.changed();
    }
  }

  async dispatch(op: string, args: Record<string, unknown> = {}): Promise<unknown> {
    switch (op) {
      case "state":
        return this.state();
      case "createQueen":
        return this.createQueen({ title: text(args.title, 80), goal: text(args.goal, 2_000) });
      case "addWorker":
        // This is the bridge the panel calls. The queen spawns through the
        // tool, which does not set this, so only her own path stays quiet.
        return this.addWorker({ ...(args as AddWorkerInput), fromPanel: true });
      case "post":
        return this.post(
          { text: text(args.text, 4_000), to: text(args.to, 200), wake: args.wake !== false },
          undefined,
          text(args.from, 32) || "panel",
        );
      case "read":
        return this.read({ since: number(args.since, 0), limit: number(args.limit, 50) });
      case "status":
        return this.status();
      case "wait":
        return this.wait({ member: text(args.member, 32), timeoutMs: number(args.timeoutMs, 60_000), since: number(args.since, 0) });
      case "model":
        return this.setModel({ member: text(args.member, 32), model: text(args.model, 200) });
      case "retire":
        return this.retire({ member: text(args.member, 32), removeWorktree: args.removeWorktree === true });
      case "unretire":
        return this.unretire({ member: text(args.member, 32) });
      case "plan":
        return this.setPlan({
          goal: args.goal === undefined ? undefined : text(args.goal, 2_000),
          title: args.title === undefined ? undefined : text(args.title, 120),
          line: args.line === undefined ? undefined : text(args.line, 200),
          steps: args.steps,
          threads: args.threads,
        });
      case "finish":
        return this.finish({
          summary: text(args.summary, 2_000),
          sessionID: text(args.sessionID, 120),
          force: args.force === true,
          userInitiated: args.userInitiated === true,
        });
      case "reset":
        return this.reset({ sessionID: text(args.sessionID, 120), userInitiated: args.userInitiated === true });
      case "message":
        return this.message({ to: text(args.to, 32), text: text(args.text, 8_000) });
      case "turnEnd":
        // The host already told the service how the turn ended, with the
        // reply in hand. This records it in the same place a host execution
        // event would, so a turn whose idle event never arrives still closes
        // its member and its task.
        return this.turnEnd({
          sessionID: text(args.sessionID, 120),
          summary: text(args.summary, 12_000),
          failed: args.failed === true,
        });
      case "report":
        return this.report(
          { taskID: text(args.taskID, 40), outcome: args.outcome, summary: args.summary, files: args.files, tests: args.tests },
          text(args.sessionID, 120),
        );
      case "review":
        return this.review({ taskID: text(args.taskID, 40), decision: args.decision, note: args.note }, text(args.sessionID, 120));
      case "tasks":
        return this.tasks({ status: text(args.status, 20), owner: text(args.owner, 32) });
      case "models":
        return this.store.models();
      case "catalog":
        return this.modelCatalog();
      case "setModels":
        return this.setModels({ queen: args.queen, worker: args.worker, rotation: args.rotation });
      case "refresh":
        await this.store.refresh();
        this.changed();
        return this.status();
      default:
        throw new Error(`Unknown colony command: ${op}`);
    }
  }

  async tool(name: string, input: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    await this.store.reload();
    if (!this.store.state) {
      if (name !== "colony_start") throw new Error("No active colony. The queen must call colony_start first.");
    }
    const state = this.store.state;
    const role = state ? this.store.roleOf(state, context.sessionID) : null;
    const isQueen = role === "queen";

    if (name === "colony_start") {
      return this.startFromTool(context.sessionID, { title: text(input.title, 80), goal: text(input.goal, 2_000) });
    }
    if (name === "colony_add" || name === "colony_spawn") {
      if (!isQueen) throw new Error("Only the colony queen can create workers.");
      const member = await this.addWorker(input as AddWorkerInput);
      return { content: JSON.stringify({ ok: true, member }) };
    }
    if (name === "colony_post") {
      const post = await this.post(
        { text: text(input.text, 4_000), to: text(input.to, 200), wake: input.wake !== false },
        context.sessionID,
      );
      return { content: JSON.stringify({ ok: true, post }) };
    }
    if (name === "colony_read") {
      return { content: JSON.stringify(await this.read({ since: number(input.since, 0), limit: number(input.limit, 50) })) };
    }
    if (name === "colony_status") {
      return { content: JSON.stringify(await this.status()) };
    }
    if (name === "colony_wait") {
      if (!isQueen) throw new Error("Only the colony queen can wait on workers.");
      return { content: JSON.stringify(await this.wait({ member: text(input.member, 32), timeoutMs: number(input.timeoutMs, 60_000), since: number(input.since, 0) })) };
    }
    if (name === "colony_model") {
      if (!isQueen) throw new Error("Only the colony queen can change models.");
      const member = await this.setModel({ member: text(input.member, 32), model: text(input.model, 200) });
      return { content: JSON.stringify({ ok: true, member }) };
    }
    if (name === "colony_retire") {
      if (!isQueen) throw new Error("Only the colony queen can retire workers.");
      const member = await this.retire({ member: text(input.member, 32), removeWorktree: input.removeWorktree === true });
      return { content: JSON.stringify({ ok: true, member }) };
    }
    if (name === "colony_plan") {
      if (!isQueen) throw new Error("Only the colony queen can change the plan.");
      const plan = await this.setPlan({
        goal: input.goal === undefined ? undefined : text(input.goal, 2_000),
        title: input.title === undefined ? undefined : text(input.title, 120),
        line: input.line === undefined ? undefined : text(input.line, 200),
        steps: input.steps,
        threads: input.threads,
      });
      return { content: JSON.stringify({ ok: true, plan }) };
    }
    if (name === "colony_advise") {
      if (!isQueen) throw new Error("Only the colony queen can consult the decision model.");
      return this.adviseFromTool({ taskID: text(input.taskID, 40), summary: text(input.summary, 2_000) });
    }
    if (name === "colony_report") {
      const task = await this.report(
        { taskID: text(input.taskID, 40), outcome: input.outcome, summary: input.summary, files: input.files, tests: input.tests },
        context.sessionID,
      );
      return { content: JSON.stringify({ ok: true, task }) };
    }
    if (name === "colony_review") {
      if (!isQueen) throw new Error("Only the colony queen can review tasks.");
      const task = await this.review({ taskID: text(input.taskID, 40), decision: input.decision, note: input.note }, context.sessionID);
      return { content: JSON.stringify({ ok: true, task }) };
    }
    if (name === "colony_models") {
      const hasChange = input.queen !== undefined || input.worker !== undefined || input.rotation !== undefined;
      if (!hasChange) {
        return { content: JSON.stringify({ ok: true, models: await this.store.models() }) };
      }
      if (!isQueen) throw new Error("Only the colony queen can change model defaults. The user can change them in the panel.");
      const saved = await this.setModels({ queen: input.queen, worker: input.worker, rotation: input.rotation });
      return { content: JSON.stringify({ ok: true, models: saved }) };
    }
    if (name === "colony_tasks") {
      return { content: JSON.stringify({ tasks: await this.tasks({ status: text(input.status, 20), owner: text(input.owner, 32) }) }) };
    }
    if (name === "colony_finish") {
      if (!isQueen) throw new Error("Only the colony queen can finish the colony.");
      return {
        content: JSON.stringify({
          ok: true,
          ...(await this.finish({
            summary: text(input.summary, 2_000),
            sessionID: context.sessionID,
            force: input.force === true,
          })),
        }),
      };
    }
    if (name === "colony_reset") {
      if (!isQueen) throw new Error("Only the colony queen can reset the colony.");
      return { content: JSON.stringify({ ok: true, ...(await this.reset({ sessionID: context.sessionID, userInitiated: true })) }) };
    }
    if (name === "colony_message") {
      if (!isQueen) throw new Error("Only the colony queen can send direct messages.");
      return { content: JSON.stringify({ ok: true, ...(await this.message({ to: text(input.to, 32), text: text(input.text, 8_000) })) }) };
    }
    throw new Error(`Unknown colony tool: ${name}`);
  }

  async stop(): Promise<void> {
    this.stopped = true;
  }

  private get isStopped(): boolean {
    return this.stopped;
  }

  private messageID(kind: string, ...parts: Array<string | number>): string {
    const digest = createHash("sha256")
      .update([this.store.state?.id ?? "colony", kind, ...parts.map(String)].join("\u0000"))
      .digest("hex")
      .slice(0, 32);
    return `msg_${digest}`;
  }

  private async prompt(sessionID: string, body: string, id?: string): Promise<void> {
    if (this.isStopped) return;
    try {
      await this.ctx.session.prompt({ sessionID, text: body, delivery: "queue", ...(id ? { id } : {}) });
    } catch (error) {
      if (id) {
        // A duplicate id is idempotent in 2.4; a 409 means the id was reused
        // with another payload, which must not be resent under a new id.
        console.error("[colony] prompt rejected", sessionID, error);
        return;
      }
      try {
        await this.ctx.session.prompt({ sessionID, text: body });
      } catch {
        console.error("[colony] prompt failed", sessionID, error);
      }
    }
  }

  private async promptQueen(body: string, id?: string): Promise<void> {
    const state = this.store.state;
    if (!state?.queen) return;
    // Same door: a late notification would wake the queen of a finished run and
    // she would start answering into a colony the user already closed.
    if (!isLiveColony(state)) return;
    await this.prompt(state.queen.sessionID, body, id);
  }

  /**
   * A notification the model reads as input but the user did not type. The
   * stable id makes retries idempotent, which is what turns an execution event
   * into exactly one notice.
   */
  private async notify(sessionID: string, text: string, description: string, key: string): Promise<void> {
    if (this.isStopped) return;
    const id = this.messageID("notify", key);
    try {
      if (this.ctx.session.synthetic) {
        await this.ctx.session.synthetic({ sessionID, id, text, description, delivery: "queue" });
        return;
      }
    } catch (error) {
      console.error("[colony] synthetic notification failed, falling back to prompt", error);
    }
    await this.prompt(sessionID, text, id);
  }

  private async notifyQueen(text: string, description: string, key: string): Promise<void> {
    const state = this.store.state;
    const queen = state?.queen;
    if (!queen) return;
    // A closed colony must not keep waking its queen: reports and events that
    // arrive late would restart work on a run the user already ended.
    if (state.status === "done") return;
    await this.notify(queen.sessionID, text, description, `queen:${key}`);
  }

  /**
   * Coalesce board mentions into one queen turn. A burst of five mentions
   * becomes one short notice instead of five full turns, and the queen reads
   * the board once if she needs the detail.
   */
  private async queueWake(line: string): Promise<void> {
    this.pendingWakes.push(line);
    if (this.pendingWakes.length > 12) this.pendingWakes.shift();
    if (this.wakeTimer) return;
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      const lines = this.pendingWakes.splice(0);
      if (lines.length === 0) return;
      // A loop of mentions must not become a loop of queen turns. Past 10
      // wakes a minute the rest stay on the board for the next read.
      const now = Date.now();
      if (now - this.wakeWindowStart > 60_000) {
        this.wakeWindowStart = now;
        this.wakeCount = 0;
      }
      if (this.wakeCount >= 10) return;
      this.wakeCount += 1;
      const summary = lines.length === 1 ? lines[0] : `${lines.length} board posts need you:\n${lines.join("\n")}`;
      void this.notifyQueen(summary, "Colony board", `wake:${lines.join("|")}`).catch((error) => {
        console.error("[colony] queen wake failed", error);
      });
    }, 1_500);
  }

  private async requireMember(name: string): Promise<Member> {
    await this.store.reload();
    if (!this.store.state) throw new Error("No active colony.");
    const member = this.store.state.members[name];
    if (!member) throw new Error(`Unknown worker @${name}.`);
    return member;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isGitWorktreeError(error: unknown): boolean {
  const record = (error ?? {}) as Record<string, unknown>;
  const text = [
    record.message,
    record._tag,
    record.name,
    record.cause,
    record.error,
    String(error),
  ]
    .map((value) => {
      if (typeof value === "string") return value;
      if (value && typeof value === "object") {
        try {
          return JSON.stringify(value);
        } catch {
          return "";
        }
      }
      return "";
    })
    .join(" ")
    .toLowerCase();
  // Deliberately narrow: matching on the bare word "git" would swallow any
  // genuine git failure and silently degrade the colony to a shared checkout,
  // losing the isolation the worktree was there to provide.
  return (
    text.includes("not a git repository") ||
    text.includes("no es un repositorio git") ||
    text.includes("no es un repositorio") ||
    text.includes("not inside a git repository") ||
    text.includes("repository does not exist") ||
    text.includes("is not a git command") ||
    text.includes("worktree")
  );
}

/**
 * Why no worktree can exist in this folder, in words a reader can act on.
 *
 * The host's own refusal carried no message for a real colony, so five workers
 * were told "the host refused, no reason given" and shared one checkout. The
 * project folder in that run was `/home/lukemotion`, which is not a git
 * repository: no worktree is possible there, and the answer is to start the
 * colony in the project. This asks git, which is the same tool the host uses.
 */
export async function worktreeRefusalReason(directory: string): Promise<string | null> {
  try {
    const { stdout } = await promisify(execFile)("git", ["-C", directory, "rev-parse", "--is-inside-work-tree"], { timeout: 5_000 });
    return stdout.trim() === "true" ? null : `${directory} is not inside a git working tree`;
  } catch {
    return `${directory} is not a git repository`;
  }
}

export function eventSessionID(event: PluginEvent): string | null {
  const properties = event.properties ?? {};
  const data = event.data ?? {};
  const info = (properties.info ?? data.info) as { id?: string } | undefined;
  return (
    (typeof properties.sessionID === "string" && properties.sessionID) ||
    (typeof data.sessionID === "string" && data.sessionID) ||
    (info && typeof info.id === "string" && info.id) ||
    (typeof properties.id === "string" && properties.id.startsWith("ses") && properties.id) ||
    null
  );
}

function eventSessionInfo(event: PluginEvent): SessionInfo | null {
  const properties = event.properties ?? {};
  const data = event.data ?? {};
  const info = (properties.info ?? data.info ?? data) as SessionInfo | undefined;
  if (!info || typeof info !== "object") return null;
  if (typeof info.id !== "string" && typeof (info as { sessionID?: string }).sessionID !== "string") return null;
  return info;
}

export function statusLabel(status: MemberStatus): string {
  return status === "waiting" ? "waiting" : status;
}
