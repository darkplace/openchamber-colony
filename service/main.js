import { createRequire } from "node:module";
var __require = /* @__PURE__ */ createRequire(import.meta.url);
// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = new WeakMap;
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== undefined)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1000));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;
// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);
// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_WIRE_VERSION = 1;
var SESSION_EVENTS_IDLE_MS = 10 * 60000;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
var isGuestSessionEventType = (value) => EVENT_TYPES.has(value);
var readSessionEventRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, event, content } = wire;
  if (v !== SESSION_EVENTS_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (Object(event) !== event || event === undefined)
    return null;
  const { id, type, at, session, project, linked, permission, question } = event;
  if (String(id) !== id || id.length === 0)
    return null;
  if (String(type) !== type || !isGuestSessionEventType(type))
    return null;
  if (!Number.isFinite(at))
    return null;
  if (Object(session) !== session || session === undefined)
    return null;
  const sessionId = session.id;
  if (String(sessionId) !== sessionId || sessionId.length === 0)
    return null;
  const parentId = session.parentId;
  if (parentId !== null && (String(parentId) !== parentId || parentId.length === 0))
    return null;
  if (Object(project) !== project || project === undefined)
    return null;
  const directory = project.directory;
  if (directory !== null && (String(directory) !== directory || directory.length === 0))
    return null;
  if (!Array.isArray(linked))
    return null;
  const request = {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId,
    event: { id, type, at: Number(at), session: { id: sessionId, parentId }, project: { directory }, linked }
  };
  if (permission !== undefined) {
    if (Object(permission) !== permission)
      return null;
    const permissionRequestId = permission.requestId;
    if (String(permissionRequestId) !== permissionRequestId || permissionRequestId.length === 0)
      return null;
    request.event.permission = { requestId: permissionRequestId };
  }
  if (question !== undefined) {
    if (Object(question) !== question)
      return null;
    const { kind, id: questionId } = question;
    if (kind !== "form" && kind !== "page")
      return null;
    if (String(questionId) !== questionId || questionId.length === 0)
      return null;
    request.event.question = { kind, id: questionId };
  }
  if (content !== undefined) {
    if (Object(content) !== content || content.type !== type)
      return null;
    request.content = content;
  }
  return request;
};
// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var SERVICE_HOST_TIMEOUT_MS = 30000;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 60000;
var MENTIONS_IDLE_MS = 10 * 60000;
class ServiceHostError extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "ServiceHostError";
    this.code = code;
    this.status = status;
  }
}
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== undefined)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId, prompt) => call("sessions.send", { sessionId, prompt }),
      retry: (sessionId) => call("sessions.retry", { sessionId }),
      status: (sessionId) => call("sessions.status", { sessionId }),
      lastReply: (sessionId) => call("sessions.lastReply", { sessionId }),
      stop: (sessionId) => call("sessions.stop", { sessionId }),
      answerPermission: (sessionId, requestId, answer) => call("sessions.answerPermission", { sessionId, requestId, ...answer }),
      answerForm: (sessionId, formId, values, message) => call("sessions.answerForm", { sessionId, formId, values, ...message === undefined ? {} : { message } })
    },
    setInstructions: (directory, text) => call("instructions.set", { directory, text }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    needsConfiguration: (message) => call("status.set", { needsConfiguration: message }),
    setMark: (target, mark) => call("marks.set", { target, mark })
  };
};
// node_modules/@openchamber/sdk/dist/file-editor.js
var patternExpressions = new Map;
// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 60000;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
var HOST_PUSH_TYPES = new Set([
  "workspace",
  "shells",
  "ready",
  "directory",
  "session",
  "connection",
  "settings",
  "session-lifecycle",
  "item",
  "resolve",
  "action",
  "service-event",
  "status-control-event",
  "popover-closed",
  "file-open",
  "file-snapshot",
  "file-saved",
  "generate-late",
  "microphone-audio",
  "microphone-ended"
]);
// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 60000;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 60000;
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 60000;
var TRACKER_PROVIDER_IDLE_MS = 10 * 60000;
var QUOTA_PROVIDER_IDLE_MS = 10 * 60000;
// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);
// service/turn-events.ts
var REPORT_TEXT_MAX = 12000;
var clip = (text) => text.length > REPORT_TEXT_MAX ? `${text.slice(0, REPORT_TEXT_MAX - 1)}…` : text;
function eventAction(request) {
  if (!request)
    return { kind: "ignore" };
  const directory = request.event.project.directory;
  if (!directory)
    return { kind: "ignore" };
  const content = request.content;
  if (request.event.type === "turn-finished") {
    const reply = content?.type === "turn-finished" ? content.reply : "";
    if (!reply.trim())
      return { kind: "refresh", directory };
    const truncated = content?.type === "turn-finished" && content.replyTruncated;
    return {
      kind: "turn",
      directory,
      sessionId: request.event.session.id,
      outcome: truncated ? "partial" : "completed",
      summary: clip(truncated ? `${reply}

[reply truncated by the host]` : reply)
    };
  }
  if (request.event.type === "turn-failed") {
    const error = content?.type === "turn-failed" ? content.error : null;
    const detail = error ? `${error.type}: ${error.message}` : "";
    if (!detail)
      return { kind: "refresh", directory };
    return { kind: "failed", directory, sessionId: request.event.session.id, summary: clip(detail) };
  }
  return { kind: "ignore" };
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
function languageInstruction(language) {
  const tag = normalizeLanguage(language);
  if (tag === "en")
    return "";
  const name = languageName(tag);
  return [
    `Write all prose in ${name}: board posts, reports, questions, plan titles and anything the user reads.`,
    "Keep task ids (TASK-xxxxxx), statuses, JSON keys, file paths, code, shell commands and tool names exactly as they are, in English; they are data, not prose."
  ].join(" ");
}

// shared/instructions.ts
function colonyInstructionText(directory, language) {
  const instruction = languageInstruction(language);
  if (!instruction)
    return "";
  return [`Colony at ${directory}.`, instruction].join(" ");
}
function instructionWrites(directory, language, others = []) {
  const own = colonyInstructionText(directory, language);
  const sections = [
    ...others.map((other) => colonyInstructionText(other.directory, other.language)),
    own
  ].filter(Boolean);
  if (sections.length === 0) {
    return [{ directory: null, text: "" }];
  }
  return [{ directory: null, text: sections.join(`

`) }];
}

// shared/paths.ts
import path from "node:path";
function samePath(a, b) {
  if (!a || !b)
    return false;
  const normalize = (value) => {
    const resolved = path.resolve(value);
    return process.platform === "win32" ? resolved.replace(/^\\\\\?\\/, "").toLowerCase() : resolved;
  };
  return normalize(a) === normalize(b);
}

// service/shots.ts
import fs from "node:fs/promises";
import path2 from "node:path";
var IMAGE_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif"
};
var SHOT_MAX_BYTES = 2 * 1024 * 1024;
async function readShot(directory, requested) {
  if (!requested)
    return null;
  const root = path2.join(directory, ".openchamber");
  let resolvedRoot;
  let target;
  try {
    resolvedRoot = await fs.realpath(root);
    target = await fs.realpath(path2.resolve(requested));
  } catch {
    return null;
  }
  if (target !== resolvedRoot && !target.startsWith(`${resolvedRoot}${path2.sep}`))
    return null;
  const type = IMAGE_TYPES[path2.extname(target).toLowerCase()];
  if (!type)
    return null;
  let stat;
  try {
    stat = await fs.stat(target);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size > SHOT_MAX_BYTES)
    return null;
  return { data: await fs.readFile(target), type };
}

