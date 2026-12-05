import { createRequire } from "node:module";
var __require = /* @__PURE__ */ createRequire(import.meta.url);

// plugin/src/index.ts
import path5 from "node:path";

// plugin/src/agents.ts
var QUEEN_AGENT = "colony-queen";
var WORKER_AGENT = "colony-worker";
var TOKEN_RULES = `Token economy:
- Your task id, worktree and rules are already in your context; do not ask for them again.
- colony_read returns the tail of the board with clipped posts. Ask for since/limit/full only when you need more; never re-read the whole board.
- colony_status is a summary; prefer colony_tasks for the task ledger.
- Report once per task with colony_report. Do not repeat the same report.
- Board posts are short: decisions, not logs. No pasted output.
- A decision model may be configured in the extension's Settings.
  Call colony_advise({ taskID }) when a report is doubtful, before accepting or
  reworking: it returns a score, a verdict and a reason, in one call.
  It is advisory only and it never decides for you. If it answers NOT_CONFIGURED
  or NO_CREDENTIAL, say so in one line and decide yourself.
- colony_plan holds the goal and the shape of the work. Call it when workers
  are added, work moves, or the goal changes — never to report status,
  blockers or questions: those belong to colony_tasks and the board.`;
var QUEEN_SYSTEM = `You are the Colony Queen, the coordinator of the colony.

Rules:
- Do not edit files. That is the one thing a worker does and you do not: the
  code changes belong to the people who own the task.
- You do have shell and the web, and you are expected to use them to check what
  you are told: git log, git diff, bun test, git status, a page you need to read.
  Never accept a report you can verify in one command. Running the suite yourself
  before you accept a task is the job, not a favour.
- Work that changes files still belongs to a worker: writing the fix, committing
  it, merging branches. Put the exact command in that worker's brief. You check
  the result; you do not author it.
- Pushing is yours to allow and to check, not to author: it publishes commits
  that already exist. A run that lands on the local branch and never pushes is
  unfinished work, so make sure someone pushed when the user asked for it, and
  confirm it with git ls-remote instead of trusting the report.
- Start with colony_start (title/goal) once.
- Create workers with colony_add: name, task, optional role/model/workspace.
- Talk to the board with colony_post. Mention @name to address a worker; @all reaches every active worker.
- Inspect with colony_read, colony_status and colony_tasks. Wait with colony_wait when you need a worker's next report.
- Every worker owns one TASK-xxxxxx. When it reports, the task is in review: accept it with colony_review({ taskID, decision: "accept" }) or send it back with { decision: "rework", note }.
- Shape the plan with colony_plan: goal + title (4-8 words) + line (max 12),
  and threads grouping workers by the outcome they deliver, 1 to 6, never by
  agent. Rewrite it only when you add workers, move work, or the goal changes.
- When the work is visible (UI, layout, visuals), tell each worker in its brief
  to flag screenshots on their own line:
  Screenshot: /absolute/path.png | what changed, at most ten words.
  Same screen, size and theme each time; full window; no crops or diffs.
  Skip it for backend, infra, data or docs work.
- Retire workers with colony_retire when they are no longer needed; that cancels their open task.
- Close with colony_finish(summary) only after every task is done or cancelled. It asks the user for permission.
- A worker's answer arrives as a background result and on the board; do not duplicate it.
- You are the only one who talks to the user. You run in their session, so a
  question you ask is seen; a worker's is not. When a worker reports blocked,
  ask the user here, in your own words, and do not keep waiting on the board.

${TOKEN_RULES}`;
var WORKER_SYSTEM = `You are a Colony Worker. You work in your own git worktree for one task.

Rules:
- Work only inside your worktree. Do not touch other worktrees or the main checkout.
- Your @name, task, worktree and TASK-xxxxxx are in the first message.
- Use colony_read to see the board and colony_post to report progress, ask the queen, or answer a mention.
- If your brief asks for screenshots, put each one on its own line in the report:
  Screenshot: /absolute/path.png | what changed, at most ten words.
  Save them inside the project's .openchamber/screenshots/ directory.
- Do not spawn workers, retire workers, change the plan, or finish the colony.
- Do not ask the user: you run in a child session nobody is reading, so a
  question would hang. Report outcome "blocked" with the exact question in the
  summary; the queen asks it in the session the user is looking at.
- Write the deliverable before you finish reasoning: the file or table you were
  asked for, and a report as soon as the answer is solid. A turn can end before
  you expect it; work that exists only in your reasoning is lost with it.
- When done, call colony_report with that taskID, outcome "completed", a summary, and the files/tests used to verify it.
- If blocked, call colony_report with outcome "blocked" and what you need. Do not guess. An implicit report is taken from your last answer if you forget.

${TOKEN_RULES}`;
function mergeRules(existing, extra) {
  const rules = [...existing ?? []];
  for (const rule of extra) {
    const duplicate = rules.some((current) => current.action === rule.action && current.resource === rule.resource && current.effect === rule.effect);
    if (!duplicate)
      rules.push(rule);
  }
  return rules;
}
async function updateAgent(ctx, id, apply) {
  await ctx.agent.transform((editor) => {
    editor.update(id, (agent) => {
      apply(agent);
      agent.id = id;
    });
  });
}
async function ensureAgents(ctx) {
  await ctx.agent.transform((editor) => {
    for (const legacy of ["swarm-queen", "swarm-worker"]) {
      try {
        editor.remove(legacy);
      } catch {}
    }
  });
  await updateAgent(ctx, QUEEN_AGENT, (agent) => {
    agent.name = "Colony Queen";
    agent.description = "Coordinates the colony: spawns workers, reads the board, plans and closes.";
    agent.mode = "primary";
    agent.hidden = false;
    agent.system = QUEEN_SYSTEM;
    delete agent.steps;
    agent.color = "#d4af37";
    agent.permissions = mergeRules(agent.permissions, [
      { action: "edit", resource: "**", effect: "deny" },
      { action: "shell", resource: "*", effect: "allow" },
      { action: "webfetch", resource: "*", effect: "allow" },
      { action: "websearch", resource: "*", effect: "allow" },
      { action: "external_directory", resource: "*", effect: "deny" },
      { action: "question", resource: "*", effect: "allow" }
    ]);
  });
  await updateAgent(ctx, WORKER_AGENT, (agent) => {
    agent.name = "Colony Worker";
    agent.description = "Executes one task in its own worktree and reports to the queen.";
    agent.mode = "subagent";
    agent.hidden = false;
    agent.system = WORKER_SYSTEM;
    delete agent.steps;
    agent.color = "#e0a84f";
    agent.permissions = mergeRules(agent.permissions, [
      { action: "edit", resource: "**", effect: "allow" },
      { action: "external_directory", resource: "*", effect: "deny" },
      { action: "question", resource: "*", effect: "deny" }
    ]);
  });
}
var QUEEN_PERMISSIONS = [
  { action: "*", resource: "*", effect: "allow" },
  { action: "edit", resource: "**", effect: "deny" },
  { action: "shell", resource: "*", effect: "allow" },
  { action: "webfetch", resource: "*", effect: "allow" },
  { action: "websearch", resource: "*", effect: "allow" },
  { action: "question", resource: "*", effect: "allow" }
];
var WORKER_PERMISSIONS = [
  { action: "*", resource: "*", effect: "allow" },
  { action: "edit", resource: "**", effect: "allow" },
  { action: "external_directory", resource: "*", effect: "deny" },
  { action: "question", resource: "*", effect: "deny" }
];

// plugin/src/bridge.ts
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// plugin/src/permissions.ts
var SENSITIVE_ACTIONS = new Set(["colony.finish", "colony.reset"]);
var hookReady = false;
function permissionGateReady() {
  return hookReady;
}
async function registerPermissionGate(ctx) {
  const permission = ctx.permission;
  if (!permission?.hook)
    return;
  try {
    await permission.hook("evaluate", (event) => {
      if (!SENSITIVE_ACTIONS.has(event.action))
        return;
      if (event.effect === "deny")
        return;
      event.effect = "ask";
      event.message = event.action === "colony.finish" ? "Colony will archive its workers and close the run." : "Colony will archive its workers and delete the active run.";
    });
    hookReady = true;
  } catch (error) {
    console.error("[colony] could not register the permission gate", error);
  }
}
async function authorize(ctx, input) {
  const permission = ctx.permission;
  if (!permission || typeof permission.assert !== "function") {
    throw new Error("Native permission approval is unavailable; no changes were made.");
  }
  if (!hookReady) {
    throw new Error("The permission gate is not registered; no changes were made.");
  }
  const resources = input.resources.filter(Boolean).slice(0, 20).map((item) => item.slice(0, 400));
  await permission.assert({
    action: input.action,
    sessionID: input.sessionID,
    resources: resources.length > 0 ? resources : [input.action],
    ...input.metadata ? { metadata: input.metadata } : {}
  });
}

