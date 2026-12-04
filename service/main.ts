import { createServiceHost, type JsonValue } from "@openchamber/sdk";
import { readSessionEventRequest } from "@openchamber/sdk";
import { eventAction, type EventAction } from "./turn-events.ts";
import { instructionWrites } from "../shared/instructions.ts";
import { samePath } from "../shared/paths.ts";
import { readShot } from "./shots.ts";
import { rankSummaries, summarize, type ColonySummary } from "./colonies.ts";
import { addQuestion, buildAnswer, isAnswerable, isNewQuestion, isPastGrace, markText, questionsFor, readQuestion, relayText, removeQuestion, shouldRelay, type PendingQuestion } from "./questions.ts";
import { probe, readSettings, resolve, scoreReport } from "./decision.ts";
import { resolveOpenChamber } from "../shared/openchamber-jev.ts";
import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
/**
 * The host starts this process and tells it where to listen.
 *
 * A missing port used to mean 0, which asks the OS for any free port: the
 * service would start on a port the host never learns, the panel would wait on
 * "starting" forever, and nothing said why. Failing here names the cause.
 */
const PORT = Number(process.env.OPENCHAMBER_SERVICE_PORT ?? 0);
const SERVICE_TOKEN = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
if (!Number.isInteger(PORT) || PORT <= 0) {
  console.error("[colony] OPENCHAMBER_SERVICE_PORT is missing: this service is started by OpenChamber, not by hand.");
  process.exit(1);
}
const host = createServiceHost({ env: process.env });
const BODY_MAX = 256 * 1024;
const REQUEST_TIMEOUT_MS = 20_000;

type Bridge = {
  port: number;
  token: string;
  directory: string;
  canonical: string;
  projectID: string;
  pid: number;
  startedAt: number;
};

type Connection = {
  controller: AbortController;
  key: string;
};

const connections = new Map<string, Connection>();
const emitTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingEmit = new Map<string, JsonValue>();
const exportChunks = new Map<string, { directory: string; total: number; parts: Map<number, string>; updatedAt: number }>();
let lastEmit = 0;

function bridgesDir(): string {
  return path.join(os.homedir(), ".local", "state", "openchamber-colony", "bridges");
}

async function readBridges(): Promise<Bridge[]> {
  let names: string[] = [];
  try {
    names = await fs.readdir(bridgesDir());
  } catch {
    return [];
  }
  const bridges: Bridge[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const raw = JSON.parse(await fs.readFile(path.join(bridgesDir(), name), "utf8")) as Partial<Bridge>;
      if (
        typeof raw.port !== "number" ||
        typeof raw.token !== "string" ||
        typeof raw.canonical !== "string" ||
        typeof raw.projectID !== "string" ||
        typeof raw.directory !== "string"
      ) {
        continue;
      }
      let alive = true;
      if (typeof raw.pid === "number") {
        try {
          process.kill(raw.pid, 0);
        } catch (error) {
          // Windows emulates signals and some Unix builds deny probing a
          // process we do not own. Only a definitely missing process is dead;
          // the loopback /health check remains the source of truth.
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "ESRCH" || code === "ENOENT") alive = false;
        }
      }
      if (alive) bridges.push(raw as Bridge);
      else await fs.unlink(path.join(bridgesDir(), name)).catch(() => undefined);
    } catch {
      // A half-written or foreign file is ignored.
    }
  }
  return bridges;
}

async function canonicalOf(directory: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", directory, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
      timeout: 5_000,
    });
    const common = stdout.trim();
    if (common) return path.dirname(common);
  } catch {
    // Older Git on Windows/macOS has no --path-format; fall through.
  }
  try {
    const { stdout } = await execFileAsync("git", ["-C", directory, "rev-parse", "--show-toplevel"], { timeout: 5_000 });
    return stdout.trim() || directory;
  } catch {
    return directory;
  }
}

async function findBridge(directory: string | null): Promise<Bridge | null> {
  const all = await readBridges();
  if (all.length === 0) return null;
  if (!directory) return all[0];
  const direct = all.find((bridge) => samePath(bridge.canonical, directory) || samePath(bridge.directory, directory));
  if (direct) return direct;
  const canonical = await canonicalOf(directory);
  const byCanonical = all.find((bridge) => samePath(bridge.canonical, canonical));
  if (byCanonical) return byCanonical;
  // A project nested inside a bridged tree (a worktree, a subfolder) has no
  // bridge of its own, and an exact match never finds one: the panel sat on
  // "starting" forever. Take the deepest bridge that contains this directory.
  const resolved = path.resolve(canonical);
  const inside = all
    .map((bridge) => ({ bridge, root: path.resolve(bridge.canonical) }))
    .filter(({ root }) => resolved === root || resolved.startsWith(root + path.sep))
    .sort((a, b) => b.root.length - a.root.length);
  return inside[0]?.bridge ?? null;
}