// service/colonies.ts
function clipText(value, max) {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
function str(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}
function num(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function summarize(input) {
  const state = input.state;
  if (!state || typeof state.id !== "string" || !state.id)
    return null;
  const queenSessionID = typeof state.queen?.sessionID === "string" ? state.queen.sessionID : null;
  if (!queenSessionID)
    return null;
  const plan = state.plan ?? {};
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
      active: closed ? 0 : num(state.counts?.active),
      waiting: closed ? 0 : num(state.counts?.waiting),
      posts: num(state.counts?.posts),
      tasks: tasks.length,
      open
    },
    updatedAt: num(state.updatedAt),
    current: input.current
  };
}
function rankSummaries(list) {
  return [...list].filter((colony) => colony.current || colony.status !== "done").sort((a, b) => {
    if (a.current !== b.current)
      return a.current ? -1 : 1;
    if (a.status !== b.status)
      return a.status === "active" ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

// service/marks.ts
import fs2 from "node:fs/promises";
import path3 from "node:path";
var MARK_ICON = "question-answer-line";
function markedStateDir() {
  return process.env.OPENCHAMBER_SERVICE_DATA_DIR || path3.join(process.env.HOME ?? "", ".local", "state", "openchamber-colony");
}
function markedFilePath(dir = markedStateDir()) {
  return path3.join(dir, "marked.json");
}
async function readMarkedSessions(dir = markedStateDir()) {
  try {
    const raw = JSON.parse(await fs2.readFile(markedFilePath(dir), "utf8"));
    return Array.isArray(raw.sessions) ? raw.sessions.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
async function writeMarkedSessions(sessions, dir = markedStateDir()) {
  try {
    const file = markedFilePath(dir);
    await fs2.mkdir(path3.dirname(file), { recursive: true });
    await fs2.writeFile(file, JSON.stringify({ sessions }), "utf8");
  } catch {}
}

// service/questions.ts
function readQuestion(event, content) {
  if (event.type !== "question-asked")
    return null;
  const sessionId = event.session?.id;
  const formId = event.question?.id ?? content?.ask?.id;
  if (!sessionId || !formId)
    return null;
  if ((event.question?.kind ?? content?.ask?.kind) === "page")
    return null;
  const fields = (content?.ask?.fields ?? []).map((field) => {
    const key = String(field.key ?? "");
    if (!key)
      return null;
    return {
      ...field,
      key,
      type: field.type ?? "string",
      title: String(field.title ?? key),
      description: field.description ?? null,
      required: field.required === true,
      options: (field.options ?? []).map((option) => ({ value: String(option.value ?? ""), label: String(option.label ?? option.value ?? "") })).filter((option) => option.value !== "")
    };
  }).filter((field) => Boolean(field));
  const firstField = fields[0];
  const heading = String(content?.ask?.title ?? "").trim();
  const title = heading || firstField?.title?.trim() || "";
  if (!title && fields.length === 0)
    return null;
  return {
    sessionId,
    formId,
    title,
    fields,
    at: typeof event.at === "number" ? event.at : Date.now(),
    directory: event.project?.directory ?? null,
    member: null
  };
}
function addQuestion(list, question) {
  const rest = list.filter((item) => item.sessionId !== question.sessionId);
  return [...rest, question].slice(-20);
}
function removeQuestion(list, formId) {
  return list.filter((item) => item.formId !== formId);
}
function fieldApplies(field, answers) {
  if (!field.when || field.when.length === 0)
    return true;
  return field.when.every((rule) => {
    const raw = answers[rule.key];
    const value = typeof rule.value === "boolean" ? typeof raw === "boolean" ? raw : String(raw).trim().toLowerCase() === "true" : typeof rule.value === "number" ? Number(raw) : String(raw ?? "");
    return rule.op === "eq" ? value === rule.value : value !== rule.value;
  });
}
function buildAnswer(question, answers) {
  const out = {};
  for (const field of question.fields) {
    const raw = answers[field.key];
    if (raw === undefined || raw === null)
      continue;
    if (!fieldApplies(field, answers))
      continue;
    if (field.type === "multiselect") {
      const list = Array.isArray(raw) ? raw : [raw];
      out[field.key] = list.map((item) => String(item)).filter((item) => item.trim() !== "");
      continue;
    }
    if (field.type === "boolean") {
      if (typeof raw === "boolean") {
        out[field.key] = raw;
        continue;
      }
      const text = String(raw).trim().toLowerCase();
      if (text === "true" || text === "false")
        out[field.key] = text === "true";
      continue;
    }
    if (field.type === "number" || field.type === "integer") {
      const text = String(raw).trim();
      if (text === "")
        continue;
      const value = Number(text);
      if (!Number.isFinite(value))
        continue;
      out[field.key] = field.type === "integer" ? Math.trunc(value) : value;
      continue;
    }
    if (Array.isArray(raw)) {
      out[field.key] = raw.map((item) => String(item));
      continue;
    }
    if (typeof raw === "boolean" || typeof raw === "number") {
      out[field.key] = raw;
      continue;
    }
    const text = String(raw).trim();
    if (text === "")
      continue;
    out[field.key] = text;
  }
  return out;
}
function markText(question) {
  const first = question.fields[0]?.title ?? question.title;
  return first.length > 120 ? `${first.slice(0, 119)}…` : first;
}
var RELAY_TEXT = {
  en: { lead: "A question is waiting for an answer in another session:", open: "Open the Colony panel to answer it.", dont: "Do not answer it yourself." },
  es: { lead: "Una pregunta espera respuesta en otra sesión:", open: "Abre el panel de Colony para responderla.", dont: "No la respondas tú." },
  de: { lead: "Eine Frage wartet in einer anderen Sitzung auf eine Antwort:", open: "Öffne das Colony-Panel, um sie zu beantworten.", dont: "Beantworte sie nicht selbst." },
  fr: { lead: "Une question attend une réponse dans une autre session :", open: "Ouvre le panneau Colony pour y répondre.", dont: "N'y réponds pas toi-même." },
  it: { lead: "Una domanda attende risposta in un'altra sessione:", open: "Apri il pannello Colony per rispondere.", dont: "Non rispondere tu." },
  nl: { lead: "Een vraag wacht op antwoord in een andere sessie:", open: "Open het Colony-paneel om te antwoorden.", dont: "Beantwoord hem niet zelf." },
  pl: { lead: "Pytanie czeka na odpowiedź w innej sesji:", open: "Otwórz panel Colony, aby odpowiedzieć.", dont: "Nie odpowiadaj sam." },
  "pt-BR": { lead: "Uma pergunta aguarda resposta em outra sessão:", open: "Abra o painel Colony para responder.", dont: "Não responda você mesmo." },
  tr: { lead: "Bir soru başka bir oturumda yanıt bekliyor:", open: "Yanıtlamak için Colony panelini aç.", dont: "Kendin yanıtlama." },
  uk: { lead: "Питання чекає на відповідь в іншій сесії:", open: "Відкрий панель Colony, щоб відповісти.", dont: "Не відповідай сам." },
  ja: { lead: "別のセッションで質問が回答を待っています:", open: "Colony パネルを開いて回答してください。", dont: "自分で回答しないでください。" },
  ko: { lead: "다른 세션에서 질문이 답변을 기다리고 있습니다:", open: "Colony 패널을 열어 답변하세요.", dont: "직접 답변하지 마세요." },
  "zh-CN": { lead: "另一个会话中有问题等待回答：", open: "打开 Colony 面板进行回答。", dont: "不要自己回答。" },
  "zh-TW": { lead: "另一個工作階段有問題等待回答：", open: "開啟 Colony 面板進行回答。", dont: "不要自己回答。" },
  ar: { lead: "سؤال ينتظر إجابة في جلسة أخرى:", open: "افتح لوحة Colony للإجابة عنه.", dont: "لا تجب عنه بنفسك." },
  he: { lead: "שאלה ממתינה לתשובה בשיחה אחרת:", open: "פתח את לוח Colony כדי לענות.", dont: "אל תענה בעצמך." }
};
function relayText(question, language = "en") {
  const first = question.fields[0];
  const ask = (first?.title || question.title).slice(0, 300);
  const words = RELAY_TEXT[language] ?? RELAY_TEXT.en;
  return `[colony] ${words.lead}
«${ask}»
${words.open} ${words.dont}`;
}
function shouldRelay(activeSessionId, questionSessionId) {
  return Boolean(activeSessionId) && activeSessionId !== questionSessionId;
}
function questionsFor(list, directory) {
  const asked = list.filter((item) => !isWorkerQuestion(item));
  if (!directory)
    return asked;
  return asked.filter((item) => !item.directory || samePath(item.directory, directory));
}
function isWorkerQuestion(question) {
  return question.member !== null;
}
function isNewQuestion(list, question) {
  return !list.some((item) => item.sessionId === question.sessionId && item.formId === question.formId);
}
function isAnswerable(status) {
  return status === "waiting";
}
function isPastGrace(at, now, graceMs = 60000) {
  return now - at >= graceMs;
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
var JEV_PROBE_REQUEST = {
  state: { probe: "connectivity check" },
  questions: {
    ready: {
      type: "noul",
      instructions: "Is this request arriving intact?"
    }
  }
};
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
import path5 from "node:path";

// shared/credentials.ts
import fs3 from "node:fs";
import os from "node:os";
import path4 from "node:path";
function opencodeDataDir() {
  const configured = (process.env.OPENCODE_DATA_DIR ?? "").trim();
  if (configured)
    return configured;
  return path4.join(os.homedir(), ".local", "share", "opencode");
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
  const dbFile = path4.join(dir, (process.env.OPENCODE_DB ?? "").trim() || "opencode.db");
  const fromDb = readCredentialsFromDb(dbFile);
  if (fromDb)
    return fromDb;
  return readLegacyAuthFile(path4.join(dir, "auth.json")) ?? {};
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
  return path5.join(process.env.HOME ?? "", ".config", "openchamber");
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
  const raw = readJson(path5.join(dir, "classification.json"));
  const source = typeof raw?.source === "string" ? raw.source.trim() : "";
  return OPENCHAMBER_SOURCES.includes(source) ? source : null;
}
function typesafeKey(dir) {
  for (const name of ["routing-auth.json", "classification-auth.json"]) {
    const raw = readJson(path5.join(dir, name));
    const value = typeof raw?.token === "string" ? raw.token : typeof raw?.key === "string" ? raw.key : "";
    if (value.trim())
      return value.trim();
  }
  return null;
}
function customEndpoint(dir) {
  const raw = readJson(path5.join(dir, "classifier-endpoint.json"));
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
    const raw = readJson(path5.join(dir, "classifier-endpoint.json"));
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
async function probe(resolved, fetchImpl = fetch) {
  const result = await askJev(resolved, JEV_PROBE_REQUEST, fetchImpl);
  if (!result.ok)
    return { ok: false, error: result.error };
  const ready = result.answers?.ready;
  if (typeof ready?.noul !== "number")
    return { ok: false, error: "The answer did not include the probe question." };
  return { ok: true, model: result.model };
}
async function scoreReport(resolved, input, fetchImpl = fetch) {
  const result = await askJev(resolved, decisionRequest(input), fetchImpl);
  if (!result.ok)
    return { error: result.error };
  return { decision: readDecision(result.answers), model: result.model };
}
// service/main.ts
import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import fs5 from "node:fs/promises";
import http from "node:http";
import os2 from "node:os";
import path6 from "node:path";
import { promisify } from "node:util";
var execFileAsync = promisify(execFile);
var PORT = Number(process.env.OPENCHAMBER_SERVICE_PORT ?? 0);
var SERVICE_TOKEN = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
if (!Number.isInteger(PORT) || PORT <= 0) {
  console.error("[colony] OPENCHAMBER_SERVICE_PORT is missing: this service is started by OpenChamber, not by hand.");
  process.exit(1);
}
var host = createServiceHost({ env: process.env });
var BODY_MAX = 256 * 1024;
var REQUEST_TIMEOUT_MS = 20000;
var connections = new Map;
var emitTimers = new Map;
var pendingEmit = new Map;
var exportChunks = new Map;
var lastEmit = 0;
function bridgesDir() {
  return path6.join(os2.homedir(), ".local", "state", "openchamber-colony", "bridges");
}
async function readBridges() {
  let names = [];
  try {
    names = await fs5.readdir(bridgesDir());
  } catch {
    return [];
  }
  const bridges = [];
  for (const name of names) {
    if (!name.endsWith(".json"))
      continue;
    try {
      const raw = JSON.parse(await fs5.readFile(path6.join(bridgesDir(), name), "utf8"));
      if (typeof raw.port !== "number" || typeof raw.token !== "string" || typeof raw.canonical !== "string" || typeof raw.projectID !== "string" || typeof raw.directory !== "string") {
        continue;
      }
      let alive = true;
      if (typeof raw.pid === "number") {
        try {
          process.kill(raw.pid, 0);
        } catch (error) {
          const code = error.code;
          if (code === "ESRCH" || code === "ENOENT")
            alive = false;
        }
      }
      if (alive)
        bridges.push(raw);
      else
        await fs5.unlink(path6.join(bridgesDir(), name)).catch(() => {
          return;
        });
    } catch {}
  }
  return bridges;
}
async function canonicalOf(directory) {
  try {
    const { stdout } = await execFileAsync("git", ["-C", directory, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
      timeout: 5000
    });
    const common = stdout.trim();
    if (common)
      return path6.dirname(common);
  } catch {}
  try {
    const { stdout } = await execFileAsync("git", ["-C", directory, "rev-parse", "--show-toplevel"], { timeout: 5000 });
    return stdout.trim() || directory;
  } catch {
    return directory;
  }
}
async function findBridge(directory) {
  const all = await readBridges();
  if (all.length === 0)
    return null;
  if (!directory)
    return all[0];
  const direct = all.find((bridge) => samePath(bridge.canonical, directory) || samePath(bridge.directory, directory));
  if (direct)
    return direct;
  const canonical = await canonicalOf(directory);
  const byCanonical = all.find((bridge) => samePath(bridge.canonical, canonical));
  if (byCanonical)
    return byCanonical;
  const resolved = path6.resolve(canonical);
  const inside = all.map((bridge) => ({ bridge, root: path6.resolve(bridge.canonical) })).filter(({ root }) => resolved === root || resolved.startsWith(root + path6.sep)).sort((a, b) => b.root.length - a.root.length);
  return inside[0]?.bridge ?? null;
}
async function pluginFetch(bridge, route, init = {}, timeoutMs = 12000) {
  const response = await fetch(`http://127.0.0.1:${bridge.port}${route}`, {
    ...init,
    headers: {
      authorization: `Bearer ${bridge.token}`,
      "content-type": "application/json",
      ...init.headers ?? {}
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(body?.error ?? `Colony plugin answered HTTP ${response.status}`);
  if (body && body.ok === false)
    throw new Error(body.error ?? "Colony plugin refused the request");
  return body;
}
async function pluginHealth(bridge) {
  try {
    return await pluginFetch(bridge, "/health", {}, 3000);
  } catch {
    return null;
  }
}
async function isBridgeLive(bridge) {
  try {
    const health = await pluginFetch(bridge, "/health", {}, 3000);
    return health.ok === true && health.active === true && (health.tools ?? 0) > 0;
  } catch {
    return false;
  }
}
function colonySignal(projectID, state) {
  if (!state || typeof state !== "object")
    return {};
  const snapshot = state;
  const counts = snapshot.counts ?? {};
  return {
    id: typeof snapshot.id === "string" ? snapshot.id : undefined,
    seq: typeof snapshot.seq === "number" ? snapshot.seq : undefined,
    active: typeof counts.active === "number" ? counts.active : undefined,
    posts: typeof counts.posts === "number" ? counts.posts : undefined
  };
}
var lastInstructions = null;
var colonyLanguage = "en";
async function applyColonyInstructions(directory, language) {
  try {
    const [write] = instructionWrites(directory, language);
    if (!write)
      return;
    if (lastInstructions && lastInstructions.directory === directory && lastInstructions.language === language && lastInstructions.text === write.text)
      return;
    await host.setInstructions(write.directory, write.text);
    lastInstructions = { directory, language, text: write.text };
  } catch (error) {
    console.error("[colony] could not set the language instruction", error);
  }
}
async function performEventAction(action) {
  if (action.kind === "ignore")
    return;
  try {
    const bridge = await findBridge(action.directory);
    if (!bridge || !await isBridgeLive(bridge))
      return;
    if (action.kind === "turn" || action.kind === "failed") {
      await pluginFetch(bridge, "/command", {
        method: "POST",
        body: JSON.stringify({
          op: "turnEnd",
          args: {
            sessionID: action.sessionId,
            summary: action.summary,
            failed: action.kind === "failed"
          }
        })
      });
    }
    const result = await pluginFetch(bridge, "/state");
    if (result.state)
      emitState(bridge.projectID, result.state);
  } catch {}
}
function emitState(projectID, state) {
  pendingEmit.set(projectID, { signal: colonySignal(projectID, state), at: Date.now() });
  if (emitTimers.has(projectID))
    return;
  const delay = Math.max(0, 250 - (Date.now() - lastEmit));
  const timer = setTimeout(async () => {
    emitTimers.delete(projectID);
    const payload = pendingEmit.get(projectID);
    pendingEmit.delete(projectID);
    if (!payload)
      return;
    lastEmit = Date.now();
    try {
      await host.emit("colony", payload);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[colony] could not push to the panel: ${message}`);
    }
  }, delay);
  emitTimers.set(projectID, timer);
}
function parseSSEBlocks(buffer) {
  const blocks = [];
  let rest = buffer;
  let index = rest.indexOf(`

`);
  while (index !== -1) {
    blocks.push(rest.slice(0, index));
    rest = rest.slice(index + 2);
    index = rest.indexOf(`

`);
  }
  return { blocks, rest };
}
async function ensureEvents(bridge) {
  const key = `${bridge.projectID}:${bridge.port}:${bridge.token.slice(0, 8)}`;
  if (connections.has(key))
    return;
  const controller = new AbortController;
  connections.set(key, { controller, key });
  try {
    if (!await isBridgeLive(bridge))
      throw new Error("Colony plugin is not live");
    await pluginFetch(bridge, "/events/start", { method: "POST", body: "{}" });
    const response = await fetch(`http://127.0.0.1:${bridge.port}/events`, {
      headers: { authorization: `Bearer ${bridge.token}`, accept: "text/event-stream" },
      signal: controller.signal
    });
    if (!response.ok || !response.body)
      throw new Error(`SSE HTTP ${response.status}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder;
    let buffer = "";
    for (;; ) {
      const { value, done } = await reader.read();
      if (done)
        break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSSEBlocks(buffer);
      buffer = parsed.rest;
      for (const block of parsed.blocks) {
        const data = block.split(`
`).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join(`
`);
        if (!data)
          continue;
        try {
          const payload = JSON.parse(data);
          if (payload.type === "state" && payload.state)
            emitState(bridge.projectID, payload.state);
        } catch {}
      }
    }
  } catch (error) {
    if (!controller.signal.aborted)
      console.error("[colony] event stream ended", error);
  } finally {
    connections.delete(key);
    if (!controller.signal.aborted) {
      setTimeout(async () => {
        const current = await findBridge(bridge.canonical);
        if (current && current.port === bridge.port && current.token === bridge.token)
          ensureEvents(current);
      }, 2000);
    }
  }
}
async function refresh() {
  const bridges = await readBridges();
  for (const bridge of bridges)
    ensureEvents(bridge);
  sweepQuestions();
}
async function sweepQuestions() {
  if (pendingQuestions.length === 0)
    return;
  const gone = [];
  for (const question of pendingQuestions) {
    if (!isPastGrace(question.at, Date.now(), QUESTION_GRACE_MS))
      continue;
    try {
      const status = await host.sessions.status(question.sessionId);
      if (!isAnswerable(status.status))
        gone.push(question.formId);
    } catch {
      gone.push(question.formId);
    }
  }
  if (gone.length === 0)
    return;
  for (const formId of gone)
    pendingQuestions = removeQuestion(pendingQuestions, formId);
  syncMarks();
}
function exportStamp() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "").replace(/[-:]/g, "").replace("T", "-");
}
function pruneExports() {
  const cutoff = Date.now() - 10 * 60000;
  for (const [id, entry] of exportChunks) {
    if (entry.updatedAt < cutoff)
      exportChunks.delete(id);
  }
}
async function finishExport(body) {
  const id = String(body.exportId ?? "");
  if (!/^[a-z0-9-]{4,80}$/i.test(id))
    throw new Error("Invalid export id");
  const entry = exportChunks.get(id);
  if (!entry)
    throw new Error("No export in progress for that id");
  const bridge = await findBridge(body.directory ?? entry.directory);
  if (!bridge)
    throw new Error("The colony plugin is not running yet. Open a chat in the project and retry.");
  if (entry.parts.size !== entry.total)
    throw new Error(`Export is incomplete (${entry.parts.size}/${entry.total})`);
  const chunks = [];
  for (let index = 0;index < entry.total; index += 1) {
    const part = entry.parts.get(index);
    if (part === undefined)
      throw new Error(`Export chunk ${index} is missing`);
    chunks.push(Buffer.from(part, "base64"));
  }
  const data = Buffer.concat(chunks);
  if (data.length < 6 || data.subarray(0, 3).toString("ascii") !== "GIF")
    throw new Error("The export is not a GIF");
  const mode = body.mode === "mentions" ? "mentions" : "nest";
  const name = `colony-${mode}-${exportStamp()}.gif`;
  const dir = path6.join(bridge.directory, ".openchamber", "exports");
  await fs5.mkdir(dir, { recursive: true });
  const target = path6.join(dir, name);
  await fs5.writeFile(target, data);
  exportChunks.delete(id);
  return { path: target, name, bytes: data.length };
}
function settingsFile() {
  const dir = process.env.OPENCHAMBER_SERVICE_DATA_DIR || path6.join(os2.homedir(), ".local", "state", "openchamber-colony");
  return path6.join(dir, "decision.json");
}
async function readDecisionSettings() {
  try {
    const raw = JSON.parse(await fs5.readFile(settingsFile(), "utf8"));
    const enabled = raw.enabled !== undefined ? raw.enabled === true || raw.enabled === "true" : Boolean(raw.source && raw.source !== "off");
    return { enabled: String(enabled) };
  } catch {
    return null;
  }
}
async function decisionStatus() {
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
      error: resolved.error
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
    error: result.ok ? null : result.error ?? "The model did not answer."
  };
}
async function writeDecisionSettings(next) {
  const file = settingsFile();
  await fs5.mkdir(path6.dirname(file), { recursive: true });
  await fs5.writeFile(file, `${JSON.stringify({ enabled: Boolean(next.enabled) }, null, 2)}
`, "utf8");
}
var activeSessions = new Map;
function activeSessionFor(directory) {
  if (!directory)
    return "";
  for (const [scope, sessionId] of activeSessions) {
    if (samePath(scope, directory))
      return sessionId;
  }
  return "";
}
async function relayQuestion(question) {
  const target = activeSessionFor(question.directory);
  if (!shouldRelay(target, question.sessionId))
    return;
  try {
    await host.sessions.send(target, relayText(question, colonyLanguage));
  } catch (error) {
    console.error("[colony] could not relay the question", error);
  }
}
var pendingQuestions = [];
async function syncMarks() {
  const marked = new Set;
  for (const question of pendingQuestions) {
    try {
      await host.setMark({ sessionId: question.sessionId }, { icon: MARK_ICON, tone: "warning", text: markText(question) });
      marked.add(question.sessionId);
    } catch (error) {
      console.error("[colony] could not mark the session", error);
    }
  }
  const previous = await readMarkedSessions();
  await writeMarkedSessions([...marked]);
  for (const sessionId of previous) {
    if (marked.has(sessionId))
      continue;
    try {
      await host.setMark({ sessionId }, null);
    } catch {}
  }
}
var QUESTION_GRACE_MS = 60000;
function constantTimeEqual(actual, expected) {
  const left = createHash("sha256").update(actual ?? "").digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}
var server = http.createServer((req, res) => {
  (async () => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    const readBody = async () => {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.byteLength;
        if (size > BODY_MAX)
          throw new Error("Request body too large");
        chunks.push(buffer);
      }
      return Buffer.concat(chunks).toString("utf8");
    };
    try {
      if (SERVICE_TOKEN && !constantTimeEqual(req.headers.authorization, `Bearer ${SERVICE_TOKEN}`)) {
        send(401, { ok: false, error: "Unauthorized" });
        return;
      }
      if (req.method === "GET" && url.pathname === "/health") {
        const bridges = await readBridges();
        send(200, { status: "ok", bridges: bridges.length });
        return;
      }
      if (req.method === "GET" && url.pathname === "/bridges") {
        const bridges = await readBridges();
        send(200, {
          status: "ok",
          bridges: bridges.map(({ token: _token, ...bridge }) => bridge)
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/state") {
        const bridge = await findBridge(url.searchParams.get("directory"));
        if (!bridge) {
          send(200, { status: "starting", state: null, code: "NO_BRIDGE" });
          return;
        }
        const health = await pluginHealth(bridge);
        if (health === null) {
          send(200, { status: "starting", state: null, code: "NO_BRIDGE" });
          return;
        }
        if (health.ok !== true || health.active !== true || (health.tools ?? 0) === 0) {
          send(200, { status: "starting", state: null, code: "PLUGIN_INACTIVE", health });
          return;
        }
        const result = await pluginFetch(bridge, "/state");
        send(200, {
          status: "ok",
          state: result.state,
          bridge: { port: bridge.port, canonical: bridge.canonical, projectID: bridge.projectID }
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/colonies") {
        const requested = url.searchParams.get("directory");
        const currentBridge = requested ? await findBridge(requested) : null;
        const bridges = await readBridges();
        const list = [];
        await Promise.all(bridges.map(async (bridge) => {
          try {
            const result = await pluginFetch(bridge, "/state", {}, 4000);
            const summary = summarize({
              state: result.state ?? null,
              projectID: bridge.projectID,
              directory: bridge.directory,
              canonical: bridge.canonical,
              port: bridge.port,
              current: Boolean(currentBridge) && currentBridge.projectID === bridge.projectID
            });
            if (summary)
              list.push(summary);
          } catch {}
        }));
        send(200, { status: "ok", colonies: rankSummaries(list) });
        return;
      }
      if (req.method === "GET" && url.pathname === "/catalog") {
        const bridge = await findBridge(url.searchParams.get("directory"));
        if (!bridge || !await isBridgeLive(bridge)) {
          send(200, { ok: false, code: "NO_BRIDGE", models: [], saved: null });
          return;
        }
        const result = await pluginFetch(bridge, "/catalog");
        send(200, { ok: true, models: result.models, saved: result.saved });
        return;
      }
      if (req.method === "POST" && url.pathname === "/session-events") {
        const raw = await readBody();
        const request = readSessionEventRequest(raw);
        if (!request) {
          send(400, { ok: false, error: "not a session event" });
          return;
        }
        const question = readQuestion(request.event, request.content);
        if (question) {
          if (!question.directory)
            question.directory = request.event.project?.directory ?? null;
          const asker = question.directory ? await findBridge(question.directory) : null;
          if (asker) {
            try {
              const snapshot = await pluginFetch(asker, "/state");
              for (const member of Object.values(snapshot.state?.members ?? {})) {
                if (member.sessionID === question.sessionId && member.name) {
                  question.member = member.name;
                  break;
                }
              }
            } catch {}
          }
          const fresh = isNewQuestion(pendingQuestions, question);
          pendingQuestions = addQuestion(pendingQuestions, question);
          if (fresh && !isWorkerQuestion(question)) {
            syncMarks();
            relayQuestion(question);
          }
        } else {
          performEventAction(eventAction(request));
        }
        send(200, { ok: true });
        return;
      }
      if (req.method === "GET" && url.pathname === "/decision") {
        const status = await decisionStatus();
        send(200, { status: "ok", ...status });
        return;
      }
      if (req.method === "POST" && url.pathname === "/settings") {
        const body = JSON.parse(await readBody() || "{}");
        if (body.clear) {
          await writeDecisionSettings({ enabled: false });
          send(200, { ok: true, enabled: false });
          return;
        }
        await writeDecisionSettings({ enabled: body.enabled === true });
        const dir = url.searchParams.get("directory") || "";
        if (dir) {
          try {
            const file = path6.join(dir, ".openchamber", "colony.json");
            await fs5.mkdir(path6.dirname(file), { recursive: true });
            let existing = {};
            try {
              existing = JSON.parse(await fs5.readFile(file, "utf8"));
            } catch {
              existing = {};
            }
            const { decision: _previous, ...rest } = existing;
            await fs5.writeFile(file, `${JSON.stringify({ ...rest, version: 1, decision: { enabled: body.enabled === true }, updatedAt: Date.now() }, null, 2)}
`, "utf8");
          } catch (error) {
            console.error("Failed to publish the decision switch:", error?.message ?? error);
          }
        }
        const status = await decisionStatus();
        send(200, { ok: true, ...status });
        return;
      }
      if (url.pathname === "/models") {
        const dir = url.searchParams.get("directory") || "";
        if (!dir) {
          send(400, { ok: false, error: "directory is required" });
          return;
        }
        const file = path6.join(dir, ".openchamber", "colony.json");
        if (req.method === "GET") {
          try {
            const raw = JSON.parse(await fs5.readFile(file, "utf8"));
            send(200, { status: "ok", models: raw.models ?? null, language: raw.language ?? null });
          } catch {
            send(200, { status: "ok", models: null, language: null });
          }
          return;
        }
        if (req.method === "POST") {
          const body = JSON.parse(await readBody() || "{}");
          const models = {};
          if (typeof body.queen === "string" && body.queen.trim())
            models.queen = body.queen.trim();
          if (typeof body.worker === "string" && body.worker.trim())
            models.worker = body.worker.trim();
          if (Array.isArray(body.rotation)) {
            models.rotation = body.rotation.filter((item) => typeof item === "string" && item.trim()).slice(0, 8);
          }
          try {
            await fs5.mkdir(path6.dirname(file), { recursive: true });
            let existing = {};
            try {
              existing = JSON.parse(await fs5.readFile(file, "utf8"));
            } catch {
              existing = {};
            }
            await fs5.writeFile(file, `${JSON.stringify({ ...existing, version: 1, models, updatedAt: Date.now() }, null, 2)}
`, "utf8");
            send(200, { ok: true, models });
          } catch (error) {
            send(500, { ok: false, error: String(error?.message ?? error) });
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
        const file = path6.join(dir, ".openchamber", "colony.json");
        if (req.method === "GET") {
          try {
            const raw = JSON.parse(await fs5.readFile(file, "utf8"));
            send(200, { status: "ok", language: raw.language ?? "en" });
          } catch {
            send(200, { status: "ok", language: "en" });
          }
          return;
        }
        if (req.method === "POST") {
          const body = JSON.parse(await readBody() || "{}");
          const language = String(body.language ?? "en");
          try {
            await fs5.mkdir(path6.dirname(file), { recursive: true });
            let existing = {};
            try {
              existing = JSON.parse(await fs5.readFile(file, "utf8"));
            } catch {
              existing = {};
            }
            await fs5.writeFile(file, `${JSON.stringify({ ...existing, version: 1, language, updatedAt: Date.now() }, null, 2)}
`, "utf8");
            colonyLanguage = language;
            await applyColonyInstructions(dir, language);
            send(200, { ok: true, language });
          } catch (error) {
            send(500, { ok: false, error: String(error?.message ?? error) });
          }
          return;
        }
      }
      if (req.method === "GET" && url.pathname === "/settings") {
        const settingsDir = url.searchParams.get("directory");
        if (settingsDir) {
          const raw = await fs5.readFile(path6.join(settingsDir, ".openchamber", "colony.json"), "utf8").then((text) => JSON.parse(text)).catch(() => ({ language: "en" }));
          colonyLanguage = raw.language ?? "en";
          await applyColonyInstructions(settingsDir, colonyLanguage);
        }
        send(200, { status: "ok", enabled: readSettings(await readDecisionSettings()).enabled });
        return;
      }
      if (req.method === "POST" && url.pathname === "/decision") {
        const body = JSON.parse(await readBody() || "{}");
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
            const item = test;
            return `${String(item.name ?? "")}:${String(item.result ?? "")}`;
          })
        });
        if ("error" in scored) {
          send(200, { ok: false, code: "FAILED", score: null, error: scored.error });
          return;
        }
        send(200, { ok: true, score: scored.decision, model: scored.model ?? null });
        return;
      }
      if (req.method === "DELETE" && url.pathname === "/questions") {
        const body = JSON.parse(await readBody() || "{}");
        const formId = String(body.formId ?? "");
        if (!formId) {
          send(400, { ok: false, error: "formId is required" });
          return;
        }
        pendingQuestions = removeQuestion(pendingQuestions, formId);
        syncMarks();
        send(200, { ok: true });
        return;
      }
      if (req.method === "POST" && url.pathname === "/active") {
        const body = JSON.parse(await readBody() || "{}");
        const sessionId = String(body.sessionId ?? "");
        const scope = String(body.directory ?? "");
        if (!scope) {
          send(400, { ok: false, error: "directory is required" });
          return;
        }
        if (sessionId)
          activeSessions.set(scope, sessionId);
        else
          activeSessions.delete(scope);
        send(200, { ok: true, active: sessionId });
        return;
      }
      if (req.method === "GET" && url.pathname === "/questions") {
        const sessionId = url.searchParams.get("session");
        const asked = url.searchParams.get("directory");
        const here = asked ? await findBridge(asked) : null;
        const scoped = questionsFor(pendingQuestions, here?.directory ?? asked ?? null);
        send(200, {
          status: "ok",
          questions: sessionId ? scoped.filter((item) => item.sessionId === sessionId) : scoped
        });
        return;
      }
      if (req.method === "POST" && url.pathname === "/questions/answer") {
        const body = JSON.parse(await readBody() || "{}");
        const formId = String(body.formId ?? "");
        const question = pendingQuestions.find((item) => item.formId === formId);
        if (!question) {
          send(404, { ok: false, error: "That question is no longer pending" });
          return;
        }
        try {
          const status = await host.sessions.status(question.sessionId);
          if (!isAnswerable(status.status)) {
            pendingQuestions = removeQuestion(pendingQuestions, formId);
            syncMarks();
            send(200, { ok: false, stale: true, error: "That session is no longer waiting for an answer." });
            return;
          }
        } catch {
          pendingQuestions = removeQuestion(pendingQuestions, formId);
          syncMarks();
          send(200, { ok: false, stale: true, error: "That session is gone." });
          return;
        }
        const values = body.dismiss ? null : buildAnswer(question, body.answers ?? {});
        try {
          await host.sessions.answerForm(question.sessionId, formId, values, body.message);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Could not answer the question";
          if (/no longer waiting|not found|unknown form/i.test(message)) {
            pendingQuestions = removeQuestion(pendingQuestions, formId);
            syncMarks();
            send(200, { ok: false, stale: true, error: message });
            return;
          }
          send(500, { ok: false, error: message });
          return;
        }
        pendingQuestions = removeQuestion(pendingQuestions, formId);
        syncMarks();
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
        send(200, { ok: true, type: shot.type, data: shot.data.toString("base64") });
        return;
      }
      if (req.method === "POST" && url.pathname === "/command") {
        const body = JSON.parse(await readBody() || "{}");
        if (!body.op) {
          send(400, { ok: false, error: "op is required" });
          return;
        }
        const bridge = await findBridge(body.directory ?? null);
        if (!bridge || !await isBridgeLive(bridge)) {
          send(200, { ok: false, code: "NO_BRIDGE", error: "The colony plugin is not running yet. Open a chat in the project and retry." });
          return;
        }
        const result = await pluginFetch(bridge, "/command", {
          method: "POST",
          body: JSON.stringify({ op: body.op, args: body.args ?? {} })
        });
        send(200, result);
        return;
      }
      if (req.method === "POST" && url.pathname === "/export/chunk") {
        const body = JSON.parse(await readBody() || "{}");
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
        if (data.length > 52000 || /[^a-z0-9+/=]/i.test(data)) {
          send(400, { ok: false, error: "Invalid export payload" });
          return;
        }
        pruneExports();
        let entry = exportChunks.get(id);
        if (!entry || entry.total !== total) {
          entry = { directory: String(body.directory ?? ""), total, parts: new Map, updatedAt: Date.now() };
          exportChunks.set(id, entry);
        }
        entry.parts.set(index, data);
        entry.updatedAt = Date.now();
        send(200, { ok: true, result: { received: entry.parts.size, total } });
        return;
      }
      if (req.method === "POST" && url.pathname === "/export/finish") {
        const body = JSON.parse(await readBody() || "{}");
        const result = await finishExport(body);
        send(200, { ok: true, result });
        return;
      }
      send(404, { ok: false, error: "Not found" });
    } catch (error) {
      send(500, { ok: false, error: String(error?.message ?? error) });
    }
  })();
});
server.headersTimeout = 5000;
server.requestTimeout = REQUEST_TIMEOUT_MS;
server.on("error", (error) => {
  console.error("[colony] service error", error);
});
server.listen(PORT, "127.0.0.1", () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : PORT;
  console.log(`[colony] service listening on 127.0.0.1:${port}`);
  refresh();
  setInterval(() => void refresh(), 5000);
});
async function shutdown() {
  for (const connection of connections.values())
    connection.controller.abort();
  connections.clear();
  for (const timer of emitTimers.values())
    clearTimeout(timer);
  emitTimers.clear();
  await new Promise((resolve) => server.close(() => resolve()));
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