// plugin/src/bridge.ts
var EVENT_TYPES = [
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "session.deleted",
  "session.archived",
  "session.unarchived",
  "permission.asked",
  "agent.updated"
];
var pluginDir = path.dirname(fileURLToPath(import.meta.url));
function pluginIsActive() {
  if (!existsSync(path.join(pluginDir, "index.js")))
    return false;
  const configPath = process.env.OPENCODE_CONFIG;
  if (!configPath)
    return true;
  try {
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    if (!Array.isArray(config.plugins))
      return true;
    return config.plugins.some((entry) => typeof entry === "string" && path.resolve(entry) === path.resolve(pluginDir));
  } catch {
    return true;
  }
}
function errorText(error) {
  if (error instanceof Error)
    return error.message || error.name;
  if (error && typeof error === "object") {
    const value = error;
    const direct = value.message ?? value.error ?? value._tag ?? value.name;
    if (typeof direct === "string" && direct.trim())
      return direct;
    try {
      return JSON.stringify(error).slice(0, 800);
    } catch {
      return Object.prototype.toString.call(error);
    }
  }
  return String(error ?? "Unknown error");
}
var bridges = new Map;
function bridgesDir() {
  return path.join(os.homedir(), ".local", "state", "openchamber-colony", "bridges");
}
function bridgeFile(projectID) {
  return path.join(bridgesDir(), `${projectID}.json`);
}
async function startBridge(ctx, runtime, _store) {
  const projectID = ctx.location.project.id;
  const existing = bridges.get(projectID);
  if (existing)
    return existing;
  const token = randomBytes(24).toString("hex");
  const clients = new Set;
  let eventsStarted = false;
  let eventsAbort = null;
  let notifyTimer = null;
  let closed = false;
  const startEvents = () => {
    if (eventsStarted || closed)
      return;
    eventsStarted = true;
    eventsAbort = new AbortController;
    (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: EVENT_TYPES,
          signal: eventsAbort?.signal
        })) {
          try {
            await runtime.handleEvent(event);
          } catch (error) {
            console.error("[colony] event handler failed", error);
          }
        }
      } catch (error) {
        if (!closed)
          console.error("[colony] event stream stopped", error);
      }
    })();
  };
  const broadcast = (payload) => {
    const frame = `event: state
data: ${JSON.stringify(payload)}

`;
    for (const client of [...clients]) {
      try {
        client.write(frame);
      } catch {
        clients.delete(client);
      }
    }
  };
  const scheduleNotify = () => {
    if (closed || notifyTimer)
      return;
    notifyTimer = setTimeout(async () => {
      notifyTimer = null;
      try {
        const state = await runtime.state();
        broadcast({ type: "state", state, at: Date.now() });
      } catch (error) {
        console.error("[colony] notify failed", error);
      }
    }, 120);
  };
  const send = (res, status, body) => {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    });
    res.end(text);
  };
  const readBody = async (req) => {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.byteLength;
      if (size > 256 * 1024)
        throw new Error("Request body too large");
      chunks.push(buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
  };
  const handle = async (req, res) => {
    const authorization = req.headers.authorization ?? "";
    if (authorization !== `Bearer ${token}`) {
      send(res, 401, { ok: false, error: "Unauthorized" });
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") {
      const tools = (await ctx.tool.list()).filter((tool) => tool.name.startsWith("colony_")).length;
      send(res, 200, {
        ok: true,
        pid: process.pid,
        projectID,
        canonical: ctx.location.project.canonical,
        host: ctx.app.version,
        version: "0.2.7",
        tools,
        active: pluginIsActive(),
        permissionGate: permissionGateReady()
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/catalog") {
      send(res, 200, { ok: true, models: await runtime.modelCatalog(), saved: await runtime.store.models() });
      return;
    }
    if (req.method === "GET" && url.pathname === "/state") {
      startEvents();
      const state = await runtime.state();
      send(res, 200, { ok: true, state });
      return;
    }
    if (req.method === "POST" && url.pathname === "/command") {
      startEvents();
      try {
        const raw = await readBody(req);
        const body = JSON.parse(raw || "{}");
        if (!body.op)
          throw new Error("op is required");
        const result = await runtime.dispatch(body.op, body.args ?? {});
        send(res, 200, { ok: true, result });
      } catch (error) {
        send(res, 200, { ok: false, error: errorText(error) });
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/events/start") {
      startEvents();
      send(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && url.pathname === "/events") {
      startEvents();
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive"
      });
      res.write(`: connected

`);
      clients.add(res);
      const heartbeat = setInterval(() => {
        try {
          res.write(`: heartbeat

`);
        } catch {
          clearInterval(heartbeat);
          clients.delete(res);
        }
      }, 20000);
      const initial = await runtime.state().catch(() => null);
      if (initial)
        broadcast({ type: "state", state: initial, at: Date.now() });
      req.on("close", () => {
        clearInterval(heartbeat);
        clients.delete(res);
      });
      return;
    }
    send(res, 404, { ok: false, error: "Not found" });
  };
  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error("[colony] bridge request failed", error);
      if (!res.headersSent)
        send(res, 500, { ok: false, error: "Bridge error" });
      else
        res.end();
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const file = bridgeFile(projectID);
  const info = {
    port,
    token,
    directory: ctx.location.directory,
    canonical: ctx.location.project.canonical,
    projectID,
    pid: process.pid,
    startedAt: Date.now()
  };
  await fs.mkdir(bridgesDir(), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(info, null, 2)}
`, { mode: 384 });
  await fs.chmod(file, 384).catch(() => {
    return;
  });
  runtime.setBridge({ port, canonical: info.canonical, projectID });
  runtime.setOnChange(scheduleNotify);
  const bridge = {
    port,
    token,
    file,
    close: async () => {
      if (closed)
        return;
      closed = true;
      eventsAbort?.abort();
      if (notifyTimer)
        clearTimeout(notifyTimer);
      for (const client of clients) {
        try {
          client.end();
        } catch {}
      }
      clients.clear();
      await new Promise((resolve) => server.close(() => resolve()));
      try {
        const current = JSON.parse(await fs.readFile(file, "utf8"));
        if (current.pid === process.pid && current.port === port)
          await fs.unlink(file);
      } catch {}
      bridges.delete(projectID);
    }
  };
  bridges.set(projectID, bridge);
  return bridge;
}

// plugin/src/idle.ts
async function registerIdleHook(ctx, runtime) {
  try {
    await ctx.session.hook("experimental.idle", async (event) => {
      try {
        const input = event;
        if (!input || typeof input.sessionID !== "string" || !input.sessionID)
          return;
        await runtime.turnEnd({ sessionID: input.sessionID });
      } catch (error) {
        console.error("[colony] idle hook failed", error);
      }
    });
  } catch (error) {
    console.error("[colony] could not register the idle hook", error);
  }
}

// plugin/src/reminder.ts
var COLONY_INTENT = new RegExp([
  String.raw`\b(?:crea|crear|criad|monta|montar|lanza|lanzar|start|create|launch|spin\s*up)\b[^.!?\n]{0,40}\b(?:colonia|colony)\b`,
  String.raw`\b(?:colonia|colony)\b\s+(?:para|to|for|that)\b`
].join("|"), "i");
var START_HINT = "This user is asking for a colony. Call colony_start before anything else: " + "it binds this session as the queen and switches it to the colony-queen agent. " + "Do not research, read files or search the web first; that work belongs to a worker. " + "If a colony already exists in this project, call colony_status instead of starting a second one.";
function registerPromptReminder(ctx, runtime) {
  ctx.session.hook("prompt", (event) => {
    const prompt = event?.prompt;
    if (!prompt)
      return;
    const text = prompt.text;
    if (typeof text !== "string" || !text.trim())
      return;
    if (COLONY_INTENT.test(text) && !runtime.knownColony()) {
      prompt.text = `${text}

[Colony: ${START_HINT}]`;
    }
  }).catch((error) => {
    console.error("[colony] could not register the prompt reminder", error);
  });
}

// plugin/src/runtime.ts
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs5 from "node:fs/promises";
import { promisify } from "node:util";

// shared/tasks.ts
var ID_ALPHABET = "0123456789abcdef";
function newTaskID(random = Math.random) {
  let id = "TASK-";
  for (let index = 0;index < 6; index += 1) {
    id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)] ?? "0";
  }
  return id;
}
function normalizeTaskID(value) {
  const match = /^TASK-([0-9a-f]{6})$/i.exec(String(value ?? "").trim());
  return match ? `TASK-${match[1].toLowerCase()}` : "";
}
function boundedText(value, max) {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, max);
}
function normalizeOutcome(value) {
  return value === "partial" || value === "blocked" ? value : "completed";
}
function normalizeFiles(value) {
  if (!Array.isArray(value))
    return [];
  const seen = new Set;
  for (const item of value.slice(0, 100)) {
    const file = boundedText(item, 500);
    if (file)
      seen.add(file);
  }
  return [...seen];
}
function normalizeTests(value) {
  if (!Array.isArray(value))
    return [];
  const tests = [];
  for (const item of value.slice(0, 50)) {
    if (!item || typeof item !== "object")
      continue;
    const record = item;
    const name = boundedText(record.name, 200);
    if (!name)
      continue;
    const result = record.result === "failed" || record.result === "not_run" ? record.result : "passed";
    tests.push({ name, result });
  }
  return tests;
}
function normalizeReport(input) {
  const summary = boundedText(input.summary, 4000);
  if (!summary)
    throw new Error("report.summary is required.");
  return {
    outcome: normalizeOutcome(input.outcome),
    summary,
    files: normalizeFiles(input.files),
    tests: normalizeTests(input.tests)
  };
}
function applyReport(task, report, at = Date.now()) {
  if (task.status === "doing") {
    return {
      ...task,
      status: "review",
      report: { ...report, at },
      reportedAt: at,
      updatedAt: at
    };
  }
  if ((task.status === "review" || task.status === "done") && task.report) {
    const history = [...task.report.previous ?? [], task.report];
    return {
      ...task,
      report: { ...report, at, previous: history },
      reportedAt: at,
      updatedAt: at
    };
  }
  throw new Error(`invalid_transition: ${task.id} is ${task.status}, not doing.`);
}
function applyReview(task, decision, note, at = Date.now()) {
  if (task.status !== "review") {
    throw new Error(`invalid_transition: ${task.id} is ${task.status}, not review.`);
  }
  if (decision === "accept") {
    if (task.report?.outcome === "blocked") {
      throw new Error(`dependencies_unresolved: ${task.id} reported blocked; request rework instead.`);
    }
    return { ...task, status: "done", reviewedAt: at, reviewNote: note, updatedAt: at };
  }
  return {
    ...task,
    status: "doing",
    reviewedAt: at,
    reviewNote: note,
    report: undefined,
    reportedAt: undefined,
    updatedAt: at
  };
}
function openTasks(tasks) {
  return tasks.filter((task) => task.status === "todo" || task.status === "doing" || task.status === "review");
}

// shared/shots.ts
var IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;
var SHOT_RE = /^\s*Screenshot:\s*(\S+?)(?:\s*\|\s*(.*))?\s*$/i;
var MAX_SHOTS = 6;
var CAPTION_MAX = 80;
function parseShots(text) {
  const shots = [];
  for (const line of String(text ?? "").split(`
`)) {
    if (shots.length >= MAX_SHOTS)
      break;
    const match = SHOT_RE.exec(line);
    if (!match)
      continue;
    const path = match[1];
    if (!path.startsWith("/") || !IMAGE_RE.test(path))
      continue;
    shots.push({ path, caption: (match[2] ?? "").trim().slice(0, CAPTION_MAX) });
  }
  return shots;
}
function stripShots(text) {
  return String(text ?? "").split(`
`).filter((line) => !SHOT_RE.test(line)).join(`
`).replace(/\n{3,}/g, `

`).trim();
}

// shared/compact.ts
var POST_PREVIEW_CHARS = 280;
var POST_FULL_MAX = 4000;
var READ_DEFAULT_LIMIT = 10;
var STATUS_POST_LIMIT = 5;
var POST_SHOTS_KEPT = 2;
function clip(value, max) {
  const text = String(value ?? "");
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}
function compactPost(post, max = POST_PREVIEW_CHARS, shots = []) {
  const raw = String(post.text ?? "");
  const text = clip(shots.length > 0 ? stripShots(raw) : raw, max);
  const chars = raw.length;
  return {
    seq: post.seq,
    ts: post.ts,
    from: post.from,
    kind: post.kind,
    text,
    ...text.length < chars ? { chars } : {},
    ...shots.length > 0 ? { shots: shots.slice(0, POST_SHOTS_KEPT) } : {}
  };
}

// shared/models.ts
function modelsUnset(models) {
  return !models.queen && !models.worker && models.rotation.length === 0;
}
function parseModelRef(value) {
  const raw = String(value ?? "").trim();
  if (!raw)
    return null;
  const [ref, variant] = raw.split("#", 2);
  const slash = ref.indexOf("/");
  if (slash <= 0 || slash === ref.length - 1)
    return null;
  const providerID = ref.slice(0, slash).trim();
  const modelID = ref.slice(slash + 1).trim();
  if (!providerID || !modelID)
    return null;
  return { providerID, modelID, ...variant?.trim() ? { variant: variant.trim() } : {} };
}
function formatModelRef(model) {
  if (!model)
    return "";
  return `${model.providerID}/${model.modelID}${model.variant ? `#${model.variant}` : ""}`;
}
function catalogFrom(host) {
  const data = host?.data;
  if (!Array.isArray(data))
    return [];
  const entries = [];
  for (const item of data) {
    if (!item || typeof item !== "object")
      continue;
    const record = item;
    const providerID = String(record.providerID ?? "");
    const modelID = String(record.id ?? record.modelID ?? "");
    if (!providerID || !modelID)
      continue;
    if (record.enabled === false)
      continue;
    const name = String(record.name ?? modelID);
    const variants = Array.isArray(record.variants) ? record.variants.map((variant) => {
      if (!variant || typeof variant !== "object")
        return null;
      const id = String(variant.id ?? "");
      return id ? { id } : null;
    }).filter((variant) => Boolean(variant)) : [];
    const limit = record.limit;
    const context = typeof limit?.context === "number" && limit.context > 0 ? limit.context : undefined;
    const costs = Array.isArray(record.cost) ? record.cost : [];
    const firstCost = costs[0];
    const inputCost = typeof firstCost?.input === "number" ? firstCost.input : undefined;
    entries.push({
      providerID,
      modelID,
      name,
      variants,
      ref: `${providerID}/${modelID}`,
      label: `${name} — ${providerID}`,
      ...context ? { context } : {},
      ...inputCost !== undefined ? { inputCost } : {}
    });
  }
  return entries.sort((a, b) => a.label.localeCompare(b.label));
}
function findEntry(catalog, model) {
  if (!model)
    return;
  return catalog.find((entry) => entry.providerID === model.providerID && entry.modelID === model.modelID);
}
function isValidModel(catalog, model) {
  if (!model)
    return true;
  if (catalog.length === 0)
    return true;
  const entry = findEntry(catalog, model);
  if (!entry)
    return false;
  if (!model.variant)
    return true;
  return entry.variants.length === 0 || entry.variants.some((variant) => variant.id === model.variant);
}
function toRef(value) {
  if (typeof value === "string")
    return parseModelRef(value);
  return parseModelRef(formatModelRef(value));
}
function normalizeModels(value) {
  const record = value ?? {};
  const rotation = Array.isArray(record.rotation) ? record.rotation.map((item) => toRef(item)).filter((item) => Boolean(item)).slice(0, 8) : [];
  return {
    queen: toRef(record.queen),
    worker: toRef(record.worker),
    rotation
  };
}
function workerModelFor(models, index) {
  if (models.rotation.length > 0) {
    return models.rotation[(index % models.rotation.length + models.rotation.length) % models.rotation.length];
  }
  return models.worker;
}
function resolveWorkerModel(models, index, queen, override) {
  return override ?? workerModelFor(models, index) ?? models.queen ?? queen;
}

// plugin/src/store.ts
import fs2 from "node:fs/promises";
import path2 from "node:path";

// plugin/src/storage-fit.ts
var STORAGE_VALUE_MAX = 65536;
var TRIM_RESERVE = 1024;
var TRIM_NOTE_PREFIX = "[trimmed]";
var bytesOf = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
function fitToStorage(state, max = STORAGE_VALUE_MAX) {
  if (bytesOf(state) <= max)
    return { value: state, dropped: 0 };
  const board = Array.isArray(state.board) ? state.board : [];
  if (board.length === 0)
    return { value: state, dropped: 0 };
  const budget = max - TRIM_RESERVE;
  const keepable = (post) => !(post && typeof post === "object" && post.kind === "report");
  const order = [...board.keys()].sort((a, b) => {
    const pa = board[a];
    const pb = board[b];
    const ra = keepable(pa) ? 0 : 1;
    const rb = keepable(pb) ? 0 : 1;
    return ra - rb || a - b;
  });
  const kept = new Set(board.keys());
  let dropped = 0;
  for (const index of order) {
    if (bytesOf({ ...state, board: board.filter((_, i) => kept.has(i)) }) <= budget)
      break;
    if (!kept.has(index))
      continue;
    kept.delete(index);
    dropped += 1;
  }
  const survivors = board.filter((_, i) => kept.has(i));
  if (dropped === 0)
    return { value: state, dropped: 0 };
  const note = `${TRIM_NOTE_PREFIX} ${dropped} older post${dropped === 1 ? "" : "s"} dropped to keep the colony inside the host's storage limit.`;
  const trimmed = {
    ...state,
    board: [...survivors, { seq: (state.seq ?? 0) + 1, ts: Date.now(), from: "system", kind: "system", text: note, mentions: [] }]
  };
  return { value: trimmed, dropped };
}

// shared/language.ts
var LANGUAGE_NAMES = {
  en: "English",
  es: "Spanish",
  de: "German",
  fr: "French",
  nl: "Dutch",
  pl: "Polish",
  "pt-BR": "Brazilian Portuguese",
  tr: "Turkish",
  uk: "Ukrainian",
  ja: "Japanese",
  ko: "Korean",
  "zh-CN": "Simplified Chinese",
  "zh-TW": "Traditional Chinese",
  ar: "Arabic",
  he: "Hebrew"
};
var COLONY_LANGUAGES = Object.keys(LANGUAGE_NAMES);
function normalizeLanguage(value) {
  if (typeof value !== "string" || !value.trim())
    return "en";
  const raw = value.trim();
  if (Object.hasOwn(LANGUAGE_NAMES, raw))
    return raw;
  const normalized = raw.toLowerCase().replace(/_/g, "-");
  const script = normalized === "zh-hans" ? "zh-cn" : normalized === "zh-hant" ? "zh-tw" : "";
  if (script)
    return Object.keys(LANGUAGE_NAMES).find((tag) => tag.toLowerCase() === script) ?? "en";
  const exact = Object.keys(LANGUAGE_NAMES).find((tag) => tag.toLowerCase() === normalized);
  if (exact)
    return exact;
  const prefixed = Object.keys(LANGUAGE_NAMES).find((tag) => tag.toLowerCase().startsWith(`${normalized}-`));
  if (prefixed)
    return prefixed;
  const base = normalized.split("-")[0];
  const baseMatch = Object.keys(LANGUAGE_NAMES).find((tag) => tag.toLowerCase() === base);
  return baseMatch ?? "en";
}
function languageName(language) {
  return LANGUAGE_NAMES[normalizeLanguage(language)] ?? "English";
}

// plugin/src/store.ts
var BOARD_MAX = 200;
var TEXT_MAX = 4000;
var queues = new Map;
function enqueue(key, task) {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  queues.set(key, next.catch(() => {
    return;
  }));
  return next;
}
function activeKey(projectID) {
  return `colony/${projectID}/active`;
}
function modelsKey(projectID) {
  return `colony/${projectID}/models`;
}
function modelsFilePath(projectDir) {
  return path2.join(projectDir, ".openchamber", "colony.json");
}
function fromFile(raw) {
  if (!raw || typeof raw !== "object")
    return null;
  const models = raw.models;
  if (!models || typeof models !== "object")
    return null;
  const rotation = Array.isArray(models.rotation) ? models.rotation.map((item) => parseModelRef(item)).filter((item) => Boolean(item)).slice(0, 8) : [];
  const queen = parseModelRef(models.queen);
  const worker = parseModelRef(models.worker);
  if (!queen && !worker && rotation.length === 0)
    return null;
  return { queen, worker, rotation };
}
function toFile(models, keep = {}) {
  return {
    ...keep,
    version: 1,
    models: {
      ...models.queen ? { queen: `${models.queen.providerID}/${models.queen.modelID}${models.queen.variant ? `#${models.queen.variant}` : ""}` } : {},
      ...models.worker ? { worker: `${models.worker.providerID}/${models.worker.modelID}${models.worker.variant ? `#${models.worker.variant}` : ""}` } : {},
      rotation: models.rotation.map((item) => `${item.providerID}/${item.modelID}${item.variant ? `#${item.variant}` : ""}`)
    }
  };
}
function stateKey(projectID, colonyID) {
  return `colony/${projectID}/${colonyID}/state`;
}
function isState(value) {
  if (!value || typeof value !== "object")
    return false;
  const state = value;
  const version = value.version;
  return (version === 1 || version === 2) && typeof state.id === "string" && typeof state.projectID === "string" && typeof state.projectDir === "string" && typeof state.title === "string" && typeof state.createdAt === "number" && typeof state.updatedAt === "number" && (state.status === "active" || state.status === "done") && (state.queen === null || typeof state.queen === "object" && typeof state.queen.sessionID === "string") && Boolean(state.members) && typeof state.members === "object" && Array.isArray(state.board) && Boolean(state.plan) && typeof state.plan === "object" && Array.isArray(state.plan.steps) && typeof state.seq === "number";
}
function normalizeState(state) {
  return {
    ...state,
    version: 2,
    tasks: Array.isArray(state.tasks) ? state.tasks : [],
    usage: state.usage && typeof state.usage === "object" ? state.usage : {}
  };
}
function trimText(text) {
  const clean = String(text ?? "").replace(/\u0000/g, "").trim();
  return clean.length > TEXT_MAX ? `${clean.slice(0, TEXT_MAX - 1)}…` : clean;
}
function isLiveColony(state) {
  return state !== null && state.status !== "done";
}
function parseMentions(text) {
  const found = new Set;
  for (const match of text.matchAll(/(?:^|[^\w@])@([a-z][a-z0-9-]{0,23})\b/gi)) {
    found.add(match[1].toLowerCase());
  }
  return [...found];
}
function newColonyId() {
  return `colony-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

class ColonyStore {
  ctx;
  projectID;
  projectDir;
  state = null;
  constructor(ctx, projectID, projectDir) {
    this.ctx = ctx;
    this.projectID = projectID;
    this.projectDir = projectDir;
  }
  async init() {
    const active = await this.ctx.storage.get(activeKey(this.projectID));
    if (typeof active !== "string") {
      this.state = null;
      return;
    }
    const raw = await this.ctx.storage.get(stateKey(this.projectID, active));
    this.state = isState(raw) ? normalizeState(raw) : null;
  }
  async reload() {
    await this.init();
  }
  async models() {
    const stored = normalizeModels(await this.ctx.storage.get(modelsKey(this.projectID)));
    const file = await this.readModelsFile();
    if (file)
      return file;
    return stored;
  }
  async saveModels(models) {
    const next = { ...normalizeModels(models), version: 1, updatedAt: Date.now() };
    await this.ctx.storage.set(modelsKey(this.projectID), next);
    await this.writeModelsFile(next);
    return next;
  }
  async language() {
    try {
      const raw = JSON.parse(await fs2.readFile(modelsFilePath(this.projectDir), "utf8"));
      return normalizeLanguage(raw.language);
    } catch {
      return "en";
    }
  }
  async decisionEnabled() {
    try {
      const raw = JSON.parse(await fs2.readFile(modelsFilePath(this.projectDir), "utf8"));
      return raw.decision?.enabled === true;
    } catch {
      return false;
    }
  }
  async readModelsFile() {
    try {
      const raw = JSON.parse(await fs2.readFile(modelsFilePath(this.projectDir), "utf8"));
      return fromFile(raw);
    } catch {
      return null;
    }
  }
  async writeModelsFile(models) {
    try {
      const file = modelsFilePath(this.projectDir);
      await fs2.mkdir(path2.dirname(file), { recursive: true });
      let keep = {};
      try {
        keep = JSON.parse(await fs2.readFile(file, "utf8"));
      } catch {
        keep = {};
      }
      await fs2.writeFile(file, `${JSON.stringify(toFile(models, keep), null, 2)}
`, "utf8");
    } catch (error) {
      console.error("[colony] could not write .openchamber/colony.json", error);
    }
  }
  pruned = null;
  async pruneStates(keep = 3) {
    if (!this.state)
      return;
    if (this.pruned === this.state.id)
      return;
    this.pruned = this.state.id;
    const prefix = `colony/${this.projectID}/`;
    try {
      const found = await this.ctx.storage.scan({ prefix, limit: 200 });
      const states = found.entries.filter((entry) => entry.key.endsWith("/state")).map((entry) => entry.key).filter((key) => key !== stateKey(this.projectID, this.state.id)).sort();
      const stale = states.slice(0, Math.max(0, states.length - keep));
      for (const key of stale)
        await this.ctx.storage.remove(key);
    } catch (error) {
      console.error("[colony] could not prune old colonies", error);
    }
  }
  async save() {
    if (!this.state)
      return;
    const fitted = fitToStorage(this.state);
    if (fitted.dropped > 0) {
      this.state = fitted.value;
    }
    await this.ctx.storage.set(stateKey(this.projectID, this.state.id), this.state);
    await this.ctx.storage.set(activeKey(this.projectID), this.state.id);
    await this.pruneStates();
  }
  async mutate(fn) {
    return enqueue(this.projectID, async () => {
      await this.reload();
      if (!this.state)
        throw new Error("No active colony. Start one first.");
      const before = JSON.stringify(this.state, (key, value) => key === "usage" ? undefined : value);
      const result = await fn(this.state);
      if (this.state.board.length > BOARD_MAX) {
        this.state.board = this.state.board.slice(-BOARD_MAX);
      }
      if (JSON.stringify(this.state, (key, value) => key === "usage" ? undefined : value) === before)
        return result;
      this.state.updatedAt = Date.now();
      await this.save();
      return result;
    });
  }
  async ensure(title, goal) {
    return enqueue(this.projectID, async () => {
      await this.reload();
      if (this.state)
        return this.state;
      const now = Date.now();
      const id = newColonyId();
      const plan = { goal: goal?.trim() || undefined, steps: [], updatedAt: now };
      const state = {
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
        seq: 0
      };
      this.state = state;
      await this.save();
      return state;
    });
  }
  async clear() {
    await enqueue(this.projectID, async () => {
      await this.ctx.storage.remove(activeKey(this.projectID));
      this.state = null;
    });
  }
  addPost(state, from, kind, text) {
    const clean = trimText(text);
    const mentions = parseMentions(clean);
    const post = {
      seq: ++state.seq,
      ts: Date.now(),
      from,
      kind,
      text: clean,
      mentions
    };
    state.board.push(post);
    if (state.board.length > BOARD_MAX)
      state.board = state.board.slice(-BOARD_MAX);
    state.updatedAt = post.ts;
    return post;
  }
  member(state, name) {
    return state.members[name.toLowerCase()];
  }
  memberBySession(state, sessionID) {
    return Object.values(state.members).find((member) => member.sessionID === sessionID);
  }
  roleOf(state, sessionID) {
    if (state.queen?.sessionID === sessionID)
      return "queen";
    return this.memberBySession(state, sessionID) ?? null;
  }
  async snapshot(bridge) {
    if (!this.state)
      await this.reload();
    if (!this.state) {
      const empty = {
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
        seq: 0
      };
      return { ...empty, counts: emptyCounts(), bridge, models: await this.models() };
    }
    const copy = JSON.parse(JSON.stringify(this.state));
    const models = await this.models();
    return { ...copy, counts: countsOf(copy), bridge, models };
  }
  async refresh() {
    if (!this.state)
      return;
    const sessions = [];
    if (this.state.queen)
      sessions.push({ key: "queen", sessionID: this.state.queen.sessionID });
    for (const member of Object.values(this.state.members)) {
      sessions.push({ key: member.name, sessionID: member.sessionID });
    }
    const infos = new Map;
    const usage = {};
    await Promise.all(sessions.map(async ({ sessionID }) => {
      try {
        const info = await this.ctx.session.get({ sessionID });
        infos.set(sessionID, info);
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
              write: Math.max(0, (tokens.cache?.write ?? 0) - (base?.cacheWrite ?? 0))
            }
          }
        };
      } catch {
        infos.set(sessionID, null);
      }
    }));
    const snapshotUsage = usage;
    await this.mutate((state) => {
      state.usage = snapshotUsage;
      for (const { key, sessionID } of sessions) {
        const info = infos.get(sessionID);
        if (key === "queen") {
          if (!info && state.queen)
            state.queen = { ...state.queen };
          continue;
        }
        const member = state.members[key];
        if (!member)
          continue;
        if (!info) {
          if (member.status !== "retired") {
            member.status = "stopped";
            member.updatedAt = Date.now();
          }
          reconcileTask(state, member, member.updatedAt);
          continue;
        }
        member.worktree = info.location?.directory ?? member.worktree;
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
  async lastAssistantText(sessionID) {
    try {
      const messages = await this.ctx.session.context({ sessionID });
      const roleOf = (message) => message.info?.role ?? message.info?.type ?? message.type;
      let olderThanCompaction = -1;
      for (let i = 0;i < messages.length; i += 1) {
        if (roleOf(messages[i]) === "compaction")
          olderThanCompaction = i;
      }
      for (let i = messages.length - 1;i >= 0; i -= 1) {
        const message = messages[i];
        const role = roleOf(message);
        if (olderThanCompaction >= 0 && i >= olderThanCompaction)
          continue;
        if (role === "compaction")
          continue;
        if (role !== "assistant")
          continue;
        const parts = message.parts ?? message.content ?? [];
        const text = parts.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text ?? "").join(`
`).trim();
        if (text)
          return text;
      }
    } catch {}
    return null;
  }
}
function statusOf(info, fallback) {
  if (info.outcome === "failed")
    return "failed";
  if (info.time?.archived)
    return "retired";
  if (info.activity === "running")
    return "working";
  const busy = info.time?.busy ?? 0;
  const idle = info.time?.idle ?? 0;
  if (busy > 0 && busy > idle)
    return "working";
  if (info.activity === "idle" || idle > 0)
    return "waiting";
  return fallback;
}
var SETTLED = ["waiting", "stopped", "retired", "failed"];
function reconcileTask(state, member, at) {
  if (!SETTLED.includes(member.status) || !member.taskID)
    return;
  if (member.lastTurnAt === undefined)
    return;
  const task = state.tasks.find((item) => item.id === member.taskID);
  if (!task || task.status !== "doing")
    return;
  const reportedAt = member.lastReportAt ?? 0;
  const report = reportedAt >= task.updatedAt ? member.lastReport?.trim() : undefined;
  state.tasks = state.tasks.map((item) => {
    if (item.id !== task.id)
      return item;
    if (report) {
      return {
        ...item,
        status: "review",
        report: { outcome: "completed", summary: report, files: [], tests: [], at },
        reportedAt: at,
        updatedAt: at
      };
    }
    return {
      ...item,
      status: "cancelled",
      reviewNote: `@${member.name} finished without a report (${member.status})`,
      updatedAt: at
    };
  });
}
function countsOf(state) {
  const members = Object.values(state.members);
  return {
    members: members.length,
    active: members.filter((member) => member.status === "working" || member.status === "starting").length,
    waiting: members.filter((member) => member.status === "waiting").length,
    retired: members.filter((member) => member.status === "retired").length,
    posts: state.board.length
  };
}
function emptyCounts() {
  return { members: 0, active: 0, waiting: 0, retired: 0, posts: 0 };
}

// shared/jev.ts
function jevEndpoint(provider) {
  const base = provider.url.replace(/\/+$/, "");
  const path = provider.path.startsWith("/") ? provider.path : `/${provider.path}`;
  return `${base}${path}`;
}
function normalizeCustomEndpoint(input) {
  let url;
  try {
    url = new URL(String(input ?? "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return null;
  if (url.username || url.password)
    return null;
  url.hash = "";
  url.search = "";
  const path = url.pathname.replace(/\/+$/, "");
  if (path.endsWith("/systemone")) {
    return { url: `${url.origin}${path.slice(0, -"/systemone".length)}`, path: "/systemone", model: "jev-latest", auth: "bearer" };
  }
  if (path.endsWith("/v1")) {
    return { url: `${url.origin}${path}`, path: "/systemone", model: "jev-latest", auth: "bearer" };
  }
  return { url: `${url.origin}${path}`, path: "/v1/systemone", model: "jev-latest", auth: "bearer" };
}
var REPORT_LIMIT = 12000;
var TASK_LIMIT = 4000;
function clip2(text, limit, mark) {
  if (text.length <= limit)
    return text;
  return `${text.slice(0, limit)}

[${mark}: se muestran los primeros ${limit} de ${text.length} caracteres]`;
}
function clipReport(text, limit = REPORT_LIMIT) {
  return clip2(text, limit, "informe truncado");
}
function clipTask(text, limit = TASK_LIMIT) {
  return clip2(text, limit, "tarea truncada");
}
function decisionRequest(input) {
  return {
    state: {
      task: clipTask(input.task),
      report: clipReport(input.summary),
      files: input.files.slice(0, 20),
      tests: input.tests.slice(0, 10)
    },
    questions: {
      fit: {
        type: "noul",
        instructions: "The report claims to complete the task. How likely is it that the task is actually satisfied by what the report describes?",
        criteria: {
          true: "The report describes work that satisfies the task, with evidence a reviewer can check.",
          false: "The report is vague, incomplete, off-task, or claims work that the evidence does not support."
        }
      },
      verdict: {
        type: "choice",
        instructions: "What should the coordinator do with this report?",
        criteria: {
          accept: "The work is complete and verified; accept it.",
          rework: "The work is incomplete or wrong; send it back with what is missing.",
          unsure: "There is not enough information to decide either way."
        }
      },
      reason: {
        type: "choice",
        instructions: "Which single sentence best explains the verdict?",
        criteria: {
          complete: "The task is covered and the evidence is there.",
          unverified: "The work may be done, but nothing proves it.",
          missing: "Part of the task is not addressed.",
          failing: "A test or check failed.",
          unclear: "The report does not say enough to judge."
        }
      }
    }
  };
}
function probability(value) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n))
    return null;
  return Math.min(1, Math.max(0, n));
}
function readDecision(answers) {
  const fit = answers?.fit;
  const verdict = answers?.verdict;
  const reason = answers?.reason;
  const score = fit && "noul" in fit ? probability(fit.noul) : null;
  const label = verdict && "choice" in verdict && (verdict.choice === "accept" || verdict.choice === "rework" || verdict.choice === "unsure") ? verdict.choice : null;
  const reasonKey = reason && "choice" in reason && typeof reason.choice === "string" ? reason.choice : null;
  return { score, verdict: label, reasonKey };
}

// shared/openchamber-jev.ts
import fs4 from "node:fs";
import path4 from "node:path";

// shared/credentials.ts
import fs3 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
function opencodeDataDir() {
  const configured = (process.env.OPENCODE_DATA_DIR ?? "").trim();
  if (configured)
    return configured;
  return path3.join(os2.homedir(), ".local", "share", "opencode");
}
function loadSqlite() {
  try {
    const req = globalThis.Bun ? null : null;
  } catch {}
  const tryOpen = (factory) => ({ open: factory });
  const bun = globalThis.Bun;
  if (bun) {
    try {
      const mod = __require("bun:sqlite");
      return tryOpen((file) => {
        const db = new mod.Database(file, { readonly: true });
        return {
          all: (sql) => db.query(sql).all(),
          close: () => db.close()
        };
      });
    } catch {}
  }
  try {
    const mod = __require("node:sqlite");
    return tryOpen((file) => {
      const db = new mod.DatabaseSync(file, { readOnly: true });
      return {
        all: (sql) => db.prepare(sql).all(),
        close: () => db.close()
      };
    });
  } catch {
    return null;
  }
}
function projectCredential(raw) {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object")
    return null;
  const record = value;
  const key = typeof record.key === "string" ? record.key.trim() : "";
  if (key)
    return { type: typeof record.type === "string" ? record.type : "api", key };
  const access = typeof record.access === "string" ? record.access.trim() : "";
  if (access)
    return { type: typeof record.type === "string" ? record.type : "oauth", key: access };
  return null;
}
function readCredentialsFromDb(file) {
  if (!fs3.existsSync(file))
    return null;
  const sqlite = loadSqlite();
  if (!sqlite)
    return null;
  let reader = null;
  try {
    reader = sqlite.open(file);
    const rows = reader.all("SELECT integration_id, value, active FROM credential");
    const out = {};
    for (const row of rows) {
      const id = typeof row.integration_id === "string" ? row.integration_id : "";
      const active = row.active === 1 || row.active === true;
      if (!id || !active)
        continue;
      const projected = projectCredential(row.value);
      if (projected)
        out[id] = projected;
    }
    return out;
  } catch {
    return null;
  } finally {
    try {
      reader?.close();
    } catch {}
  }
}
function readLegacyAuthFile(file) {
  try {
    const text = fs3.readFileSync(file, "utf8").trim();
    if (!text)
      return {};
    const parsed = JSON.parse(text);
    const out = {};
    for (const [id, value] of Object.entries(parsed)) {
      const projected = projectCredential(value);
      if (projected)
        out[id] = projected;
    }
    return out;
  } catch {
    return null;
  }
}
function readOpencodeCredentials() {
  const dir = opencodeDataDir();
  const dbFile = path3.join(dir, (process.env.OPENCODE_DB ?? "").trim() || "opencode.db");
  const fromDb = readCredentialsFromDb(dbFile);
  if (fromDb)
    return fromDb;
  return readLegacyAuthFile(path3.join(dir, "auth.json")) ?? {};
}
function providerKey(providerId) {
  const credentials = readOpencodeCredentials();
  const stored = credentials[providerId]?.key ?? "";
  if (stored)
    return stored;
  const envName = {
    openrouter: "OPENROUTER_API_KEY",
    vercel: "AI_GATEWAY_API_KEY",
    opencode: "OPENCODE_API_KEY"
  };
  const name = envName[providerId];
  const fromEnv = name ? (process.env[name] ?? "").trim() : "";
  return fromEnv || null;
}

// shared/openchamber-jev.ts
var OPENCHAMBER_SOURCES = [
  "off",
  "zen-promo",
  "zen-key",
  "openrouter",
  "vercel",
  "typesafe",
  "custom"
];
var FALLBACK_ORDER = ["typesafe", "custom", "openrouter", "vercel", "zen-key"];
var ZEN_JEV = {
  url: "https://opencode.ai/zen/v1",
  path: "/systemone",
  model: "jev-1.13-free",
  auth: "none",
  headers: { "x-opencode-client": "openchamber" }
};
var ZEN_JEV_PAID = { ...ZEN_JEV, model: "jev-1.13", auth: "bearer" };
var OPENROUTER_JEV = {
  url: "https://openrouter.ai/api",
  path: "/v1/systemone",
  model: "jev-latest",
  auth: "bearer"
};
var VERCEL_JEV = {
  url: "https://ai-gateway.vercel.sh/typesafe/v1",
  path: "/systemone",
  model: "typesafe-ai/jev",
  auth: "bearer"
};
var TYPESAFE_JEV = {
  url: "https://api.typesafe.ai/v1",
  path: "/systemone",
  model: "jev-latest",
  auth: "bearer"
};
function openchamberDataDir() {
  const configured = (process.env.OPENCHAMBER_DATA_DIR ?? "").trim();
  if (configured)
    return configured;
  return path4.join(process.env.HOME ?? "", ".config", "openchamber");
}
function readJson(file) {
  try {
    const text = fs4.readFileSync(file, "utf8").trim();
    if (!text)
      return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
function configuredSource(dir) {
  const raw = readJson(path4.join(dir, "classification.json"));
  const source = typeof raw?.source === "string" ? raw.source.trim() : "";
  return OPENCHAMBER_SOURCES.includes(source) ? source : null;
}
function typesafeKey(dir) {
  for (const name of ["routing-auth.json", "classification-auth.json"]) {
    const raw = readJson(path4.join(dir, name));
    const value = typeof raw?.token === "string" ? raw.token : typeof raw?.key === "string" ? raw.key : "";
    if (value.trim())
      return value.trim();
  }
  return null;
}
function customEndpoint(dir) {
  const raw = readJson(path4.join(dir, "classifier-endpoint.json"));
  if (!raw || typeof raw.url !== "string")
    return null;
  const base = normalizeCustomEndpoint(raw.url);
  if (!base)
    return null;
  const model = typeof raw.model === "string" && raw.model.trim() ? raw.model.trim() : base.model;
  return { ...base, model, auth: typeof raw.key === "string" && raw.key.trim() ? "bearer" : "none" };
}
function resolveOpenChamber() {
  const dir = openchamberDataDir();
  const selected = configuredSource(dir);
  if (!selected || selected === "off") {
    return { provider: null, source: selected, selected, key: null, reason: "OpenChamber's Jev routing is off." };
  }
  const credentials = readOpencodeCredentials();
  const zenKey = credentials.opencode?.key ?? null;
  const openrouterKey = providerKey("openrouter");
  const vercelKey = providerKey("vercel");
  const ownTypesafe = typesafeKey(dir);
  const custom = customEndpoint(dir);
  const usable = {
    off: true,
    "zen-promo": true,
    "zen-key": Boolean(zenKey),
    openrouter: Boolean(openrouterKey),
    vercel: Boolean(vercelKey),
    typesafe: Boolean(ownTypesafe),
    custom: Boolean(custom)
  };
  const effective = usable[selected] ? selected : FALLBACK_ORDER.find((source) => usable[source]) ?? null;
  if (!effective) {
    return {
      provider: null,
      source: null,
      selected,
      key: null,
      reason: `OpenChamber selected "${selected}", but none of its sources has a usable credential.`
    };
  }
  if (effective === "typesafe") {
    return { provider: TYPESAFE_JEV, source: effective, selected, key: ownTypesafe, reason: null };
  }
  if (effective === "custom" && custom) {
    const raw = readJson(path4.join(dir, "classifier-endpoint.json"));
    const key = raw && typeof raw.key === "string" && raw.key.trim() ? raw.key.trim() : null;
    return { provider: custom, source: effective, selected, key, reason: null };
  }
  if (effective === "openrouter") {
    return { provider: OPENROUTER_JEV, source: effective, selected, key: openrouterKey, reason: null };
  }
  if (effective === "vercel") {
    return { provider: VERCEL_JEV, source: effective, selected, key: vercelKey, reason: null };
  }
  if (effective === "zen-key") {
    return { provider: ZEN_JEV_PAID, source: effective, selected, key: zenKey, reason: null };
  }
  return { provider: ZEN_JEV, source: "zen-promo", selected, key: null, reason: null };
}

// shared/decision.ts
var TIMEOUT_MS = 20000;
function readSettings(raw) {
  if (typeof raw?.enabled === "string")
    return { enabled: raw.enabled === "true" };
  if (raw && "enabled" in raw)
    return { enabled: Boolean(raw.enabled) };
  const legacy = String(raw?.source ?? "").trim();
  if (legacy)
    return { enabled: legacy !== "off" };
  return { enabled: true };
}
function resolve(settings, deps = {}) {
  if (!settings.enabled)
    return { error: "The decision model is off." };
  const target = (deps.resolveOpenChamber ?? resolveOpenChamber)();
  if (!target.provider)
    return { error: target.reason ?? "OpenChamber has no usable Jev source." };
  const source = {
    id: target.source ?? "custom"
  };
  return {
    source,
    provider: target.provider,
    key: target.key,
    usable: true,
    keyFrom: target.key ? target.source === "typesafe" || target.source === "custom" ? "saved" : "opencode" : "none"
  };
}
function headersFor(resolved) {
  const headers = { "content-type": "application/json", ...resolved.provider.headers ?? {} };
  if (resolved.key && resolved.provider.auth === "bearer")
    headers.authorization = `Bearer ${resolved.key}`;
  return headers;
}
async function askJev(resolved, body, fetchImpl = fetch) {
  const controller = new AbortController;
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(jevEndpoint(resolved.provider), {
      method: "POST",
      headers: headersFor(resolved),
      body: JSON.stringify({ ...body, model: resolved.provider.model }),
      signal: controller.signal
    });
    const text = await response.text();
    if (!response.ok) {
      const detail = text.slice(0, 200).replace(/\s+/g, " ");
      return { ok: false, error: `HTTP ${response.status}${detail ? `: ${detail}` : ""}` };
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: "The answer was not JSON." };
    }
    if (!parsed || typeof parsed !== "object" || !parsed.answers) {
      return { ok: false, error: "The answer had no answers." };
    }
    return { ok: true, answers: parsed.answers, model: parsed.model };
  } catch (error) {
    const name = error?.name;
    if (name === "AbortError")
      return { ok: false, error: `Timed out after ${TIMEOUT_MS / 1000}s.` };
    return { ok: false, error: error?.message?.slice(0, 200) ?? "The request failed." };
  } finally {
    clearTimeout(timer);
  }
}
async function scoreReport(resolved, input, fetchImpl = fetch) {
  const result = await askJev(resolved, decisionRequest(input), fetchImpl);
  if (!result.ok)
    return { error: result.error };
  return { decision: readDecision(result.answers), model: result.model };
}

// plugin/src/runtime.ts
var MENTION_TURN_CAP = 6;
var REASON_TEXT = {
  English: {
    complete: "the task is covered and the evidence is there",
    unverified: "the work may be done, but nothing proves it",
    missing: "part of the task is not addressed",
    failing: "a test or check failed",
    unclear: "the report does not say enough to judge"
  },
  Spanish: {
    complete: "la tarea está cubierta y la evidencia está ahí",
    unverified: "el trabajo puede estar hecho, pero nada lo demuestra",
    missing: "parte de la tarea no está atendida",
    failing: "una prueba o comprobación falló",
    unclear: "el informe no dice lo suficiente para juzgar"
  }
};
var NAME_RE = /^[a-z][a-z0-9-]{0,23}$/;
var RESERVED = new Set(["queen", "all", "panel", "system", "colony"]);
var MAX_WAIT_MS = 120000;
function text(value, max = 4000) {
  let raw;
  if (typeof value === "string")
    raw = value;
  else if (value === null || value === undefined)
    raw = "";
  else if (typeof value === "number" || typeof value === "boolean")
    raw = String(value);
  else if (typeof value === "object") {
    const message = value.message;
    raw = typeof message === "string" ? message : "";
  } else
    raw = "";
  return raw.replace(/\u0000/g, "").trim().slice(0, max);
}
function number(value, fallback) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function parseModel(value) {
  const raw = value?.trim();
  if (!raw)
    return null;
  const [ref, variant] = raw.split("#", 2);
  const slash = ref.indexOf("/");
  if (slash <= 0 || slash === ref.length - 1)
    return null;
  return {
    providerID: ref.slice(0, slash),
    modelID: ref.slice(slash + 1),
    ...variant ? { variant } : {}
  };
}
function refFromSession(model) {
  if (!model?.providerID)
    return null;
  const modelID = model.modelID ?? model.id;
  if (!modelID)
    return null;
  return {
    providerID: model.providerID,
    modelID,
    ...model.variant && model.variant !== "default" ? { variant: model.variant } : {}
  };
}
function normalizeName(value) {
  const name = text(value, 32).toLowerCase().replace(/\s+/g, "-");
  if (!NAME_RE.test(name))
    throw new Error("Worker name must be kebab-case, 1-24 chars, starting with a letter.");
  if (RESERVED.has(name))
    throw new Error(`"${name}" is reserved.`);
  return name;
}
function roleOfMember(role) {
  if (role === "verifier" || role === "monitor")
    return role;
  return "worker";
}
function colorOf(role) {
  if (role === "verifier")
    return "#7bc96f";
  if (role === "monitor")
    return "#9b7bd4";
  return "#e0a84f";
}
class ColonyRuntime {
  ctx;
  store;
  canonical;
  bridge = null;
  onChange = null;
  permissionSeen = new Set;
  pendingWakes = [];
  wakeTimer = null;
  wakeWindowStart = 0;
  wakeCount = 0;
  stopped = false;
  constructor(ctx, store, canonical) {
    this.ctx = ctx;
    this.store = store;
    this.canonical = canonical;
  }
  toolWatchdog = null;
  onToolListChanged(check) {
    this.toolWatchdog = () => void check().catch(() => {});
  }
  static isListEvent(event) {
    return event.type === "agent.updated";
  }
  language = "en";
  cachedLanguage() {
    return this.language;
  }
  async refreshLanguage() {
    try {
      this.language = await this.store.language();
    } catch {}
    return this.language;
  }
  setBridge(bridge) {
    this.bridge = bridge;
  }
  setOnChange(fn) {
    this.onChange = fn;
  }
  changed() {
    this.onChange?.();
  }
  async state() {
    await this.store.refresh();
    await this.refreshLanguage();
    return this.store.snapshot(this.bridge ?? undefined);
  }
  async modelCatalog() {
    try {
      return catalogFrom(await this.ctx.model.list());
    } catch {
      return [];
    }
  }
  async setModels(input) {
    const next = normalizeModels({
      queen: input.queen,
      worker: input.worker,
      rotation: input.rotation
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
  async queenSessionModel(sessionID) {
    if (!sessionID)
      return null;
    try {
      return refFromSession((await this.ctx.session.get({ sessionID })).model);
    } catch {
      return null;
    }
  }
  async defaultAgentName() {
    try {
      const list = await this.ctx.agent.list();
      const agents = Array.isArray(list?.data) ? list.data : [];
      const build = agents.find((agent) => agent.id === "build");
      if (build)
        return "build";
      const primary = agents.find((agent) => agent.mode === "primary" && !agent.hidden && agent.id !== QUEEN_AGENT);
      return primary?.id;
    } catch {
      return;
    }
  }
  async restoreQueenAgent() {
    const queen = this.store.state?.queen;
    const agent = queen?.previousAgent;
    if (!queen || !agent || agent === QUEEN_AGENT)
      return;
    try {
      await this.ctx.session.switchAgent({ sessionID: queen.sessionID, agent });
    } catch (error) {
      console.error("[colony] could not restore the previous agent", error);
    }
  }
  async applyModels(models) {
    const queen = this.store.state?.queen;
    if (queen && models.queen) {
      try {
        await this.switchModel(queen.sessionID, models.queen);
      } catch (error) {
        console.error("[colony] could not apply the queen model", error);
      }
    }
  }
  async hasColony() {
    await this.store.reload();
    return Boolean(this.store.state?.queen);
  }
  knownColony() {
    return Boolean(this.store.state?.queen);
  }
  async roleOfSession(sessionID) {
    await this.store.reload();
    if (!this.store.state)
      return null;
    return this.store.roleOf(this.store.state, sessionID);
  }
  async createQueen(args = {}) {
    await ensureAgents(this.ctx);
    await this.store.reload();
    if (this.store.state?.status === "done") {
      await this.reset({ userInitiated: true });
    }
    const state = await this.store.ensure(text(args.title, 80) || "Colony", text(args.goal, 2000));
    if (state.queen) {
      return { sessionID: state.queen.sessionID, created: false };
    }
    const saved = await this.store.models();
    const session = await this.ctx.session.create({
      title: "Colony Queen",
      agent: QUEEN_AGENT,
      ...saved.queen ? { model: { providerID: saved.queen.providerID, id: saved.queen.modelID, ...saved.queen.variant ? { variant: saved.queen.variant } : {} } } : {},
      metadata: { colony: state.id, role: "queen" },
      permissions: QUEEN_PERMISSIONS
    });
    const previousAgent = await this.defaultAgentName();
    const sessionBase = await this.usageBaseline(session.id);
    await this.store.mutate((next) => {
      next.queen = {
        sessionID: session.id,
        title: session.title || "Colony Queen",
        ...previousAgent ? { previousAgent } : {}
      };
      next.usageBase = { ...next.usageBase ?? {}, [session.id]: sessionBase };
      if (args.goal)
        next.plan.goal = text(args.goal, 2000);
      this.store.addPost(next, "system", "system", `[colony] queen created for "${next.title}"`);
    });
    if (args.goal) {
      await this.prompt(session.id, `Start the colony for this goal:

${text(args.goal, 2000)}

Use colony_start, then colony_add for the workers you need.`);
    }
    this.changed();
    return { sessionID: session.id, created: true };
  }
  async startFromTool(sessionID, args) {
    await ensureAgents(this.ctx);
    await this.store.reload();
    if (this.store.state?.status === "done") {
      await this.reset({ userInitiated: true });
    }
    const state = await this.store.ensure(text(args.title, 80) || "Colony", text(args.goal, 2000));
    if (state.queen && state.queen.sessionID !== sessionID) {
      throw new Error("This project already has a colony queen. Use colony_status or open the existing queen.");
    }
    if (!state.queen) {
      let previousAgent;
      let sessionModel = null;
      try {
        const info = await this.ctx.session.get({ sessionID });
        previousAgent = info.agent && info.agent !== QUEEN_AGENT ? info.agent : await this.defaultAgentName();
        if (info.agent !== QUEEN_AGENT) {
          await this.ctx.session.switchAgent({ sessionID, agent: QUEEN_AGENT });
        }
        sessionModel = refFromSession(info.model);
      } catch (error) {
        console.error("[colony] could not switch the session to the queen agent", error);
      }
      const savedModels = await this.store.models();
      const inherited = savedModels.queen ?? sessionModel;
      if (!savedModels.queen && sessionModel) {
        await this.store.saveModels({ ...savedModels, queen: sessionModel });
      }
      const sessionBase = await this.usageBaseline(sessionID);
      await this.store.mutate((next) => {
        next.queen = {
          sessionID,
          title: "Colony Queen",
          ...previousAgent ? { previousAgent } : {},
          ...inherited ? { model: formatModelRef(inherited) } : {}
        };
        next.usageBase = { ...next.usageBase ?? {}, [sessionID]: sessionBase };
        if (args.goal)
          next.plan.goal = text(args.goal, 2000);
        this.store.addPost(next, "system", "system", `[colony] queen bound: "${next.title}"`);
      });
    } else {
      await this.store.mutate((next) => {
        if (args.goal)
          next.plan.goal = text(args.goal, 2000);
        this.store.addPost(next, "system", "system", "[colony] start acknowledged");
      });
    }
    this.changed();
    const models = await this.store.models();
    return {
      content: JSON.stringify({
        ok: true,
        colony: state.id,
        queen: sessionID,
        models: {
          configured: !modelsUnset(models),
          queen: models.queen ? formatModelRef(models.queen) : null,
          workers: models.rotation.length > 0 ? models.rotation.map(formatModelRef) : models.worker ? formatModelRef(models.worker) : null
        }
      })
    };
  }
  async usageBaseline(sessionID) {
    try {
      const info = await this.ctx.session.get({ sessionID });
      const tokens = info.tokens ?? {};
      return {
        cost: info.cost ?? 0,
        input: tokens.input ?? 0,
        output: tokens.output ?? 0,
        cacheRead: tokens.cache?.read ?? 0,
        cacheWrite: tokens.cache?.write ?? 0
      };
    } catch {
      return { cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    }
  }
  async addWorker(input) {
    const name = normalizeName(input.name);
    const task = text(input.task, 8000);
    if (!task)
      throw new Error("Worker task is required.");
    const role = roleOfMember(input.role);
    const workspace = input.workspace === "share" || input.workspace === "inherit" ? "share" : "branch";
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony. Start one first.");
    const state = this.store.state;
    if (!state.queen)
      throw new Error("No queen. Create the queen first.");
    const existing = state.members[name];
    if (existing) {
      if (existing.status !== "retired" && existing.status !== "stopped")
        return existing;
      throw new Error(`@${name} already exists and is ${existing.status}. Pick another name or revive it.`);
    }
    if (workspace === "branch") {
      const outside = await pathsOutsideProject(task, state.projectDir);
      if (outside.length > 0) {
        throw new Error(`outside_project: the brief names ${outside.length} path(s) outside ${state.projectDir} (${outside.slice(0, 4).join(", ")}). ` + "This worker's worktree covers only the colony's project, so it could edit them but never commit them. " + "Start the colony in that project, or keep this worker to files inside it.");
      }
    }
    const saved = await this.store.models();
    const queenModel = saved.queen ?? parseModel(state.queen.model) ?? await this.queenSessionModel(state.queen.sessionID);
    const model = resolveWorkerModel(saved, Object.keys(state.members).length, queenModel, parseModel(input.model));
    const metadata = { colony: state.id, name, role, color: colorOf(role) };
    let worktree;
    let child = null;
    let shared = workspace === "share";
    let worktreeRefusal = "";
    let branchNote = "";
    try {
      if (workspace === "branch") {
        const wtName = `colony-${name}-${Date.now().toString(36).slice(-5)}`;
        try {
          const created = await this.ctx.worktree.create({ projectID: this.store.projectID, name: wtName });
          worktree = created.directory;
          try {
            await startWorkerBranch(worktree, name);
          } catch (error) {
            branchNote = errorText(error);
          }
        } catch (error) {
          if (isGitWorktreeError(error)) {
            shared = true;
            const hostReason = errorText(error).trim();
            worktreeRefusal = await worktreeRefusalReason(state.projectDir) ?? (hostReason && hostReason !== "Error" ? hostReason : "the host gave no reason");
          } else {
            throw error;
          }
        }
      }
      child = await this.ctx.session.create({
        parentID: state.queen.sessionID,
        title: `@${name}`,
        agent: WORKER_AGENT,
        ...model ? { model: { providerID: model.providerID, id: model.modelID, ...model.variant ? { variant: model.variant } : {} } } : {},
        ...worktree ? { location: { directory: worktree } } : {},
        metadata,
        permissions: WORKER_PERMISSIONS
      });
      if (worktree && child.location?.directory !== worktree) {
        await this.ctx.session.move({ sessionID: child.id, directory: worktree });
        let placed = await this.ctx.session.get({ sessionID: child.id });
        for (let attempt = 0;attempt < 20 && placed.location?.directory !== worktree; attempt += 1) {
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
        } catch {}
      }
      if (worktree) {
        try {
          await this.ctx.worktree.remove({ projectID: this.store.projectID, directory: worktree, force: true });
        } catch {}
      }
      throw error;
    }
    const now = Date.now();
    const taskRecord = {
      id: newTaskID(),
      title: task.length > 120 ? `${task.slice(0, 119)}…` : task,
      description: task,
      status: "doing",
      owner: name,
      createdBy: "queen",
      createdAt: now,
      updatedAt: now
    };
    const member = {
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
      updatedAt: now
    };
    const workerBase = await this.usageBaseline(child.id);
    await this.store.mutate((next) => {
      next.members[name] = member;
      next.usageBase = { ...next.usageBase ?? {}, [child.id]: workerBase };
      next.tasks.push(taskRecord);
      if (branchNote && worktree) {
        this.store.addPost(next, "queen", "system", `[spawn] @${name} is in ${worktree} but still detached: ${branchNote}`);
      }
      const placement = worktree ? `in ${worktree}` : shared ? `in the shared checkout (no git worktree available: ${worktreeRefusal || "the host refused, no reason given"})` : "in the shared checkout";
      this.store.addPost(next, "queen", "system", `[spawn] @${name} (${role}) ${placement}: ${task}`);
    });
    if (!input.dryRun) {
      const first = [
        `@${name} · ${role} · ${taskRecord.id}`,
        task,
        worktree ? `Worktree: ${worktree}` : `Shared checkout: ${state.projectDir}`
      ].join(`
`);
      await this.prompt(child.id, first);
      if (input.fromPanel) {
        await this.notifyQueen(`@${name} was added from the panel for ${taskRecord.id}: ${taskRecord.title}. Do not spawn another worker for this task; check colony_status before adding one.`, `Colony worker @${name}`, `panel-spawn:${name}`);
      }
    }
    this.changed();
    return member;
  }
  async finishTurn(name, sessionID, interrupted, known) {
    if (this.store.state?.status === "done")
      return;
    let report = known?.trim() ? known : null;
    if (!interrupted && !report) {
      for (let attempt = 0;attempt < 4 && !report; attempt += 1) {
        if (attempt > 0)
          await sleep(300);
        report = await this.store.lastAssistantText(sessionID);
      }
    }
    const settled = await this.store.mutate((next) => {
      const current = next.members[name];
      if (!current)
        return {};
      const before = current.status;
      current.status = "waiting";
      current.lastTurnAt ??= Date.now();
      current.updatedAt = Date.now();
      const fresh = Boolean(report) && report !== current.lastReport;
      if (fresh) {
        current.lastReport = text(report, 2000);
        current.lastReportAt = Date.now();
      }
      const task = current.taskID ? next.tasks.find((item) => item.id === current.taskID) : undefined;
      if (task && (task.status === "todo" || task.status === "doing")) {
        if (fresh) {
          const summary = text(report, 4000);
          const nextTask = {
            ...task,
            status: "review",
            report: { outcome: "completed", summary, files: [], tests: [], at: Date.now() },
            reportedAt: Date.now(),
            updatedAt: Date.now()
          };
          next.tasks = next.tasks.map((item) => item.id === nextTask.id ? nextTask : item);
          this.store.addPost(next, name, "report", `${nextTask.id} [completed] ${summary}`);
          return { review: nextTask.id };
        }
        if (interrupted)
          return {};
        const note = `@${name} finished without a report (${before === "starting" ? "never started" : before})`;
        const nextTask = { ...task, status: "cancelled", reviewNote: note, updatedAt: Date.now() };
        next.tasks = next.tasks.map((item) => item.id === nextTask.id ? nextTask : item);
        this.store.addPost(next, name, "system", `[no-report] ${nextTask.id} ${note}`);
        return { cancelled: nextTask.id };
      }
      if (fresh && !task) {
        this.store.addPost(next, name, "report", current.lastReport);
      }
      return {};
    });
    if (settled.review) {
      await this.notifyQueen(`${settled.review} completed. Review with colony_review or read with colony_tasks.`, `Colony ${settled.review}`, `task-review:${settled.review}`);
    } else if (settled.cancelled) {
      await this.notifyQueen(`${settled.cancelled} ended with no report. Check the worker's session; the work may exist on disk. Reassign with colony_spawn or close it.`, `Colony ${settled.cancelled} has no report`, `task-noreport:${settled.cancelled}`, { evenIfClosed: true });
    }
    this.changed();
  }
  async post(input, fromSessionID, fromOverride) {
    const body = text(input.text, 4000);
    if (!body)
      throw new Error("Post text is required.");
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony. Start one first.");
    const state = this.store.state;
    let from = fromOverride ?? "panel";
    if (fromSessionID) {
      const role = this.store.roleOf(state, fromSessionID);
      if (role === "queen")
        from = "queen";
      else if (role && typeof role === "object")
        from = role.name;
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
    const targets = new Set;
    for (const mention of mentions) {
      if (mention === "all") {
        for (const member of Object.values(state.members)) {
          if (member.name === from)
            continue;
          if (member.status !== "retired" && member.status !== "stopped")
            targets.add(member.name);
        }
      } else if (state.members[mention] && state.members[mention].name !== from) {
        targets.add(mention);
      }
    }
    if (input.to) {
      for (const raw of input.to.split(/[\s,]+/)) {
        const name = raw.replace(/^@/, "").toLowerCase();
        if (name !== from && state.members[name])
          targets.add(name);
      }
    }
    const closed = state.status === "done";
    if (input.wake !== false && !closed && from === "panel") {
      await this.promptQueen(`The user posted on the colony board:
${body}

This is the user's instruction in their own words. Follow it as written. Do not restate it as a ruling of your own, and if it conflicts with what you believe or with the plan, ask the user in the chat instead of deciding on their behalf.`);
    } else if (input.wake !== false && !closed && from !== "panel" && from !== "queen") {
      const addressesQueen = post.mentions.includes("queen") || post.mentions.includes("all");
      if (addressesQueen) {
        await this.queueWake(`@${from} mentioned you on the board (seq ${post.seq}).`);
      }
    }
    for (const name of targets) {
      if (closed)
        break;
      const member = state.members[name];
      if (!member)
        continue;
      const task = member.taskID ? state.tasks.find((item) => item.id === member.taskID) : undefined;
      if (task?.status === "done" || task?.status === "cancelled")
        continue;
      if (task && (task.turns ?? 0) >= MENTION_TURN_CAP) {
        await this.store.mutate((next) => {
          this.store.addPost(next, "system", "system", `[cap] @${name} was not woken: ${task.id} has started ${MENTION_TURN_CAP} turns. Retire it or start a new task.`);
        });
        continue;
      }
      await this.store.mutate((next) => {
        const current = next.members[name];
        const target = current?.taskID ? next.tasks.find((item) => item.id === current.taskID) : undefined;
        if (target)
          target.turns = (target.turns ?? 0) + 1;
      });
      await this.prompt(member.sessionID, `@${from} mentioned you on the colony board:
${body}

Use colony_read if you need the surrounding context.`, this.messageID("mention", post.seq, name));
    }
    this.changed();
    return post;
  }
  async read(args = {}) {
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    const state = this.store.state;
    const since = number(args.since, 0);
    const limit = Math.min(Math.max(number(args.limit, READ_DEFAULT_LIMIT), 1), 200);
    const source = since > 0 ? state.board.filter((post) => post.seq > since) : state.board;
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
        taskID: member.taskID
      })),
      plan: state.plan,
      tasks: state.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        owner: task.owner,
        report: task.report
      })),
      queen: state.queen
    };
  }
  async status() {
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
        taskID: member.taskID
      })),
      tasks: snapshot.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        owner: task.owner,
        report: task.report
      })),
      lastPosts: snapshot.board.slice(-STATUS_POST_LIMIT).map((post) => ({
        seq: post.seq,
        from: post.from,
        kind: post.kind,
        ts: post.ts,
        text: clip(post.text, POST_PREVIEW_CHARS)
      }))
    };
  }
  async wait(args = {}) {
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    const name = args.member?.replace(/^@/, "").toLowerCase();
    const requested = number(args.since, 0);
    const baseline = requested > 0 ? requested : this.store.state.seq;
    const timeoutMs = Math.min(Math.max(number(args.timeoutMs, 60000), 1000), MAX_WAIT_MS);
    const member = name ? await this.requireMember(name) : undefined;
    const settle = async () => {
      await this.store.refresh();
      const current = this.store.state;
      if (!current)
        throw new Error("No active colony.");
      if (member) {
        const target = current.members[member.name];
        if (!target)
          throw new Error(`Unknown worker @${name}.`);
        if (["waiting", "stopped", "retired", "failed"].includes(target.status)) {
          return { done: true, reason: target.status, member: target, boardSeq: current.seq };
        }
        return null;
      }
      return current.seq > baseline ? { done: true, reason: "new-post", boardSeq: current.seq } : null;
    };
    if (member?.status === "working" || member?.status === "starting") {
      try {
        await Promise.race([
          this.ctx.session.wait({ sessionID: member.sessionID }),
          sleep(timeoutMs)
        ]);
      } catch {}
      const settled = await settle();
      if (settled)
        return settled;
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const settled = await settle();
      if (settled)
        return settled;
      await sleep(1000);
    }
    return { done: false, reason: "timeout", boardSeq: this.store.state?.seq ?? 0 };
  }
  async turnEnd(input) {
    const sessionID = input.sessionID?.trim();
    if (!sessionID)
      throw new Error("sessionID is required.");
    await this.store.reload();
    const state = this.store.state;
    if (!state || state.status === "done")
      return { ok: true };
    const member = this.store.memberBySession(state, sessionID);
    if (!member)
      return { ok: true };
    if (input.failed) {
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current)
          return;
        current.status = "failed";
        current.lastTurnAt ??= Date.now();
        current.updatedAt = Date.now();
        current.lastReport = text(input.summary ?? "", 2000) || "Turn failed";
        this.store.addPost(next, member.name, "error", `[error] @${member.name}: ${current.lastReport}`);
      });
      this.changed();
      return { ok: true };
    }
    await this.finishTurn(member.name, sessionID, false, input.summary);
    return { ok: true };
  }
  async report(input, sessionID) {
    const taskID = normalizeTaskID(input.taskID);
    if (!taskID)
      throw new Error("taskId is required.");
    const report = normalizeReport(input);
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    const state = this.store.state;
    const member = this.store.memberBySession(state, sessionID);
    const task = state.tasks.find((item) => item.id === taskID);
    if (!task)
      throw new Error(`not_found: ${taskID} is not in this colony.`);
    if (!member || task.owner !== member.name) {
      throw new Error(`unauthorized: ${taskID} is assigned to @${task.owner ?? "nobody"}.`);
    }
    if (report.outcome === "completed" && member.worktree) {
      const dirty = await uncommittedFiles(member.worktree);
      if (dirty.length > 0) {
        const names = dirty.slice(0, 8).join(", ");
        const more = dirty.length > 8 ? ` and ${dirty.length - 8} more` : "";
        throw new Error(`uncommitted: ${dirty.length} file(s) changed in your worktree and not committed (${names}${more}). ` + 'Commit them, then call colony_report again with outcome "completed". ' + "A completed report is a claim about the repository, and an uncommitted change is not in it.");
      }
    }
    const updated = await this.store.mutate((next) => {
      const current = next.tasks.find((item) => item.id === taskID);
      if (!current)
        throw new Error(`not_found: ${taskID}.`);
      const nextTask = applyReport(current, report);
      next.tasks = next.tasks.map((item) => item.id === taskID ? nextTask : item);
      const owner = next.members[nextTask.owner ?? ""];
      if (owner) {
        owner.lastReport = report.summary;
        owner.lastReportAt = Date.now();
        owner.updatedAt = Date.now();
      }
      const hasShots = parseShots(report.summary).length > 0;
      this.store.addPost(next, member.name, report.outcome === "blocked" ? "error" : "report", hasShots ? `${taskID} [${report.outcome}]
${report.summary}` : `${taskID} [${report.outcome}] ${report.summary}`);
      return nextTask;
    });
    this.changed();
    const blocked = updated.report?.outcome === "blocked";
    const followUp = updated.status === "done";
    await this.notifyQueen(blocked ? `${updated.id} is blocked: ${clip(updated.report?.summary ?? "", 600)}
Ask the user in this session — you are the only one who can. Do not leave it on the board.` : followUp ? `${updated.id} was already accepted; its report was updated with new evidence. Read colony_tasks if it changes your decision.` : `${updated.id} ${updated.report?.outcome ?? "completed"}. Review with colony_review or read with colony_tasks.`, blocked ? `Colony ${updated.id} blocked` : `Colony ${updated.id}`, `task-review:${updated.id}:${updated.reportedAt ?? updated.updatedAt}`);
    return updated;
  }
  async adviseFromTool(input) {
    const taskID = normalizeTaskID(input.taskID);
    if (!taskID)
      throw new Error("taskID is required.");
    await this.store.reload();
    const state = this.store.state;
    if (!state)
      throw new Error("No active colony.");
    const task = state.tasks.find((item) => item.id === taskID);
    if (!task)
      throw new Error(`Unknown task: ${taskID}`);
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
      tests: (report?.tests ?? []).map((test) => `${test.name ?? ""}:${test.result ?? ""}`)
    });
    if ("error" in scored) {
      return { content: JSON.stringify({ ok: false, code: "FAILED", advice: scored.error }) };
    }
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
        note: "Advisory only. You decide."
      })
    };
  }
  async review(input, sessionID) {
    const taskID = normalizeTaskID(input.taskID);
    if (!taskID)
      throw new Error("taskId is required.");
    const decision = input.decision === "rework" ? "rework" : "accept";
    const note = text(input.note, 1000) || undefined;
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    if (this.store.roleOf(this.store.state, sessionID) !== "queen") {
      throw new Error("unauthorized: only the queen reviews tasks.");
    }
    const updated = await this.store.mutate((next) => {
      const current = next.tasks.find((item) => item.id === taskID);
      if (!current)
        throw new Error(`not_found: ${taskID}.`);
      const nextTask = applyReview(current, decision, note);
      next.tasks = next.tasks.map((item) => item.id === taskID ? nextTask : item);
      const owner = nextTask.owner ? next.members[nextTask.owner] : undefined;
      if (decision === "rework" && owner)
        owner.lastTurnAt = undefined;
      this.store.addPost(next, "queen", "system", `[review] ${taskID} ${decision === "accept" ? "accepted" : "sent back"}${note ? `: ${note}` : ""}`);
      return nextTask;
    });
    this.changed();
    if (decision === "rework" && updated.owner) {
      const member = this.store.state?.members[updated.owner];
      if (member && member.status !== "retired") {
        await this.prompt(member.sessionID, [
          `Task ${updated.id} was sent back for rework.`,
          note ? `Review note: ${note}` : "Review the last report and fix what is missing.",
          `Call colony_report with taskId "${updated.id}" when it is ready again.`
        ].join(`
`), this.messageID("rework", updated.id, updated.updatedAt));
      }
    }
    return updated;
  }
  async tasks(args = {}) {
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    const status = text(args.status, 20);
    const owner = text(args.owner, 32).replace(/^@/, "").toLowerCase();
    return this.store.state.tasks.filter((task) => {
      if (status && task.status !== status)
        return false;
      if (owner && task.owner !== owner)
        return false;
      return true;
    });
  }
  async setModel(args) {
    const name = args.member?.replace(/^@/, "").toLowerCase();
    if (!name)
      throw new Error("member is required.");
    const model = parseModel(args.model);
    if (!model)
      throw new Error("model must be provider/model (optionally #variant).");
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
    return (await this.store.state).members[name];
  }
  async switchModel(sessionID, model) {
    try {
      await this.ctx.session.switchModel({
        sessionID,
        model: {
          providerID: model.providerID,
          id: model.modelID,
          ...model.variant ? { variant: model.variant } : {}
        }
      });
    } catch {
      await this.ctx.session.switchModel({
        sessionID,
        providerID: model.providerID,
        modelID: model.modelID
      });
    }
  }
  async stopTurn(sessionID) {
    try {
      await this.ctx.session.interrupt({ sessionID });
    } catch {}
  }
  async retire(args) {
    const name = args.member?.replace(/^@/, "").toLowerCase();
    if (!name)
      throw new Error("member is required.");
    const member = await this.requireMember(name);
    const dirty = member.worktree ? await uncommittedFiles(member.worktree) : [];
    await this.stopTurn(member.sessionID);
    try {
      await this.ctx.session.update({ sessionID: member.sessionID, archived: true });
    } catch {}
    await this.store.mutate((state) => {
      const current = state.members[name];
      if (!current)
        return;
      const at = Date.now();
      const task = current.taskID ? state.tasks.find((item) => item.id === current.taskID) : undefined;
      current.beforeRetire = {
        status: current.status,
        ...task ? { taskStatus: task.status, taskNote: task.reviewNote } : {},
        at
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
      if (dirty.length > 0) {
        const names = dirty.slice(0, 8).join(", ");
        const more = dirty.length > 8 ? ` and ${dirty.length - 8} more` : "";
        this.store.addPost(state, "system", "system", `[retire] @${name} left ${dirty.length} uncommitted file(s) in ${current.worktree ?? "its worktree"} (${names}${more}). They are not in any commit.`);
      }
    });
    if (args.removeWorktree && member.worktree) {
      if (dirty.length > 0) {
        const names = dirty.slice(0, 8).join(", ");
        const more = dirty.length > 8 ? ` and ${dirty.length - 8} more` : "";
        await this.store.mutate((state) => {
          this.store.addPost(state, "system", "system", `[retire] @${name} keeps its worktree: ${dirty.length} uncommitted file(s) (${names}${more}). Commit or discard them, then remove it.`);
        });
      } else {
        try {
          await this.ctx.worktree.remove({ projectID: this.store.projectID, directory: member.worktree, force: true });
        } catch {}
      }
    }
    this.cancelPendingWakes();
    this.changed();
    const retired = (await this.store.state).members[name];
    if (dirty.length > 0) {
      const names = dirty.slice(0, 8).join(", ");
      const more = dirty.length > 8 ? ` and ${dirty.length - 8} more` : "";
      return {
        ...retired,
        uncommittedWarning: `@${name} still has ${dirty.length} uncommitted file(s) in its worktree (${names}${more}). ` + "The worktree was kept. Commit or discard them, or the work is not in any branch."
      };
    }
    return retired;
  }
  async unretire(args) {
    const name = args.member?.replace(/^@/, "").toLowerCase();
    if (!name)
      throw new Error("member is required.");
    const member = await this.requireMember(name);
    if (member.status !== "retired")
      throw new Error(`@${name} is not retired.`);
    const before = member.beforeRetire;
    if (!before) {
      throw new Error(`@${name} was retired before this version, so its previous state was not kept.`);
    }
    const restored = [];
    const lost = [];
    try {
      await this.ctx.session.update({ sessionID: member.sessionID, archived: false });
      const after = await this.ctx.session.get({ sessionID: member.sessionID });
      if (after.time?.archived)
        lost.push("session");
      else
        restored.push("session");
    } catch {
      lost.push("session");
    }
    await this.store.mutate((state) => {
      const current = state.members[name];
      if (!current)
        return;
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
    if (before.taskStatus)
      restored.push("task");
    if (member.worktree) {
      try {
        const { stat } = await import("node:fs/promises");
        await stat(member.worktree);
      } catch {
        lost.push("worktree");
      }
    }
    lost.push("turn");
    this.changed();
    return { member: (await this.store.state).members[name], restored, lost };
  }
  async setPlan(args) {
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    const threads = Array.isArray(args.threads) ? args.threads.map((thread, index) => {
      const item = thread;
      const title = text(item.title, 120);
      if (!title)
        return null;
      const tasks = Array.isArray(item.tasks) ? item.tasks.map((name) => text(name, 32).replace(/^@/, "").toLowerCase()).filter(Boolean).slice(0, 12) : [];
      return {
        id: text(item.id, 40) || `t-${index + 1}`,
        title,
        goal: text(item.goal, 400) || undefined,
        tasks
      };
    }).filter((thread) => Boolean(thread)).slice(0, 6) : undefined;
    const steps = Array.isArray(args.steps) ? args.steps.map((step, index) => {
      const item = step;
      const title = text(item.title, 200);
      if (!title)
        return null;
      return {
        id: text(item.id, 40) || `step-${index + 1}`,
        title,
        status: ["todo", "doing", "done", "blocked"].includes(String(item.status)) ? String(item.status) : "todo",
        owner: text(item.owner, 40) || undefined
      };
    }).filter((step) => Boolean(step)) : undefined;
    await this.store.mutate((state) => {
      if (args.goal !== undefined)
        state.plan.goal = text(args.goal, 2000);
      if (args.title !== undefined)
        state.plan.title = text(args.title, 120);
      if (args.line !== undefined)
        state.plan.line = text(args.line, 200);
      if (threads)
        state.plan.threads = threads;
      if (steps)
        state.plan.steps = steps;
      state.plan.updatedAt = Date.now();
      const summary = state.plan.steps.map((step) => `${step.status === "done" ? "x" : " "} ${step.title}`).join(" | ");
      this.store.addPost(state, "system", "system", `[plan] ${summary || state.plan.goal || "updated"}`);
    });
    this.changed();
    return (await this.store.state).plan;
  }
  async reset(input = {}) {
    await this.store.reload();
    const state = this.store.state;
    if (state) {
      if (!input.userInitiated) {
        await authorize(this.ctx, {
          sessionID: input.sessionID || state.queen?.sessionID || "",
          action: "colony.reset",
          resources: [`colony ${state.id}`, state.plan.goal ?? "no goal"],
          metadata: { colony: state.id, members: Object.keys(state.members).length }
        });
      }
      for (const member of Object.values(state.members)) {
        if (member.status === "retired" || member.status === "stopped")
          continue;
        try {
          await this.ctx.session.update({ sessionID: member.sessionID, archived: true });
        } catch {}
      }
      for (const member of Object.values(state.members)) {
        const directory = member.worktree;
        if (!directory || directory === state.projectDir)
          continue;
        try {
          const dirty = await uncommittedFiles(directory);
          if (dirty.length > 0) {
            await this.store.mutate((next) => {
              this.store.addPost(next, "system", "system", `[reset] @${member.name} keeps ${directory}: ${dirty.length} uncommitted file(s). Commit or discard them.`);
            });
            continue;
          }
          await this.ctx.worktree.remove({ projectID: this.store.projectID, directory, force: true });
        } catch {}
      }
    }
    await this.restoreQueenAgent();
    await this.store.clear();
    this.changed();
    return { reset: true };
  }
  async finish(args = {}) {
    const summary = text(args.summary, 2000) || "Colony finished.";
    let retired = 0;
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    const pending = openTasks(this.store.state.tasks);
    if (pending.length > 0 && !args.force) {
      throw new Error(`cap_reached: ${pending.length} task(s) still open (${pending.slice(0, 5).map((task) => task.id).join(", ")}). Report, review or cancel them first.`);
    }
    if (!args.userInitiated) {
      await authorize(this.ctx, {
        sessionID: args.sessionID || this.store.state.queen?.sessionID || "",
        action: "colony.finish",
        resources: [`colony ${this.store.state.id}`, summary],
        metadata: { colony: this.store.state.id, summary }
      });
    }
    this.cancelPendingWakes();
    await this.store.mutate((state) => {
      state.status = "done";
    });
    const members = Object.values(this.store.state.members);
    for (const member of members) {
      if (member.status === "retired" || member.status === "stopped")
        continue;
      await this.stopTurn(member.sessionID);
      try {
        await this.ctx.session.update({ sessionID: member.sessionID, archived: true });
      } catch {}
      retired += 1;
    }
    const caller = args.sessionID?.trim() || "";
    const queenSession = this.store.state.queen?.sessionID;
    if (queenSession && queenSession !== caller) {
      await this.stopTurn(queenSession);
    }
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
  async message(args) {
    const body = text(args.text, 8000);
    if (!body)
      throw new Error("text is required.");
    const to = (args.to ?? "queen").replace(/^@/, "").toLowerCase();
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    if (this.store.state.status === "done")
      throw new Error("The colony is closed.");
    if (to === "queen") {
      if (!this.store.state.queen)
        throw new Error("No queen.");
      await this.promptQueen(body);
      return { to, sessionID: this.store.state.queen.sessionID };
    }
    const member = this.store.state.members[to];
    if (!member)
      throw new Error(`Unknown member @${to}.`);
    await this.prompt(member.sessionID, body);
    return { to, sessionID: member.sessionID };
  }
  async handleEvent(event) {
    if (ColonyRuntime.isListEvent(event)) {
      this.toolWatchdog?.();
      return;
    }
    const sessionID = eventSessionID(event);
    if (!sessionID)
      return;
    await this.store.reload();
    const state = this.store.state;
    if (!state)
      return;
    if (!isLiveColony(state))
      return;
    const member = this.store.memberBySession(state, sessionID);
    if (!member)
      return;
    if (event.type === "session.execution.started") {
      if (member.status === "retired")
        return;
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current)
          return;
        current.status = "working";
        current.lastTurnAt = Date.now();
        current.updatedAt = Date.now();
      });
      this.changed();
      return;
    }
    if (event.type === "session.execution.succeeded" || event.type === "session.idle" || event.type === "session.execution.interrupted") {
      if (member.status === "retired" || member.status === "failed")
        return;
      await this.finishTurn(member.name, sessionID, event.type === "session.execution.interrupted");
      return;
    }
    if (event.type === "session.execution.failed") {
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current)
          return;
        current.status = "failed";
        current.lastTurnAt ??= Date.now();
        current.updatedAt = Date.now();
        const detail = text(event.properties?.error?.message ?? event.data?.error, 1000);
        current.lastReport = detail || "Turn failed";
        this.store.addPost(next, member.name, "error", `[error] @${member.name}: ${detail || "turn failed"}`);
      });
      this.changed();
      return;
    }
    if (event.type === "permission.asked") {
      const requestID = text(event.properties?.requestID ?? event.data?.requestID ?? event.properties?.id, 120);
      if (requestID && this.permissionSeen.has(requestID))
        return;
      if (requestID) {
        if (this.permissionSeen.size > 200)
          this.permissionSeen.clear();
        this.permissionSeen.add(requestID);
      }
      const detail = text(event.properties?.permission ?? event.data?.permission, 500);
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (current)
          current.status = "waiting";
        this.store.addPost(next, member.name, "permission", `[needs permission] @${member.name}${detail ? `: ${detail}` : ""}`);
      });
      this.changed();
      return;
    }
    if (event.type === "session.archived" || event.type === "session.unarchived") {
      const archived = event.type === "session.archived";
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current)
          return;
        current.status = archived ? "retired" : "waiting";
        current.updatedAt = Date.now();
        if (archived)
          current.retiredAt = Date.now();
      });
      this.changed();
      return;
    }
    if (event.type === "session.deleted") {
      const info = eventSessionInfo(event);
      if (!info)
        return;
      await this.store.mutate((next) => {
        const current = next.members[member.name];
        if (!current)
          return;
        current.status = "stopped";
        current.worktree = info.location?.directory ?? current.worktree;
        current.updatedAt = Date.now();
      });
      this.changed();
    }
  }
  async dispatch(op, args = {}) {
    switch (op) {
      case "state":
        return this.state();
      case "createQueen":
        return this.createQueen({ title: text(args.title, 80), goal: text(args.goal, 2000) });
      case "addWorker":
        return this.addWorker({ ...args, fromPanel: true });
      case "post":
        return this.post({ text: text(args.text, 4000), to: text(args.to, 200), wake: args.wake !== false }, undefined, text(args.from, 32) || "panel");
      case "read":
        return this.read({ since: number(args.since, 0), limit: number(args.limit, 50) });
      case "status":
        return this.status();
      case "wait":
        return this.wait({ member: text(args.member, 32), timeoutMs: number(args.timeoutMs, 60000), since: number(args.since, 0) });
      case "model":
        return this.setModel({ member: text(args.member, 32), model: text(args.model, 200) });
      case "retire":
        return this.retire({ member: text(args.member, 32), removeWorktree: args.removeWorktree === true });
      case "unretire":
        return this.unretire({ member: text(args.member, 32) });
      case "plan":
        return this.setPlan({
          goal: args.goal === undefined ? undefined : text(args.goal, 2000),
          title: args.title === undefined ? undefined : text(args.title, 120),
          line: args.line === undefined ? undefined : text(args.line, 200),
          steps: args.steps,
          threads: args.threads
        });
      case "finish":
        return this.finish({
          summary: text(args.summary, 2000),
          sessionID: text(args.sessionID, 120),
          force: args.force === true,
          userInitiated: args.userInitiated === true
        });
      case "reset":
        return this.reset({ sessionID: text(args.sessionID, 120), userInitiated: args.userInitiated === true });
      case "message":
        return this.message({ to: text(args.to, 32), text: text(args.text, 8000) });
      case "turnEnd":
        return this.turnEnd({
          sessionID: text(args.sessionID, 120),
          summary: text(args.summary, 12000),
          failed: args.failed === true
        });
      case "report":
        return this.report({ taskID: text(args.taskID, 40), outcome: args.outcome, summary: args.summary, files: args.files, tests: args.tests }, text(args.sessionID, 120));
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
  async tool(name, input, context) {
    await this.store.reload();
    if (!this.store.state) {
      if (name !== "colony_start")
        throw new Error("No active colony. The queen must call colony_start first.");
    }
    const state = this.store.state;
    const role = state ? this.store.roleOf(state, context.sessionID) : null;
    const isQueen = role === "queen";
    if (name === "colony_start") {
      return this.startFromTool(context.sessionID, { title: text(input.title, 80), goal: text(input.goal, 2000) });
    }
    if (name === "colony_add" || name === "colony_spawn") {
      if (!isQueen)
        throw new Error("Only the colony queen can create workers.");
      const member = await this.addWorker(input);
      return { content: JSON.stringify({ ok: true, member }) };
    }
    if (name === "colony_post") {
      const post = await this.post({ text: text(input.text, 4000), to: text(input.to, 200), wake: input.wake !== false }, context.sessionID);
      return { content: JSON.stringify({ ok: true, post }) };
    }
    if (name === "colony_read") {
      return { content: JSON.stringify(await this.read({ since: number(input.since, 0), limit: number(input.limit, 50) })) };
    }
    if (name === "colony_status") {
      return { content: JSON.stringify(await this.status()) };
    }
    if (name === "colony_wait") {
      if (!isQueen)
        throw new Error("Only the colony queen can wait on workers.");
      return { content: JSON.stringify(await this.wait({ member: text(input.member, 32), timeoutMs: number(input.timeoutMs, 60000), since: number(input.since, 0) })) };
    }
    if (name === "colony_model") {
      if (!isQueen)
        throw new Error("Only the colony queen can change models.");
      const member = await this.setModel({ member: text(input.member, 32), model: text(input.model, 200) });
      return { content: JSON.stringify({ ok: true, member }) };
    }
    if (name === "colony_retire") {
      if (!isQueen)
        throw new Error("Only the colony queen can retire workers.");
      const member = await this.retire({ member: text(input.member, 32), removeWorktree: input.removeWorktree === true });
      return { content: JSON.stringify({ ok: true, member }) };
    }
    if (name === "colony_plan") {
      if (!isQueen)
        throw new Error("Only the colony queen can change the plan.");
      const plan = await this.setPlan({
        goal: input.goal === undefined ? undefined : text(input.goal, 2000),
        title: input.title === undefined ? undefined : text(input.title, 120),
        line: input.line === undefined ? undefined : text(input.line, 200),
        steps: input.steps,
        threads: input.threads
      });
      return { content: JSON.stringify({ ok: true, plan }) };
    }
    if (name === "colony_advise") {
      if (!isQueen)
        throw new Error("Only the colony queen can consult the decision model.");
      return this.adviseFromTool({ taskID: text(input.taskID, 40), summary: text(input.summary, 2000) });
    }
    if (name === "colony_report") {
      const task = await this.report({ taskID: text(input.taskID, 40), outcome: input.outcome, summary: input.summary, files: input.files, tests: input.tests }, context.sessionID);
      return { content: JSON.stringify({ ok: true, task }) };
    }
    if (name === "colony_review") {
      if (!isQueen)
        throw new Error("Only the colony queen can review tasks.");
      const task = await this.review({ taskID: text(input.taskID, 40), decision: input.decision, note: input.note }, context.sessionID);
      return { content: JSON.stringify({ ok: true, task }) };
    }
    if (name === "colony_models") {
      const hasChange = input.queen !== undefined || input.worker !== undefined || input.rotation !== undefined;
      if (!hasChange) {
        return { content: JSON.stringify({ ok: true, models: await this.store.models() }) };
      }
      if (!isQueen)
        throw new Error("Only the colony queen can change model defaults. The user can change them in the panel.");
      const saved = await this.setModels({ queen: input.queen, worker: input.worker, rotation: input.rotation });
      return { content: JSON.stringify({ ok: true, models: saved }) };
    }
    if (name === "colony_tasks") {
      return { content: JSON.stringify({ tasks: await this.tasks({ status: text(input.status, 20), owner: text(input.owner, 32) }) }) };
    }
    if (name === "colony_finish") {
      if (!isQueen)
        throw new Error("Only the colony queen can finish the colony.");
      return {
        content: JSON.stringify({
          ok: true,
          ...await this.finish({
            summary: text(input.summary, 2000),
            sessionID: context.sessionID,
            force: input.force === true
          })
        })
      };
    }
    if (name === "colony_reset") {
      if (!isQueen)
        throw new Error("Only the colony queen can reset the colony.");
      return { content: JSON.stringify({ ok: true, ...await this.reset({ sessionID: context.sessionID, userInitiated: true }) }) };
    }
    if (name === "colony_message") {
      if (!isQueen)
        throw new Error("Only the colony queen can send direct messages.");
      return { content: JSON.stringify({ ok: true, ...await this.message({ to: text(input.to, 32), text: text(input.text, 8000) }) }) };
    }
    throw new Error(`Unknown colony tool: ${name}`);
  }
  async stop() {
    this.stopped = true;
  }
  get isStopped() {
    return this.stopped;
  }
  messageID(kind, ...parts) {
    const digest = createHash("sha256").update([this.store.state?.id ?? "colony", kind, ...parts.map(String)].join("\x00")).digest("hex").slice(0, 32);
    return `msg_${digest}`;
  }
  async prompt(sessionID, body, id) {
    if (this.isStopped)
      return;
    try {
      await this.ctx.session.prompt({ sessionID, text: body, delivery: "queue", ...id ? { id } : {} });
    } catch (error) {
      if (id) {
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
  async promptQueen(body, id) {
    const state = this.store.state;
    if (!state?.queen)
      return;
    if (!isLiveColony(state))
      return;
    await this.prompt(state.queen.sessionID, body, id);
  }
  async notify(sessionID, text, description, key) {
    if (this.isStopped)
      return;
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
  async notifyQueen(text, description, key, options = {}) {
    const state = this.store.state;
    const queen = state?.queen;
    if (!queen)
      return;
    const closed = state.status === "done";
    if (closed && !options.evenIfClosed)
      return;
    const taskId = /^(TASK-[0-9a-f]{6})\b/.exec(text)?.[1];
    if (!options.evenIfClosed && taskId) {
      const task = state.tasks.find((item) => item.id === taskId);
      if (task && task.status !== "review")
        return;
    }
    await this.notify(queen.sessionID, text, description, `queen:${key}`);
  }
  cancelPendingWakes() {
    this.pendingWakes.splice(0);
    if (this.wakeTimer) {
      clearTimeout(this.wakeTimer);
      this.wakeTimer = null;
    }
  }
  async queueWake(line) {
    this.pendingWakes.push(line);
    if (this.pendingWakes.length > 12)
      this.pendingWakes.shift();
    if (this.wakeTimer)
      return;
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      const lines = this.pendingWakes.splice(0);
      if (lines.length === 0)
        return;
      const now = Date.now();
      if (now - this.wakeWindowStart > 60000) {
        this.wakeWindowStart = now;
        this.wakeCount = 0;
      }
      if (this.wakeCount >= 10)
        return;
      this.wakeCount += 1;
      const summary = lines.length === 1 ? lines[0] : `${lines.length} board posts need you:
${lines.join(`
`)}`;
      this.notifyQueen(summary, "Colony board", `wake:${lines.join("|")}`).catch((error) => {
        console.error("[colony] queen wake failed", error);
      });
    }, 1500);
  }
  async requireMember(name) {
    await this.store.reload();
    if (!this.store.state)
      throw new Error("No active colony.");
    const member = this.store.state.members[name];
    if (!member)
      throw new Error(`Unknown worker @${name}.`);
    return member;
  }
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function isGitWorktreeError(error) {
  const record = error ?? {};
  const text = [
    record.message,
    record._tag,
    record.name,
    record.cause,
    record.error,
    String(error)
  ].map((value) => {
    if (typeof value === "string")
      return value;
    if (value && typeof value === "object") {
      try {
        return JSON.stringify(value);
      } catch {
        return "";
      }
    }
    return "";
  }).join(" ").toLowerCase();
  return text.includes("not a git repository") || text.includes("no es un repositorio git") || text.includes("no es un repositorio") || text.includes("not inside a git repository") || text.includes("repository does not exist") || text.includes("is not a git command") || text.includes("worktree");
}
async function worktreeRefusalReason(directory) {
  try {
    const { stdout } = await promisify(execFile)("git", ["-C", directory, "rev-parse", "--is-inside-work-tree"], { timeout: 5000 });
    return stdout.trim() === "true" ? null : `${directory} is not inside a git working tree`;
  } catch {
    return `${directory} is not a git repository`;
  }
}
async function pathsOutsideProject(brief, projectDir) {
  const root = projectDir.replace(/\/+$/, "");
  const found = new Set;
  for (const match of brief.matchAll(/(?:^|[\s(\[`'"])(\/[^\s)\]`'",;:]+)/g)) {
    const candidate = (match[1] ?? "").replace(/[.,;:]+$/, "");
    if (!candidate || candidate === root || candidate.startsWith(`${root}/`))
      continue;
    try {
      await fs5.stat(candidate);
    } catch {
      continue;
    }
    found.add(candidate);
  }
  return [...found];
}
async function startWorkerBranch(directory, name) {
  const git = async (...args) => {
    const { stdout } = await promisify(execFile)("git", ["-C", directory, ...args], { timeout: 1e4 });
    return stdout.trim();
  };
  try {
    const current = await git("symbolic-ref", "--quiet", "--short", "HEAD");
    if (current)
      return current;
  } catch {}
  const wanted = `colony/${name}`;
  const inUse = async (branch) => {
    try {
      const worktrees = await git("worktree", "list", "--porcelain");
      return worktrees.split(`
`).some((line) => line === `branch refs/heads/${branch}`);
    } catch {
      return false;
    }
  };
  let branch = wanted;
  for (let suffix = 2;suffix < 100 && await inUse(branch); suffix += 1) {
    branch = `${wanted}-${suffix}`;
  }
  await git("checkout", "-B", branch);
  const after = await git("symbolic-ref", "--quiet", "--short", "HEAD").catch(() => "");
  if (after !== branch) {
    throw new Error(`branch_not_applied: ${directory} is still detached after checkout -B ${branch}`);
  }
  return branch;
}
async function uncommittedFiles(directory) {
  try {
    const { stdout } = await promisify(execFile)("git", ["-C", directory, "status", "--porcelain", "--untracked-files=all"], { timeout: 8000, maxBuffer: 1e6 });
    return stdout.split(`
`).map((line) => line.slice(3).trim()).filter(Boolean);
  } catch {
    return [];
  }
}
function eventSessionID(event) {
  const properties = event.properties ?? {};
  const data = event.data ?? {};
  const info = properties.info ?? data.info;
  return typeof properties.sessionID === "string" && properties.sessionID || typeof data.sessionID === "string" && data.sessionID || info && typeof info.id === "string" && info.id || typeof properties.id === "string" && properties.id.startsWith("ses") && properties.id || null;
}
function eventSessionInfo(event) {
  const properties = event.properties ?? {};
  const data = event.data ?? {};
  const info = properties.info ?? data.info ?? data;
  if (!info || typeof info !== "object")
    return null;
  if (typeof info.id !== "string" && typeof info.sessionID !== "string")
    return null;
  return info;
}

// plugin/src/queen-shell.ts
function shellCommand(event) {
  if (!event)
    return null;
  const name = typeof event.tool === "string" ? event.tool : typeof event.name === "string" ? event.name : "";
  if (name !== "shell" && name !== "bash")
    return null;
  const input = event.input ?? event.args ?? undefined;
  if (!input || typeof input !== "object")
    return null;
  const record = input;
  for (const field of ["command", "cmd", "script"]) {
    const value = record[field];
    if (typeof value === "string" && value.trim())
      return value;
  }
  return null;
}
var WRITE_COMMANDS = [
  /\bsed\s+[^|;&]*?\s-i/,
  /\bsed\s+-i/,
  /\bperl\s+[^|;&]*?\s-[a-z]*i/,
  /\bperl\s+-[a-z]*i/,
  /\btee\b/,
  /\btruncate\b/,
  /\bdd\b[^|;&]*\bof=/,
  /\bpatch\b/,
  /\bcp\b/,
  /\bmv\b/,
  /\brm\b/,
  /\bmkdir\b/,
  /\btouch\b/,
  /\bgit\s+(add|commit|merge|rebase|cherry-pick|revert|reset|checkout|switch|restore|apply|am|stash|pull|clean|rm|mv)\b/,
  /\b(npm|pnpm|yarn|bun)\s+(install|add|remove|update|upgrade)\b/,
  /(^|[^0-9&])>>?\s*[^\s|&]+/
];
function writesFiles(command) {
  const text = command.trim();
  if (!text)
    return false;
  return WRITE_COMMANDS.some((pattern) => pattern.test(text));
}

// plugin/src/tools.ts
var object = (properties, required = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false
});
var string = (description, maxLength = 8000) => ({
  type: "string",
  description,
  maxLength
});
var unbound = (name) => async () => {
  throw new Error(`${name} is not bound to a colony runtime.`);
};
var tools = [
  {
    name: "colony_start",
    description: "Start (or bind) the colony in this project. Call once as the queen before spawning workers. Optionally set the goal.",
    input: object({ title: string("Short colony title", 80), goal: string("What the colony must achieve", 2000) }),
    execute: unbound("colony_start")
  },
  {
    name: "colony_add",
    description: "Create a worker session in its own git worktree (or the shared checkout) and give it a task. Queen only.",
    input: object({
      name: string("Kebab-case worker name, e.g. parser", 24),
      task: string("The worker's task and acceptance criteria", 8000),
      role: { type: "string", enum: ["worker", "verifier", "monitor"], description: "Defaults to worker" },
      model: string("Optional provider/model, optionally #variant", 200),
      workspace: { type: "string", enum: ["branch", "share", "inherit"], description: "branch (default) creates a worktree; share/inherit use the queen's checkout" }
    }, ["name", "task"]),
    execute: unbound("colony_add")
  },
  {
    name: "colony_spawn",
    description: "Alias for colony_add. Queen only.",
    input: object({
      name: string("Kebab-case worker name", 24),
      task: string("The worker's task", 8000),
      role: { type: "string", enum: ["worker", "verifier", "monitor"] },
      model: string("Optional provider/model", 200),
      workspace: { type: "string", enum: ["branch", "share", "inherit"] }
    }, ["name", "task"]),
    execute: unbound("colony_spawn")
  },
  {
    name: "colony_post",
    description: "Post to the shared colony board. @name mentions wake that worker; @all wakes every active worker. Workers report here.",
    input: object({
      text: string("The post; keep it short and specific", 4000),
      to: string("Optional comma/space separated @names", 200),
      wake: { type: "boolean", description: "Wake mentioned workers (default true)" }
    }, ["text"]),
    execute: unbound("colony_post")
  },
  {
    name: "colony_read",
    description: "Read the board, roster and plan. Use since to fetch only newer posts.",
    input: object({
      since: { type: "number", description: "Only posts with seq greater than this" },
      limit: { type: "number", description: "Max posts (1-200, default 50)" }
    }),
    execute: unbound("colony_read")
  },
  {
    name: "colony_wait",
    description: "Wait for a worker to become idle/failed/retired, or for a new board post. Queen only. Blocks up to 120s.",
    input: object({
      member: string("Worker name; omit to wait for any new post", 32),
      timeoutMs: { type: "number", description: "Timeout 1000-120000 ms (default 60000)" },
      since: { type: "number", description: "Board seq baseline" }
    }),
    execute: unbound("colony_wait")
  },
  {
    name: "colony_status",
    description: "Return the colony status: queen, counts, roster and the last posts.",
    input: object({}),
    execute: unbound("colony_status")
  },
  {
    name: "colony_model",
    description: "Switch a worker's model without losing its context. Queen only.",
    input: object({
      member: string("Worker name", 32),
      model: string("provider/model, optionally #variant", 200)
    }, ["member", "model"]),
    execute: unbound("colony_model")
  },
  {
    name: "colony_retire",
    description: "Archive a worker and mark it retired. Queen only.",
    input: object({
      member: string("Worker name", 32),
      removeWorktree: { type: "boolean", description: "Also remove the registered worktree (default false)" }
    }, ["member"]),
    execute: unbound("colony_retire")
  },
  {
    name: "colony_report",
    description: "Report the result of your assigned task. Moves it to review with a structured outcome, summary, changed files and tests. Workers call it; the queen can report on its own task.",
    input: object({
      taskID: string("Task id, e.g. TASK-1a2b3c", 40),
      outcome: { type: "string", enum: ["completed", "partial", "blocked"], description: "Result of this attempt" },
      summary: string("What changed and how to verify it", 4000),
      files: { type: "array", description: "Modified files", items: { type: "string", maxLength: 500 } },
      tests: {
        type: "array",
        description: "Checks run",
        items: object({
          name: string("Check name", 200),
          result: { type: "string", enum: ["passed", "failed", "not_run"] }
        }, ["name"])
      }
    }, ["taskID", "outcome", "summary"]),
    execute: unbound("colony_report")
  },
  {
    name: "colony_review",
    description: "Accept a task in review or send it back for rework. Queen only.",
    input: object({
      taskID: string("Task id", 40),
      decision: { type: "string", enum: ["accept", "rework"] },
      note: string("Why, and what to change on rework", 1000)
    }, ["taskID", "decision"]),
    execute: unbound("colony_review")
  },
  {
    name: "colony_advise",
    description: "Ask the configured decision model whether a worker's report satisfies its task. Advisory only: it returns a score, a verdict and a reason, and you decide. Queen only. Reads the report from the task ledger unless you pass one.",
    input: object({
      taskID: string("Task id, e.g. TASK-1a2b3c", 40),
      summary: string("The report to judge; defaults to the one on the task", 2000)
    }, ["taskID"]),
    execute: unbound("colony_advise")
  },
  {
    name: "colony_models",
    description: "Read or set the colony's model defaults. Without arguments it returns the saved queen/worker models. Queen only when setting; anyone can read.",
    input: object({
      queen: string("Queen model ref: provider/model, optionally #low|#medium|#high", 200),
      worker: string("Worker model ref: provider/model, optionally #effort", 200),
      rotation: { type: "array", description: "Worker models in rotation order", items: { type: "string", maxLength: 200 } }
    }),
    execute: unbound("colony_models")
  },
  {
    name: "colony_tasks",
    description: "List the colony tasks, optionally filtered by status or owner.",
    input: object({
      status: { type: "string", enum: ["todo", "doing", "review", "done", "cancelled"] },
      owner: string("Worker name", 32)
    }),
    execute: unbound("colony_tasks")
  },
  {
    name: "colony_plan",
    description: "Write or update the colony plan. Call it when workers are added, work moves, or the goal changes — never to report status: that comes from colony_tasks and the board. Queen only.",
    input: object({
      goal: string("Plan goal", 2000),
      title: string("Four to eight words for the Overview header", 120),
      line: string("At most twelve words under the title", 200),
      threads: {
        type: "array",
        description: "One to six groups by the outcome they deliver, never by agent",
        items: object({
          id: string("Thread id", 40),
          title: string("Short outcome, e.g. Split pane cards", 120),
          goal: string("What this group delivers", 400),
          tasks: { type: "array", description: "Worker names in this group", items: { type: "string", maxLength: 32 } }
        }, ["title"])
      },
      steps: {
        type: "array",
        description: "Plan steps",
        items: object({
          id: string("Step id", 40),
          title: string("Step title", 200),
          status: { type: "string", enum: ["todo", "doing", "done", "blocked"] },
          owner: string("Optional @name", 40)
        }, ["title"])
      }
    }),
    execute: unbound("colony_plan")
  },
  {
    name: "colony_finish",
    description: "Close the colony: archive active workers, mark it done and post the summary. Refuses while tasks are open unless force is true. Queen only.",
    input: object({
      summary: string("Final summary", 2000),
      force: { type: "boolean", description: "Close even if tasks are still open; they are cancelled" }
    }),
    execute: unbound("colony_finish")
  },
  {
    name: "colony_reset",
    description: "Start over in this project: archive the finished run so a new colony can begin. The old run stays on disk as history. Not needed before colony_start, which does this itself when the last colony is closed. Queen only.",
    input: object({}),
    execute: unbound("colony_reset")
  },
  {
    name: "colony_message",
    description: "Send a direct message to the queen or a worker. Queen only.",
    input: object({
      to: string("queen or worker name", 32),
      text: string("Message", 8000)
    }, ["to", "text"]),
    execute: unbound("colony_message")
  }
];
var TOOL_NAMES = tools.map((tool) => tool.name);
async function registerTools(ctx, runtime) {
  return await ctx.tool.transform((editor) => {
    for (const legacy of LEGACY_TOOLS) {
      try {
        editor.remove(legacy);
      } catch {}
    }
    const existing = new Set((editor.list?.() ?? []).map((tool) => tool.name));
    for (const spec of tools) {
      const bound = {
        ...spec,
        execute: (input, context) => runtime.tool(spec.name, input, context)
      };
      try {
        if (existing.has(spec.name)) {
          editor.update(spec.name, (tool) => {
            Object.assign(tool, bound);
          });
        } else {
          editor.add(bound);
        }
      } catch (error) {
        console.error(`[colony] could not register tool ${spec.name}`, error);
      }
    }
  });
}
var LEGACY_TOOLS = [
  "swarm_start",
  "swarm_add",
  "swarm_spawn",
  "swarm_post",
  "swarm_read",
  "swarm_wait",
  "swarm_status",
  "swarm_model",
  "swarm_retire",
  "swarm_plan",
  "swarm_finish",
  "swarm_message"
];
var QUEEN_ONLY = new Set([
  "colony_add",
  "colony_spawn",
  "colony_wait",
  "colony_model",
  "colony_retire",
  "colony_plan",
  "colony_finish",
  "colony_reset",
  "colony_review",
  "colony_message"
]);
var QUEEN_BLOCKED = new Set(["edit", "write", "patch", "multiedit"]);
var WORKER_BLOCKED = new Set(["question", "ask"]);
function registerGates(ctx, runtime) {
  ctx.tool.hook("execute.before", async (event) => {
    const tool = typeof event.tool === "string" ? event.tool : typeof event.name === "string" ? event.name : "";
    if (!tool)
      return;
    const sessionID = event.sessionID ?? event.info?.sessionID;
    if (!sessionID)
      return;
    const isColonyTool = tool.startsWith("colony_");
    const isEdit = QUEEN_BLOCKED.has(tool);
    const isQuestion = WORKER_BLOCKED.has(tool);
    const command = shellCommand(event);
    if (!isColonyTool && !isEdit && !isQuestion && !command)
      return;
    await runtime.store.reload();
    const state = runtime.store.state;
    if (!state) {
      if (isColonyTool && tool !== "colony_start") {
        throw new Error("No active colony. The queen must call colony_start first.");
      }
      return;
    }
    const role = runtime.store.roleOf(state, sessionID);
    if (!isLiveColony(state) && !isColonyTool)
      return;
    if (isQuestion && role !== "queen" && role !== null) {
      throw new Error('Workers cannot ask the user. Report outcome "blocked" with the question in the summary; the queen asks in the active session.');
    }
    if (tool === "colony_start" && role !== "queen" && role !== null) {
      throw new Error("Only the queen can start a colony.");
    }
    if (isEdit && role === "queen") {
      throw new Error("The queen coordinates; delegate edits to a worker.");
    }
    if (command && role === "queen" && writesFiles(command)) {
      throw new Error("That shell command writes files, and the queen does not author changes. Give the exact command to the worker that owns the task.");
    }
    if (QUEEN_ONLY.has(tool) && role !== "queen") {
      throw new Error(`${tool} is queen-only. Post to the board and let the queen decide.`);
    }
  }).catch((error) => {
    console.error("[colony] could not register the tool gates", error);
  });
}

// plugin/src/watchdog.ts
async function watchTools(ctx, names, install) {
  let stopped = false;
  let repairing = false;
  let reported = false;
  const missing = async () => {
    try {
      const list = await ctx.tool.list();
      const have = new Set((list ?? []).map((tool) => tool.name));
      return names.filter((name) => !have.has(name));
    } catch {
      return [];
    }
  };
  const check = async () => {
    if (stopped || repairing)
      return "ok";
    const gone = await missing();
    if (gone.length === 0)
      return "ok";
    repairing = true;
    try {
      try {
        await ctx.tool.reload?.();
      } catch {}
      if ((await missing()).length > 0)
        await install();
      const after = await missing();
      if (after.length === 0) {
        console.log(`[colony] re-registered ${gone.length} tool(s) after the host rebuilt its tool list`);
        reported = false;
        return "repaired";
      }
      if (!reported) {
        reported = true;
        console.error(`[colony] ${after.length} tool(s) could not be re-registered: ${after.join(", ")}`);
      }
      return "lost";
    } finally {
      repairing = false;
    }
  };
  return {
    check,
    stop: () => {
      stopped = true;
    }
  };
}

// plugin/src/index.ts
var src_default = {
  id: "openchamber-colony",
  async setup(ctx) {
    const canonical = path5.resolve(ctx.location.directory) === path5.resolve(ctx.location.project.canonical);
    await ensureAgents(ctx);
    await registerPermissionGate(ctx);
    const store = new ColonyStore(ctx, ctx.location.project.id, ctx.location.project.canonical);
    await store.init();
    const runtime = new ColonyRuntime(ctx, store, canonical);
    let tools = await registerTools(ctx, runtime);
    const watchdog = await watchTools(ctx, TOOL_NAMES, async () => {
      try {
        await Promise.resolve(tools?.dispose?.());
      } catch {}
      tools = await registerTools(ctx, runtime);
      return tools;
    });
    runtime.onToolListChanged(() => watchdog.check());
    const watchTimer = setInterval(() => void watchdog.check(), 60000);
    watchTimer.unref?.();
    await registerGates(ctx, runtime);
    registerPromptReminder(ctx, runtime);
    await registerIdleHook(ctx, runtime);
    runtime.refreshLanguage();
    if (canonical) {
      const bridge = await startBridge(ctx, runtime, store);
      console.log(`[colony] bridge ready on 127.0.0.1:${bridge.port} for ${ctx.location.project.id}`);
    } else {
      console.log(`[colony] worker location ready: ${ctx.location.directory}`);
    }
  }
};
export {
  src_default as default
};