async function pluginFetch<T>(bridge: Bridge, route: string, init: RequestInit = {}, timeoutMs = 12_000): Promise<T> {
  const response = await fetch(`http://127.0.0.1:${bridge.port}${route}`, {
    ...init,
    headers: {
      authorization: `Bearer ${bridge.token}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!response.ok) throw new Error(body?.error ?? `Colony plugin answered HTTP ${response.status}`);
  if (body && body.ok === false) throw new Error(body.error ?? "Colony plugin refused the request");
  return body as T;
}

/** The plugin's own health, or null when it does not answer at all. */
async function pluginHealth(bridge: Bridge): Promise<{ ok?: boolean; active?: boolean; tools?: number; version?: string } | null> {
  try {
    return await pluginFetch<{ ok?: boolean; active?: boolean; tools?: number; version?: string }>(bridge, "/health", {}, 3_000);
  } catch {
    return null;
  }
}

async function isBridgeLive(bridge: Bridge): Promise<boolean> {
  try {
    const health = await pluginFetch<{ ok?: boolean; tools?: number; active?: boolean }>(bridge, "/health", {}, 3_000);
    return health.ok === true && health.active === true && (health.tools ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * The few numbers a panel needs to know something moved.
 *
 * `seq` is what the board reads from; `active` and `posts` are what the status
 * row shows. None of it grows with the colony.
 */
function colonySignal(projectID: string, state: unknown): { id?: string; seq?: number; active?: number; posts?: number } {
  if (!state || typeof state !== "object") return {};
  const snapshot = state as Record<string, unknown>;
  const counts = (snapshot.counts ?? {}) as Record<string, unknown>;
  return {
    id: typeof snapshot.id === "string" ? snapshot.id : undefined,
    seq: typeof snapshot.seq === "number" ? snapshot.seq : undefined,
    active: typeof counts.active === "number" ? counts.active : undefined,
    posts: typeof counts.posts === "number" ? counts.posts : undefined,
  };
}

/**
 * A session event named a session. Ask that colony for its state and push it
 * to the panel, so a finished turn shows up without a poll.
 *
 * Best effort by design: the panel still polls, so a failure here costs a
 * delay, never a wrong board. The event carries the project directory, which
 * is how the bridge is found; an event without one cannot be routed and is
 * skipped rather than guessed.
 */
/**
 * Keep the host's extension instructions in step with the colony's language.
 *
 * Best effort: a host that has not granted `instructions` answers with an
 * error, and the colony still runs, just without the language rule. The panel
 * asks again on the next save.
 */
let lastInstructions: { directory: string; language: string; text: string } | null = null;
/** The language the panel last saved, for notices the service writes itself. */
let colonyLanguage = "en";

async function applyColonyInstructions(directory: string, language: string): Promise<void> {
  try {
    const [write] = instructionWrites(directory, language);
    if (!write) return;
    // The panel re-asserts this on every load. The host already treats an
    // unchanged text as a no-op, but skipping the call keeps a minute's poll
    // from touching the service at all.
    if (lastInstructions && lastInstructions.directory === directory
      && lastInstructions.language === language && lastInstructions.text === write.text) return;
    await host.setInstructions(write.directory, write.text);
    lastInstructions = { directory, language, text: write.text };
  } catch (error) {
    console.error("[colony] could not set the language instruction", error);
  }
}

/**
 * Perform one decision from turn-events.ts against the colony that owns the
 * session. Best effort: the panel still polls, so a failure here costs a
 * delay, never a wrong board.
 */
async function performEventAction(action: EventAction): Promise<void> {
  if (action.kind === "ignore") return;
  try {
    const bridge = await findBridge(action.directory);
    if (!bridge || !(await isBridgeLive(bridge))) return;

    if (action.kind === "turn" || action.kind === "failed") {
      // The reply the host already carried is handed to the plugin, which
      // records it exactly where a host execution event would. No conversation
      // read, no 4-attempt poll for an answer that is already here.
      await pluginFetch(bridge, "/command", {
        method: "POST",
        body: JSON.stringify({
          op: "turnEnd",
          args: {
            sessionID: action.sessionId,
            summary: action.summary,
            failed: action.kind === "failed",
          },
        }),
      });
    }

    const result = await pluginFetch<{ ok: true; state: unknown }>(bridge, "/state");
    if (result.state) emitState(bridge.projectID, result.state);
  } catch {
    // The next poll is the fallback.
  }
}

/**
 * Tell the panel that a colony changed, without sending it the colony.
 *
 * The push used to carry a compacted state: 60 KB of the host's 64 KB event cap
 * on a real colony, and 66,637 with its ten longest posts, where the emit is
 * refused. Most of that weight was `tasks` and `members` with their whole
 * reports, which do not change as often as the board and are re-read on every
 * poll anyway.
 *
 * A signal cannot overflow, and the panel already knows how to read: it calls
 * `GET /state` on a poll, and now on this signal too.
 */
function emitState(projectID: string, state: unknown): void {
  pendingEmit.set(projectID, { signal: colonySignal(projectID, state), at: Date.now() });
  if (emitTimers.has(projectID)) return;
  const delay = Math.max(0, 250 - (Date.now() - lastEmit));
  const timer = setTimeout(async () => {
    emitTimers.delete(projectID);
    const payload = pendingEmit.get(projectID);
    pendingEmit.delete(projectID);
    if (!payload) return;
    lastEmit = Date.now();
    try {
      await host.emit("colony", payload);
    } catch (error) {
      // A host that did not start this process is the normal case while the
      // service is being probed by hand; a full stack in the host's log says
      // nothing a reader can act on.
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[colony] could not push to the panel: ${message}`);
    }
  }, delay);
  emitTimers.set(projectID, timer);
}

function parseSSEBlocks(buffer: string): { blocks: string[]; rest: string } {
  const blocks: string[] = [];
  let rest = buffer;
  let index = rest.indexOf("\n\n");
  while (index !== -1) {
    blocks.push(rest.slice(0, index));
    rest = rest.slice(index + 2);
    index = rest.indexOf("\n\n");
  }
  return { blocks, rest };
}

async function ensureEvents(bridge: Bridge): Promise<void> {
  const key = `${bridge.projectID}:${bridge.port}:${bridge.token.slice(0, 8)}`;
  if (connections.has(key)) return;
  const controller = new AbortController();
  connections.set(key, { controller, key });
  try {
    if (!(await isBridgeLive(bridge))) throw new Error("Colony plugin is not live");
    await pluginFetch(bridge, "/events/start", { method: "POST", body: "{}" });
    const response = await fetch(`http://127.0.0.1:${bridge.port}/events`, {
      headers: { authorization: `Bearer ${bridge.token}`, accept: "text/event-stream" },
      signal: controller.signal,
    });
    if (!response.ok || !response.body) throw new Error(`SSE HTTP ${response.status}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSSEBlocks(buffer);
      buffer = parsed.rest;
      for (const block of parsed.blocks) {
        const data = block
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (!data) continue;
        try {
          const payload = JSON.parse(data) as { type?: string; state?: unknown };
          if (payload.type === "state" && payload.state) emitState(bridge.projectID, payload.state);
        } catch {
          // Ignore malformed frames; the next state replaces them.
        }
      }
    }
  } catch (error) {
    if (!controller.signal.aborted) console.error("[colony] event stream ended", error);
  } finally {
    connections.delete(key);
    if (!controller.signal.aborted) {
      setTimeout(async () => {
        const current = await findBridge(bridge.canonical);
        if (current && current.port === bridge.port && current.token === bridge.token) void ensureEvents(current);
      }, 2_000);
    }
  }
}

async function refresh(): Promise<void> {
  const bridges = await readBridges();
  for (const bridge of bridges) void ensureEvents(bridge);
  void sweepQuestions();
}

/**
 * Drop questions the session no longer waits on.
 *
 * Measured: a question was answered or expired in the session, the host had no
 * record of it, and this service kept it in memory. It went on drawing the
 * pending mark on the sidebar row for hours, and the panel claimed a question
 * nobody could answer. Only a reply from the panel removed it.
 *
 * `sessions.status` is the host's own answer: `waiting` means the session is
 * blocked on the user, anything else means the question is gone.
 */
async function sweepQuestions(): Promise<void> {
  if (pendingQuestions.length === 0) return;
  const gone: string[] = [];
  for (const question of pendingQuestions) {
    // A question that just arrived is trusted for a while: the host's status
    // and the event that announced it can disagree for a moment, and dropping
    // it then would hide a question the user has to answer.
    if (!isPastGrace(question.at, Date.now(), QUESTION_GRACE_MS)) continue;
    try {
      const status = await host.sessions.status(question.sessionId);
      if (!isAnswerable(status.status)) gone.push(question.formId);
    } catch {
      // A session that is gone is a question that is gone.
      gone.push(question.formId);
    }
  }
  if (gone.length === 0) return;
  for (const formId of gone) pendingQuestions = removeQuestion(pendingQuestions, formId);
  void syncMarks();
}

function exportStamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "").replace(/[-:]/g, "").replace("T", "-");
}

function pruneExports(): void {
  const cutoff = Date.now() - 10 * 60_000;
  for (const [id, entry] of exportChunks) {
    if (entry.updatedAt < cutoff) exportChunks.delete(id);
  }
}

async function finishExport(body: { directory?: string; exportId?: string; mode?: string }): Promise<{ path: string; name: string; bytes: number }> {
  const id = String(body.exportId ?? "");
  if (!/^[a-z0-9-]{4,80}$/i.test(id)) throw new Error("Invalid export id");
  const entry = exportChunks.get(id);
  if (!entry) throw new Error("No export in progress for that id");
  const bridge = await findBridge(body.directory ?? entry.directory);
  if (!bridge) throw new Error("The colony plugin is not running yet. Open a chat in the project and retry.");
  if (entry.parts.size !== entry.total) throw new Error(`Export is incomplete (${entry.parts.size}/${entry.total})`);
  const chunks: Buffer[] = [];
  for (let index = 0; index < entry.total; index += 1) {
    const part = entry.parts.get(index);
    if (part === undefined) throw new Error(`Export chunk ${index} is missing`);
    chunks.push(Buffer.from(part, "base64"));
  }
  const data = Buffer.concat(chunks);
  if (data.length < 6 || data.subarray(0, 3).toString("ascii") !== "GIF") throw new Error("The export is not a GIF");
  const mode = body.mode === "mentions" ? "mentions" : "nest";
  const name = `colony-${mode}-${exportStamp()}.gif`;
  const dir = path.join(bridge.directory, ".openchamber", "exports");
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, name);
  await fs.writeFile(target, data);
  exportChunks.delete(id);
  return { path: target, name, bytes: data.length };
}

/**
 * Extension settings live in the service's own data directory: the host's
 * Integrations catalog does not surface an extension's integration card here,
 * so the panel is where the user configures this, and it must persist.
 */
function settingsFile(): string {
  const dir = process.env.OPENCHAMBER_SERVICE_DATA_DIR || path.join(os.homedir(), ".local", "state", "openchamber-colony");
  return path.join(dir, "decision.json");
}

type StoredDecision = { enabled?: boolean | string; source?: string };

async function readDecisionSettings(): Promise<Record<string, string> | null> {
  try {
    const raw = JSON.parse(await fs.readFile(settingsFile(), "utf8")) as StoredDecision;
    // 0.19.0 wrote a source; anything but "off" meant the advisor was on.
    const enabled = raw.enabled !== undefined ? raw.enabled === true || raw.enabled === "true" : Boolean(raw.source && raw.source !== "off");
    return { enabled: String(enabled) };
  } catch {
    return null;
  }
}

/**
 * What the settings page shows: the switch, where Jev goes right now, where the
 * credential came from, and a live answer from the model. The key never leaves
 * the service, and the state comes from a real call rather than from "a file
 * exists", because a source that would fail every request must say so here.
 */
async function decisionStatus(): Promise<Record<string, unknown>> {
  const settings = readSettings(await readDecisionSettings());
  const resolved = resolve(settings);
  const target = resolveOpenChamber();
  if ("error" in resolved) {
    return {
      enabled: settings.enabled,
      openchamberSource: target.selected,
      configured: false,
      usable: false,
      keyFrom: "none",
      model: null,
      error: resolved.error,
    };
  }
  const result = await probe(resolved);
  return {
    enabled: settings.enabled,
    openchamberSource: target.selected,
    via: resolved.source.id,
    configured: resolved.usable,
    usable: resolved.usable && result.ok,
    keyFrom: resolved.keyFrom,
    url: resolved.provider.url,
    path: resolved.provider.path,
    model: result.model ?? resolved.provider.model,
    error: result.ok ? null : result.error ?? "The model did not answer.",
  };
}

/** The switch is the whole stored state. */
async function writeDecisionSettings(next: { enabled?: boolean }): Promise<void> {
  const file = settingsFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify({ enabled: Boolean(next.enabled) }, null, 2)}\n`, "utf8");
}

/**
 * The session the user is reading, per project. One service answers every
 * project's panels, so a single value let the last panel to report win: a
 * question from project A was relayed into project B's session.
 */
const activeSessions = new Map<string, string>();

/** The reader's session for the project a question came from. */
function activeSessionFor(directory: string | null): string {
  if (!directory) return "";
  for (const [scope, sessionId] of activeSessions) {
    if (samePath(scope, directory)) return sessionId;
  }
  return "";
}

/**
 * A question asked in a session nobody is looking at stays invisible there.
 * The user chose to have it arrive where they are: the panel reports which
 * session it is, and a question from anywhere else is relayed to it once.
 */
async function relayQuestion(question: PendingQuestion): Promise<void> {
  const target = activeSessionFor(question.directory);
  if (!shouldRelay(target, question.sessionId)) return;
  try {
    await host.sessions.send(target, relayText(question, colonyLanguage));
  } catch (error) {
    console.error("[colony] could not relay the question", error);
  }
}

/** Questions waiting on the user, one per session. */
let pendingQuestions: PendingQuestion[] = [];

/**
 * Show the pending question on the session's sidebar row, so it is visible
 * from anywhere in the app and not only in this extension's own panel.
 */
async function syncMarks(): Promise<void> {
  const marked = new Set<string>();
  for (const question of pendingQuestions) {
    try {
      await host.setMark(
        { sessionId: question.sessionId },
        // A Remixicon name, checked against the host's own pattern
        // (GUEST_STATUS_VIEW_ICON: /^[a-z0-9][a-z0-9-]{0,39}$/). A file path
        // here is rejected with a 400 and the mark is never drawn, which is
        // what "panel/ant.svg" did: the pending-question mark never appeared.
        { icon: "question", tone: "warning", text: markText(question) },
      );
      marked.add(question.sessionId);
    } catch (error) {
      // A host without the marks grant is not an error worth failing over.
      console.error("[colony] could not mark the session", error);
    }
  }
  const previous = marksApplied;
  marksApplied = marked;
  for (const sessionId of previous) {
    if (marked.has(sessionId)) continue;
    try {
      await host.setMark({ sessionId }, null);
    } catch {
      // best effort
    }
  }
}

let marksApplied = new Set<string>();
/** A question is trusted for this long before its session's status can drop it.
 * The event and the status are read at different moments; a question that is
 * still being answered must not vanish under the reader. */
const QUESTION_GRACE_MS = 60_000;

function constantTimeEqual(actual: string | undefined, expected: string): boolean {
  const left = createHash("sha256").update(actual ?? "").digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

const server = http.createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    const readBody = async (): Promise<string> => {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.byteLength;
        if (size > BODY_MAX) throw new Error("Request body too large");
        chunks.push(buffer);
      }
      return Buffer.concat(chunks).toString("utf8");
    };

    try {
      // Only the host proxy knows this bearer; the panel never sees it.
      if (SERVICE_TOKEN && !constantTimeEqual(req.headers.authorization, `Bearer ${SERVICE_TOKEN}`)) {
        send(401, { ok: false, error: "Unauthorized" });
        return;
      }
      // The host probes /health with the same bearer it uses for every call.
      if (req.method === "GET" && url.pathname === "/health") {
        const bridges = await readBridges();
        send(200, { status: "ok", bridges: bridges.length });
        return;
      }

      if (req.method === "GET" && url.pathname === "/bridges") {
        const bridges = await readBridges();
        send(200, {
          status: "ok",
          bridges: bridges.map(({ token: _token, ...bridge }) => bridge),
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/state") {
        const bridge = await findBridge(url.searchParams.get("directory"));
        if (!bridge) {
          send(200, { status: "starting", state: null, code: "NO_BRIDGE" });
          return;
        }
        // A bridge registered and answering but with no tools means the OpenCode
        // plugin is not loaded, which is not "starting" and never becomes one.
        // The docs describe the case: when OpenChamber did not start the OpenCode
        // it talks to, or OPENCODE_CONFIG is set, the managed plugin never
        // arrives. Saying "try again in a moment" then is a lie that never ends.
        // One round trip answers both questions: no health at all means the
        // plugin is not there yet, and a health without tools means it will not
        // be there later either.
        const health = await pluginHealth(bridge);
        if (health === null) {
          send(200, { status: "starting", state: null, code: "NO_BRIDGE" });
          return;
        }
        if (health.ok !== true || health.active !== true || (health.tools ?? 0) === 0) {
          send(200, { status: "starting", state: null, code: "PLUGIN_INACTIVE", health });
          return;
        }
        const result = await pluginFetch<{ ok: true; state: unknown }>(bridge, "/state");
        send(200, {
          status: "ok",
          state: result.state,
          bridge: { port: bridge.port, canonical: bridge.canonical, projectID: bridge.projectID },
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/colonies") {
        // Every colony this host can see, not only the one the open project
        // owns: a worktree or a sandbox has its own projectID and would
        // otherwise be invisible from the panel.
        const requested = url.searchParams.get("directory");
        const currentBridge = requested ? await findBridge(requested) : null;
        const bridges = await readBridges();
        const list: ColonySummary[] = [];
        await Promise.all(
          bridges.map(async (bridge) => {
            try {
              const result = await pluginFetch<{ ok: true; state: unknown }>(bridge, "/state", {}, 4_000);
              const summary = summarize({
                state: (result.state ?? null) as Parameters<typeof summarize>[0]["state"],
                projectID: bridge.projectID,
                directory: bridge.directory,
                canonical: bridge.canonical,
                port: bridge.port,
                current: Boolean(currentBridge) && currentBridge!.projectID === bridge.projectID,
              });
              if (summary) list.push(summary);
            } catch {
              // A bridge that stopped answering is not an error for the list.
            }
          }),
        );
        send(200, { status: "ok", colonies: rankSummaries(list) });
        return;
      }

      if (req.method === "GET" && url.pathname === "/catalog") {
        const bridge = await findBridge(url.searchParams.get("directory"));
        if (!bridge || !(await isBridgeLive(bridge))) {
          send(200, { ok: false, code: "NO_BRIDGE", models: [], saved: null });
          return;
        }
        const result = await pluginFetch<{ ok: true; models: unknown[]; saved: unknown }>(bridge, "/catalog");
        send(200, { ok: true, models: result.models, saved: result.saved });
        return;
      }

      if (req.method === "POST" && url.pathname === "/session-events") {
        // The host posts every event a package subscribed to. A slow answer
        // drops that event, so this answers as soon as it has taken it.
        // The body is read with the SDK's own parser: the service handled a
        // hand-rolled shape before, and a field the host added never reached it.
        const raw = await readBody();
        const request = readSessionEventRequest(raw);
        if (!request) {
          send(400, { ok: false, error: "not a session event" });
          return;
        }

        const question = readQuestion(request.event, request.content);
        if (question) {
          // The host may post the same question again (a reconnect, a retry).
          // Relaying it each time spends one of the 60 prompts an hour the host
          // allows a service, for a message the reader already has. Only a
          // question that is new to the queue is relayed.
          const fresh = isNewQuestion(pendingQuestions, question);
          pendingQuestions = addQuestion(pendingQuestions, question);
          if (fresh) {
            void syncMarks();
            void relayQuestion(question);
          }
        } else {
          // The decision is made from the event itself, including the reply the
          // host already carries in `content`. turn-events.ts owns that rule and
          // its tests; this only performs it.
          void performEventAction(eventAction(request));
        }
        send(200, { ok: true });
        return;
      }

      if (req.method === "GET" && url.pathname === "/decision") {
        // The panel asks whether the decision model works. The key itself never
        // leaves the service, and the answer comes from a real call rather than
        // from "a key exists": a stored key that the provider refuses is the
        // failure this page exists to catch.
        const status = await decisionStatus();
        send(200, { status: "ok", ...status });
        return;
      }

      if (req.method === "POST" && url.pathname === "/settings") {
        // The key is write-only from the panel's point of view: it is saved
        // here and never echoed back, so a screen share cannot leak it.
        const body = JSON.parse((await readBody()) || "{}") as StoredDecision & { clear?: boolean };
        if (body.clear) {
          await writeDecisionSettings({ enabled: false });
          send(200, { ok: true, enabled: false });
          return;
        }
        await writeDecisionSettings({ enabled: body.enabled === true });
        // Where Jev goes is OpenChamber's decision, so nothing else is stored.
        // The project file still carries the switch, so the queen's tool knows
        // whether the advisor is on without reading the service's directory.
        const dir = url.searchParams.get("directory") || "";
        if (dir) {
          try {
            const file = path.join(dir, ".openchamber", "colony.json");
            await fs.mkdir(path.dirname(file), { recursive: true });
            let existing: Record<string, unknown> = {};
            try {
              existing = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
            } catch {
              existing = {};
            }
            const { decision: _previous, ...rest } = existing as { decision?: unknown };
            void _previous;
            await fs.writeFile(
              file,
              `${JSON.stringify({ ...rest, version: 1, decision: { enabled: body.enabled === true }, updatedAt: Date.now() }, null, 2)}\n`,
              "utf8",
            );
          } catch (error) {
            console.error("Failed to publish the decision switch:", (error as Error)?.message ?? error);
          }
        }
        const status = await decisionStatus();
        send(200, { ok: true, ...status });
        return;
      }

      // Model defaults live in the project file, not in the colony: a user must
      // be able to choose model, provider and effort BEFORE a colony exists,
      // and the plugin reads this same file when it starts.
      if (url.pathname === "/models") {
        const dir = url.searchParams.get("directory") || "";
        if (!dir) {
          send(400, { ok: false, error: "directory is required" });
          return;
        }
        const file = path.join(dir, ".openchamber", "colony.json");
        if (req.method === "GET") {
          try {
            const raw = JSON.parse(await fs.readFile(file, "utf8")) as {
              models?: { queen?: string; worker?: string; rotation?: string[] };
              language?: string;
            };
            send(200, { status: "ok", models: raw.models ?? null, language: raw.language ?? null });
          } catch {
            send(200, { status: "ok", models: null, language: null });
          }
          return;
        }
        if (req.method === "POST") {
          const body = JSON.parse((await readBody()) || "{}") as {
            queen?: string | null;
            worker?: string | null;
            rotation?: string[];
          };
          const models: Record<string, unknown> = {};
          if (typeof body.queen === "string" && body.queen.trim()) models.queen = body.queen.trim();
          if (typeof body.worker === "string" && body.worker.trim()) models.worker = body.worker.trim();
          if (Array.isArray(body.rotation)) {
            models.rotation = body.rotation.filter((item) => typeof item === "string" && item.trim()).slice(0, 8);
          }
          try {
            await fs.mkdir(path.dirname(file), { recursive: true });
            // Keep whatever else the file carries: the language lives here too,
            // and saving models must not silently reset it to English.
            let existing: Record<string, unknown> = {};
            try {
              existing = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
            } catch {
              existing = {};
            }
            await fs.writeFile(
              file,
              `${JSON.stringify({ ...existing, version: 1, models, updatedAt: Date.now() }, null, 2)}\n`,
              "utf8",
            );
            send(200, { ok: true, models });
          } catch (error) {
            send(500, { ok: false, error: String((error as Error)?.message ?? error) });
          }
          return;
        }
      }

      if (url.pathname === "/language") {
        const dir = url.searchParams.get("directory") || "";
        if (!dir) {
          send(400, { ok: false, error: "directory is required" });
          return;
        }
        const file = path.join(dir, ".openchamber", "colony.json");
        if (req.method === "GET") {
          try {
            const raw = JSON.parse(await fs.readFile(file, "utf8")) as { language?: string };
            send(200, { status: "ok", language: raw.language ?? "en" });
          } catch {
            send(200, { status: "ok", language: "en" });
          }
          return;
        }
        if (req.method === "POST") {
          const body = JSON.parse((await readBody()) || "{}") as { language?: string };
          const language = String(body.language ?? "en");
          try {
            await fs.mkdir(path.dirname(file), { recursive: true });
            let existing: Record<string, unknown> = {};
            try {
              existing = JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
            } catch {
              existing = {};
            }
            await fs.writeFile(
              file,
              `${JSON.stringify({ ...existing, version: 1, language, updatedAt: Date.now() }, null, 2)}\n`,
              "utf8",
            );
            // The language reaches agents as a host instruction, not as prompt
            // text: the host gives it from the system prompt, once per
            // session, under "From the extension Colony:".
            colonyLanguage = language;
            await applyColonyInstructions(dir, language);
            send(200, { ok: true, language });
          } catch (error) {
            send(500, { ok: false, error: String((error as Error)?.message ?? error) });
          }
          return;
        }
      }

      if (req.method === "GET" && url.pathname === "/settings") {
        // The panel asks for settings on every load. Re-assert the language
        // here as well as on save: a colony started before this version, or a
        // host that restarted, would otherwise have no instruction at all.
        const settingsDir = url.searchParams.get("directory");
        if (settingsDir) {
          const raw = await fs
            .readFile(path.join(settingsDir, ".openchamber", "colony.json"), "utf8")
            .then((text) => JSON.parse(text) as { language?: string })
            .catch(() => ({ language: "en" }));
          colonyLanguage = raw.language ?? "en";
          await applyColonyInstructions(settingsDir, colonyLanguage);
        }
        // One source of truth: `readSettings` owns the default, including the
        // "no file yet means ON" case. Re-deriving the boolean here is how this
        // route came to answer false while /decision answered true, so the
        // switch snapped back to off whenever the panel reloaded.
        send(200, { status: "ok", enabled: readSettings(await readDecisionSettings()).enabled });
        return;
      }

      if (req.method === "POST" && url.pathname === "/decision") {
        // Advisory only: the score is shown, never applied. A model that is
        // down or unsure returns null and the colony carries on without it.
        const body = JSON.parse((await readBody()) || "{}") as {
          task?: string;
          summary?: string;
          files?: unknown;
          tests?: unknown;
        };
        const resolved = resolve(readSettings(await readDecisionSettings()));
        if ("error" in resolved || !resolved.usable) {
          send(200, { ok: false, code: "NOT_CONFIGURED", score: null });
          return;
        }
        const files = Array.isArray(body.files) ? body.files.map(String) : [];
        const tests = Array.isArray(body.tests) ? body.tests : [];
        const scored = await scoreReport(resolved, {
          task: String(body.task ?? ""),
          summary: String(body.summary ?? ""),
          files,
          tests: tests.map((test) => {
            const item = test as { name?: unknown; result?: unknown };
            return `${String(item.name ?? "")}:${String(item.result ?? "")}`;
          }),
        });
        if ("error" in scored) {
          send(200, { ok: false, code: "FAILED", score: null, error: scored.error });
          return;
        }
        send(200, { ok: true, score: scored.decision, model: scored.model ?? null });
        return;
      }

      if (req.method === "DELETE" && url.pathname === "/questions") {
        // Forget a question without answering it: the host may already have
        // dropped it, and a stale one must not pin the panel forever.
        const body = JSON.parse((await readBody()) || "{}") as { formId?: string };
        const formId = String(body.formId ?? "");
        if (!formId) {
          send(400, { ok: false, error: "formId is required" });
          return;
        }
        pendingQuestions = removeQuestion(pendingQuestions, formId);
        void syncMarks();
        send(200, { ok: true });
        return;
      }

      if (req.method === "POST" && url.pathname === "/active") {
        // The panel says which session the user is reading right now, and for
        // which project. Without the project it overwrote another project's
        // reader and relayed that project's questions here.
        const body = JSON.parse((await readBody()) || "{}") as { sessionId?: string; directory?: string };
        const sessionId = String(body.sessionId ?? "");
        const scope = String(body.directory ?? "");
        if (!scope) {
          send(400, { ok: false, error: "directory is required" });
          return;
        }
        if (sessionId) activeSessions.set(scope, sessionId);
        else activeSessions.delete(scope);
        send(200, { ok: true, active: sessionId });
        return;
      }

      if (req.method === "GET" && url.pathname === "/questions") {
        // One service answers every project, so the queue is shared. A panel
        // that did not say where it was got every project's questions and
        // offered to answer forms belonging to a worker the user cannot see.
        // The directory the panel already sends with /state is the filter.
        const sessionId = url.searchParams.get("session");
        const asked = url.searchParams.get("directory");
        const here = asked ? await findBridge(asked) : null;
        const scoped = questionsFor(pendingQuestions, here?.directory ?? asked ?? null);
        send(200, {
          status: "ok",
          questions: sessionId ? scoped.filter((item) => item.sessionId === sessionId) : scoped,
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/questions/answer") {
        const body = JSON.parse((await readBody()) || "{}") as {
          formId?: string;
          answers?: Record<string, unknown>;
          dismiss?: boolean;
          message?: string;
        };
        const formId = String(body.formId ?? "");
        const question = pendingQuestions.find((item) => item.formId === formId);
        if (!question) {
          send(404, { ok: false, error: "That question is no longer pending" });
          return;
        }
        // The queue is a memory of an event, not the host's truth. Measured: a
        // session finished, the host resolved its question on its own, and this
        // service still held it; answering from the panel then pushed values
        // into a form nobody was waiting on. Ask the host first: only a session
        // in `waiting` has a form to answer.
        try {
          const status = await host.sessions.status(question.sessionId);
          if (!isAnswerable(status.status)) {
            pendingQuestions = removeQuestion(pendingQuestions, formId);
            void syncMarks();
            send(200, { ok: false, stale: true, error: "That session is no longer waiting for an answer." });
            return;
          }
        } catch {
          pendingQuestions = removeQuestion(pendingQuestions, formId);
          void syncMarks();
          send(200, { ok: false, stale: true, error: "That session is gone." });
          return;
        }
        const values = body.dismiss ? null : buildAnswer(question, body.answers ?? {});
        try {
          await host.sessions.answerForm(question.sessionId, formId, values, body.message);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Could not answer the question";
          // The host saying the request is gone means it will never be
          // answerable: drop it, or the panel shows a question forever.
          if (/no longer waiting|not found|unknown form/i.test(message)) {
            pendingQuestions = removeQuestion(pendingQuestions, formId);
            void syncMarks();
            send(200, { ok: false, stale: true, error: message });
            return;
          }
          // A refusal from the host is a failure, not an answer: answering 200
          // made the panel show "answered" for a form the host had rejected.
          send(500, { ok: false, error: message });
          return;
        }
        pendingQuestions = removeQuestion(pendingQuestions, formId);
        void syncMarks();
        send(200, { ok: true });
        return;
      }

      if (req.method === "GET" && url.pathname === "/shot") {
        const bridge = await findBridge(url.searchParams.get("directory"));
        if (!bridge) {
          send(404, { ok: false, error: "No bridge for this directory" });
          return;
        }
        const shot = await readShot(bridge.directory, url.searchParams.get("path") ?? "");
        if (!shot) {
          send(404, { ok: false, error: "Not an image inside this project" });
          return;
        }
        // Base64 in JSON: the host types every service answer as text, so raw
        // bytes would not survive the trip.
        send(200, { ok: true, type: shot.type, data: shot.data.toString("base64") });
        return;
      }

      if (req.method === "POST" && url.pathname === "/command") {
        const body = JSON.parse((await readBody()) || "{}") as {
          directory?: string;
          op?: string;
          args?: Record<string, unknown>;
        };
        if (!body.op) {
          send(400, { ok: false, error: "op is required" });
          return;
        }
        const bridge = await findBridge(body.directory ?? null);
        if (!bridge || !(await isBridgeLive(bridge))) {
          send(200, { ok: false, code: "NO_BRIDGE", error: "The colony plugin is not running yet. Open a chat in the project and retry." });
          return;
        }
        const result = await pluginFetch<{ ok: boolean; result?: unknown; error?: string }>(bridge, "/command", {
          method: "POST",
          body: JSON.stringify({ op: body.op, args: body.args ?? {} }),
        });
        send(200, result);
        return;
      }

      if (req.method === "POST" && url.pathname === "/export/chunk") {
        const body = JSON.parse((await readBody()) || "{}") as {
          directory?: string;
          exportId?: string;
          index?: number;
          total?: number;
          data?: string;
        };
        const id = String(body.exportId ?? "");
        if (!/^[a-z0-9-]{4,80}$/i.test(id)) {
          send(400, { ok: false, error: "Invalid export id" });
          return;
        }
        const index = Number(body.index);
        const total = Number(body.total);
        if (!Number.isInteger(index) || !Number.isInteger(total) || index < 0 || total < 1 || total > 512 || index >= total) {
          send(400, { ok: false, error: "Invalid export chunk" });
          return;
        }
        const data = String(body.data ?? "");
        if (data.length > 52_000 || /[^a-z0-9+/=]/i.test(data)) {
          send(400, { ok: false, error: "Invalid export payload" });
          return;
        }
        pruneExports();
        let entry = exportChunks.get(id);
        if (!entry || entry.total !== total) {
          entry = { directory: String(body.directory ?? ""), total, parts: new Map(), updatedAt: Date.now() };
          exportChunks.set(id, entry);
        }
        entry.parts.set(index, data);
        entry.updatedAt = Date.now();
        send(200, { ok: true, result: { received: entry.parts.size, total } });
        return;
      }

      if (req.method === "POST" && url.pathname === "/export/finish") {
        const body = JSON.parse((await readBody()) || "{}") as {
          directory?: string;
          exportId?: string;
          mode?: string;
        };
        const result = await finishExport(body);
        send(200, { ok: true, result });
        return;
      }

      send(404, { ok: false, error: "Not found" });
    } catch (error) {
      // A handler that threw is a service failure, not a successful answer
      // carrying bad news. Answering 200 made the panel's `friendlyError` see a
      // generic message and lose the difference between "the host refused" and
      // "this service broke", which is the difference a reader acts on.
      send(500, { ok: false, error: String((error as Error)?.message ?? error) });
    }
  })();
});

server.headersTimeout = 5_000;
server.requestTimeout = REQUEST_TIMEOUT_MS;

server.on("error", (error) => {
  console.error("[colony] service error", error);
});

server.listen(PORT, "127.0.0.1", () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : PORT;
  console.log(`[colony] service listening on 127.0.0.1:${port}`);
  void refresh();
  setInterval(() => void refresh(), 5_000);
});

async function shutdown(): Promise<void> {
  for (const connection of connections.values()) connection.controller.abort();
  connections.clear();
  for (const timer of emitTimers.values()) clearTimeout(timer);
  emitTimers.clear();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
