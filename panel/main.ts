import { GUEST_CLIPBOARD_TEXT_MAX, GUEST_TOAST_MAX, connectHost, type GuestFormField } from "@openchamber/sdk";
import {
  GUEST_UI_LOOK_CSS,
  applyHostReady,
  mountBadge,
  mountButton,
  mountList,
  mountProgress,
  mountSearchField,
  mountSelect,
  mountSwitch,
  mountTabs,
  mountTextField,
  mountText,
  type ButtonSize,
  type ButtonVariant,
  type CheckboxHandle,
  type Tone,
  type SearchFieldHandle,
  type SelectHandle,
  type TabsHandle,
  type TextFieldHandle,
} from "@openchamber/sdk/ui";
import type { Member, Post, ColonySnapshot, Task } from "../shared/types.ts";
import { isRTL, makeTranslator, type Translator } from "../shared/i18n.ts";
import { withSafeTheme } from "../shared/theme-fallback.ts";
import { displayPostText } from "../shared/postText.ts";
import { signatureOf } from "./signature.ts";
import { formatCost, formatTokens, usageOf } from "../shared/usage.ts";
import { imageTypeFor, timelineShots, toDataUrl } from "./shots-view.ts";
import { parseShots } from "../shared/shots.ts";
import { replyTarget } from "../shared/replyTo.ts";
import { catalogFrom, effortLabel, findEntry, formatModelRef, modelHint, parseModelRef, sameModel, type ColonyModels, type ModelEntry, type ModelRef } from "../shared/models.ts";
import { providerInk } from "../shared/provider-glyph.ts";
import { providerMark } from "./provider-mark.ts";
import { languageLabel, normalizeLanguage } from "../shared/language.ts";
import { antMark, antSprite, memberSprite, queenSprite, spriteColor, type SpriteColor } from "../shared/sprites.ts";
import {
  buildGraph,
  formatSpan,
  timelineSpan,
  visiblePosts,
  type GraphMode,
  type NestModel,
  type NestThread,
  type MentionEdge,
  type MentionNode,
  type Pacing,
} from "./graph-model.ts";
import { exportGraphGif, uploadGraphGif } from "./graph-export.ts";
import { clipboardBody, parseServiceBody, rawPayload, toastText, type RawFile } from "./raw-payload.ts";
import { fieldApplies } from "../service/questions.ts";

const host = connectHost();
const root = document.querySelector<HTMLDivElement>("#root") as HTMLDivElement;
if (!root) throw new Error("Missing #root");

const rtfCache = new Map<string, Intl.RelativeTimeFormat>();

type Tab = "overview" | "board" | "members" | "graph" | "raw" | "settings";

/** Popovers are optional in the host; false falls back to native titles. */

/** Colonies the host knows about that are not the one in front of the user. */
type OtherColony = {
  projectID: string;
  directory: string;
  port: number;
  headline: string;
  status: "active" | "done";
  updatedAt: number;
  current?: boolean;
  counts: { active: number; waiting: number; posts: number; tasks: number; open: number };
};

let otherColonies: OtherColony[] = [];
/** How many were painted, so a change is measured against what was drawn. */
let lastOtherColonies = 0;

type PendingQuestion = {
  sessionId: string;
  formId: string;
  title: string;
  at: number;
  /** The form's fields as the service sends them, whole. */
  fields: GuestFormField[];
};
let pendingQuestions: PendingQuestion[] = [];
/** The signature of the last thing painted; the poll compares against it. */
let lastPaintedSignature = "";
/** Whether any answer has been painted. Below that, a signature match is not
 * "nothing changed": it is "nothing has been drawn yet". */
let paintedOnce = false;

/** Whether a decision model is configured, and what it said about a report. */
let decisionConfigured = false;
/** The decision switch. One fact, so it is one boolean, not a draft object. */
let decisionEnabled = false;
/** What the service reports about the decision model: usable, and where the key came from. */
type DecisionStatus = {
  enabled?: boolean;
  /** The source OpenChamber itself is configured to use. */
  openchamberSource?: string | null;
  via?: string;
  configured?: boolean;
  usable?: boolean;
  keyFrom?: "opencode" | "saved" | "env" | "none";
  model?: string | null;
  error?: string | null;
};
let decisionStatus: DecisionStatus = {};
/** The language the colony writes in; saved in the project file beside the models. */
let colonyLanguage = "en";
/** Per-role picker state: what the user typed and which provider they narrowed to. */
const modelPick = new Map<string, { query: string; provider: string }>();
/** Which control in the model picker must regain focus after the next paint. */
let modelFocus: { field: "query"; role: "queen" | "worker" } | null = null;

/**
 * Put the caret back where the reader left it, once the paint that replaced the
 * field has settled. A kit field is created by its mount call, so the element
 * that carries focus is a new node every time the block is rebuilt.
 */
function restoreModelFocus(): void {
  if (!modelFocus) return;
  const wanted = modelFocus;
  requestAnimationFrame(() => {
    const field = root.querySelector<HTMLInputElement>(
      `input[data-colony-focus="${wanted.field}"][data-colony-focus-role="${wanted.role}"]`,
    );
    if (!field) return;
    field.focus();
    const caret = Number(field.dataset.colonyCaret ?? "");
    if (Number.isFinite(caret)) field.setSelectionRange(caret, caret);
    if (modelFocus === wanted) modelFocus = null;
  });
}
type Advisory = { score: number; verdict: "accept" | "rework" | "unsure" | null; reasonKey: string | null };

/** The advisor's line: its verdict and score, then why, in the user's language. */
function advisoryText(advisory: Advisory | null): string {
  if (!advisory) return t("task.adviceUnavailable");
  const reason = advisory.reasonKey ? t(`task.reason.${advisory.reasonKey}`) : "";
  const pct = Math.round((advisory.score ?? 0) * 100);
  if (!reason || reason === `task.reason.${advisory.reasonKey}`) {
    return t("task.adviceResult", { pct, reason: advisory.verdict ? t(`task.verdict.${advisory.verdict}`) : "" });
  }
  return t("task.adviceResult", { pct, reason });
}
const advisories = new Map<string, Advisory | null>();

/** Chambers already seen: only the first draw plays the dig burst. */
const dugChambers = new Set<string>();

/** Screenshots already fetched, keyed by absolute path. A shot is immutable. */
const shotCache = new Map<string, { src: string | null; failed: boolean }>();
const shotPending = new Set<string>();

let mounted = false;
let locale = "en";
let t: Translator = makeTranslator(locale);
let directory: string | null = null;
let snapshot: ColonySnapshot | null = null;
let phase: "loading" | "starting" | "ready" | "error" = "loading";
let errorText = "";
let tab: Tab = "overview";
/** Composer state lives here: kit fields are controlled, not read from the DOM. */
let composerTarget = "board";
let composerDraft = "";
let tabsHandle: ReturnType<typeof mountTabs> | null = null;
let busy = false;
let refreshing = false;
let refreshAgain = false;
let startingSince = 0;
/** True when the plugin is registered but not loaded, which no poll fixes. */
let pluginInactive = false;
/**
 * How long a start may take before the panel says it is waiting. The service is
 * local and answers in about a millisecond, so anything shorter is a frame, not
 * a wait: a message for it is noise on every open of the panel.
 */
const SLOW_START_MS = 700;
let focusComposer = false;
let pendingRetire: string | null = null;
let pendingFinish = false;

let graphMode: GraphMode = "nest";
let replayCount: number | null = null;
let replayPlaying = false;
let replayTimer: ReturnType<typeof setTimeout> | null = null;
let pacing: Pacing = "even";
let speed = 1;
let hideInactive = true;
let expandAll = false;
/** The kit switch handles; the kit keeps its own checked state and must be told. */
let hideInactiveHandle: CheckboxHandle | null = null;
let expandAllHandle: CheckboxHandle | null = null;
let graphZoom = 1;
let graphPanX = 0;
let graphPanY = 0;
let graphWorldWidth = 0;
let graphWorldHeight = 0;
let graphLayoutWidth = 0;
let graphFitPending = true;
/** Stage width the current zoom and pan were computed for; 0 before the first fit. */
let graphFitWidth = 0;
/** The graph takes the whole panel, because the iframe cannot go fullscreen. */
let graphFocused = false;
let graphDetail: string | null = null;
let graphExportBusy = false;
let graphExportProgress = 0;
let graphResizeObserver: ResizeObserver | null = null;
let boardQuery = "";
/** How many posts the board last drew, so following the tail is deliberate. */
let lastBoardLength = -1;
let membersQuery = "";
let catalog: ModelEntry[] = [];
let catalogLoaded = false;
let modelsDraft: ColonyModels = { queen: null, worker: null, rotation: [] };
let modelsDirty = false;
let modelsOpen = false;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & {
    class?: string;
    dataset?: Record<string, string>;
    attrs?: Record<string, string>;
  } = {},
  ...children: Array<Node | string | null | undefined>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { class: className, dataset, attrs, ...rest } = props as Record<string, unknown>;
  if (className) node.className = String(className);
  if (dataset) for (const [key, value] of Object.entries(dataset)) node.dataset[key] = value;
  if (attrs) for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined || value === null) continue;
    if (key === "textContent") node.textContent = String(value);
    else if (key in node) (node as unknown as Record<string, unknown>)[key] = value;
    else node.setAttribute(key, String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

function svgIcon(status: "todo" | "doing" | "done" | "blocked"): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", "plan-icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-status", status);
  const circle = document.createElementNS(ns, "circle");
  circle.setAttribute("cx", "8");
  circle.setAttribute("cy", "8");
  circle.setAttribute("r", "5.6");
  circle.setAttribute("fill", "none");
  circle.setAttribute("stroke", "currentColor");
  circle.setAttribute("stroke-width", "1.5");
  if (status === "todo") {
    svg.append(circle);
    return svg;
  }
  if (status === "done") {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M3.4 8.3 6.5 11.4 12.6 4.9");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.9");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }
  if (status === "doing") {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M8 2.4a5.6 5.6 0 0 1 0 11.2Z");
    path.setAttribute("fill", "currentColor");
    svg.append(circle, path);
    return svg;
  }
  const stem = document.createElementNS(ns, "path");
  stem.setAttribute("d", "M8 4.2v5.1");
  stem.setAttribute("stroke", "currentColor");
  stem.setAttribute("stroke-width", "1.8");
  stem.setAttribute("stroke-linecap", "round");
  const dot = document.createElementNS(ns, "circle");
  dot.setAttribute("cx", "8");
  dot.setAttribute("cy", "11.9");
  dot.setAttribute("r", "1.05");
  dot.setAttribute("fill", "currentColor");
  svg.append(stem, dot);
  return svg;
}

function postAvatar(post: Post): HTMLElement {
  if (post.from === "queen") return queenSprite("xs");
  if (post.from === "panel" || post.from === "system") return antMark(20, "ant-mark post-ant");
  const member = snapshot?.members[post.from];
  if (member) return memberSprite(member, "xs");
  return antMark(20, "ant-mark post-ant");
}

/**
 * The colour of the author, named the way the sprites name it.
 *
 * The queen leads in gold, a worker takes the colour it was given, and the panel
 * and the system speak in the neutral tone: they have no sprite, so inventing a
 * colour for them would read as a member.
 */
function trailColor(post: Post): "gold" | SpriteColor | "neutral" {
  if (post.from === "panel" || post.from === "system") return "neutral";
  if (post.from === "queen") return "gold";
  const member = snapshot?.members[post.from];
  return member ? spriteColor(member) : "neutral";
}

function fromLabel(post: Post): string {
  if (post.from === "panel") return t("post.from.you");
  if (post.from === "queen") return t("post.from.queen");
  if (post.from === "system") return t("post.from.system");
  return `@${post.from}`;
}

function roleLabel(role: Member["role"]): string {
  return t(`members.role.${role}`);
}

function statusLabel(member: Member): string {
  return t(`member.status.${member.status}`);
}

function statusTone(status: string): string {
  if (status === "working" || status === "starting") return "info";
  if (status === "waiting") return "warning";
  if (status === "failed") return "error";
  if (status === "retired" || status === "stopped") return "muted";
  return "success";
}

function relativeTime(ts: number): string {
  if (!ts) return "";
  const seconds = Math.round((ts - Date.now()) / 1000);
  let formatter = rtfCache.get(locale);
  if (!formatter) {
    formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
    rtfCache.set(locale, formatter);
  }
  if (Math.abs(seconds) < 60) return formatter.format(seconds, "second");
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return formatter.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return formatter.format(hours, "hour");
  return formatter.format(Math.round(hours / 24), "day");
}

function fullTime(ts: number): string {
  return new Date(ts).toLocaleString(locale);
}

function appendRich(container: HTMLElement, text: string): void {
  const parts = text.split(/(@[a-z][a-z0-9-]*)/gi);
  for (const part of parts) {
    if (!part) continue;
    if (/^@[a-z]/i.test(part)) {
      container.append(el("span", { class: "mention", textContent: part }));
    } else {
      container.append(document.createTextNode(part));
    }
  }
}

function friendlyError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === "HOST_TIMEOUT") return t("error.hostTimeout");
  if (code === "NO_SERVICE" || code === "NO_BRIDGE") return t("error.noService");
  if (code === "NOT_GRANTED") return t("error.notGranted");
  if (code === "HOST_UNAVAILABLE") return t("error.hostUnavailable");
  if (code === "SERVICE_FAILED" || code === "REQUEST_FAILED") return t("error.serviceFailed");

  const message = String((error as Error)?.message ?? error ?? "");
  // The colony refuses to close while tasks are open. The plugin answers with
  // `cap_reached: N task(s) still open (...)` as the message, not as a code, so
  // the text is what carries the count.
  if (code === "cap_reached" || message.startsWith("cap_reached:")) {
    const count = Number((message.match(/cap_reached:\s*(\d+)/) ?? [])[1] ?? 0);
    return count > 0 ? t("error.tasksOpen", { n: count }) : t("error.tasksOpenUnknown");
  }
  // The plugin refuses to rejoin a closed colony. The panel's own button starts
  // the new run with a reset; saying so is better than the plugin's wording.
  if (code === "colony_closed" || message.startsWith("colony_closed:")) {
    return t("error.colonyClosed");
  }
  return t("error.generic", { message });
}

async function rpc<T = unknown>(
  method: "GET" | "POST",
  path: string,
  options: { query?: Record<string, string>; body?: unknown } = {},
): Promise<T> {
  // A host that never answers used to freeze the frame forever: the skeleton
  // stayed, nothing was clickable and no timer ever repainted. Race the call
  // against our own clock so this promise ALWAYS settles and the phase moves.
  const call = host.serviceRequest({
    method,
    path,
    ...(options.query ? { query: options.query } : {}),
    ...(options.body !== undefined
      ? { body: typeof options.body === "string" ? options.body : JSON.stringify(options.body) }
      : {}),
  });
  const response = await Promise.race([
    call,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(Object.assign(new Error("service request timed out"), { code: "HOST_TIMEOUT" })), 12_000),
    ),
  ]);
  const parsed = parseServiceBody(response.body);
  if (parsed !== null && response.status >= 500) {
    // The service itself failed. The body still names the reason, so it is
    // thrown with the code that says "the extension broke" rather than
    // "the colony refused", which a reader acts on differently.
    const message = (parsed as { error?: string })?.error ?? `HTTP ${response.status}`;
    throw Object.assign(new Error(message), { code: "SERVICE_FAILED" });
  }
  if (parsed === null && (response.body === undefined || String(response.body ?? "").trim() === "")) {
    // An empty answer is the service being restarted, not a colony with no
    // state: say so, with a code the caller already knows how to explain.
    throw Object.assign(new Error(`empty answer from the colony service (HTTP ${response.status})`), {
      code: response.status >= 400 ? "SERVICE_FAILED" : "NO_SERVICE",
    });
  }
  return parsed as T;
}

async function command<T = unknown>(op: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await rpc<{ ok?: boolean; result?: T; error?: string; code?: string }>("POST", "/command", {
    body: { directory, op, args },
  });
  if (!result || result.ok !== true) {
    const failure = new Error(result?.error || `Colony command failed: ${op}`);
    if (result?.code) (failure as Error & { code?: string }).code = result.code;
    throw failure;
  }
  return result.result as T;
}

/**
 * Polling that survives a cold start without hammering a project that has no
 * colony. The host spawns the service on the first request, so the first
 * seconds often answer "starting": retry fast, then back off, and settle at a
 * minute once the frame holds data.
 */
let emptyPolls = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let pollStopped = false;

function schedulePoll(delayMs?: number): void {
  if (pollStopped) return;
  if (pollTimer) clearTimeout(pollTimer);
  // A colony that is working costs money every second, and the overview shows
  // that number. Polling it once a minute made the figure read as frozen, and
  // "frozen at the first paint" is exactly how it was reported from a remote
  // host. The repaint guard keeps a tick that changes nothing cheap, so the
  // shorter interval costs a request and no drawing.
  const busy = Boolean(snapshot && (snapshot.counts.active > 0 || snapshot.counts.waiting > 0));
  const delay = delayMs ?? (snapshot
    ? busy ? 5_000 : 60_000
    : Math.min(2_000 * 2 ** Math.min(emptyPolls, 3), 15_000));
  pollTimer = setTimeout(() => {
    pollTimer = null;
    void refresh();
  }, delay);
}

/** True once a start has outlived `SLOW_START_MS`; repaints when that happens. */
let slowStartElapsed = false;
let slowStartTimer: ReturnType<typeof setTimeout> | null = null;

function armSlowStart(): void {
  // Repaint only if the wait is still real when the timer fires: a service that
  // answered in a millisecond leaves the body untouched.
  if (slowStartElapsed || slowStartTimer) return;
  slowStartTimer = setTimeout(() => {
    slowStartTimer = null;
    if (phase !== "loading" && phase !== "starting") return;
    slowStartElapsed = true;
    render();
  }, SLOW_START_MS);
}

function clearSlowStart(): void {
  if (slowStartTimer) clearTimeout(slowStartTimer);
  slowStartTimer = null;
  slowStartElapsed = false;
}

async function refresh(): Promise<void> {
  if (refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = true;
  try {
    // Two questions at once: this project's colony, and any other colony the
    // host can see, so a worktree or a sandbox is not silently invisible.
    const [data, others] = await Promise.all([
      rpc<{ status: string; state?: ColonySnapshot | null; code?: string }>("GET", "/state", {
        query: directory ? { directory } : undefined,
      }),
      rpc<{ status: string; colonies?: typeof otherColonies }>("GET", "/colonies", {
        query: directory ? { directory } : undefined,
      }).catch(() => ({ status: "ok", colonies: [] })),
    ]);
    const questions = await rpc<{ status: string; questions?: PendingQuestion[] }>("GET", "/questions", {
      // The service answers every project; without this it returns every
      // project's questions, and this panel would offer to answer a form from
      // a worker it cannot even show.
      query: directory ? { directory } : undefined,
    }).catch(() => ({
      status: "ok",
      questions: [],
    }));
    pendingQuestions = questions.questions ?? [];
    const decision = await rpc<DecisionStatus & { status?: string }>("GET", "/decision").catch((): DecisionStatus => ({}));
    decisionStatus = decision;
    decisionConfigured = Boolean(decision.usable ?? decision.configured);
    const savedSettings = await rpc<{ status: string; enabled?: boolean }>("GET", "/settings").catch(() => null);
    if (savedSettings) {
      // There is no draft to protect any more: the switch saves on change and
      // this is the state the service confirmed.
      decisionEnabled = Boolean(savedSettings.enabled);
    }
    const mine = data.state?.projectID;
    // "Running elsewhere" lists colonies that are still running. A closed run
    // is history: measured in a fresh host with one project open, the section
    // showed two finished colonies from folders the user had never opened.
    otherColonies = (others.colonies ?? []).filter(
      (colony) => !colony.current && colony.projectID !== mine && colony.status !== "done",
    );
    if (data.status === "starting" || !data.state) {
      // No bridge reached us. That is either a service still waking up (retry
      // quietly) or this project having no colony yet (say so at once, with
      // the action, instead of ten seconds of dead skeleton).
      // Never park in "starting". The poll tells us there is no state yet; the
      // panel must still become interactive at once, and it used to depend on
      // the next poll to leave "starting", which left every control disabled.
      if (!startingSince) startingSince = Date.now();
      phase = "ready";
      snapshot = null;
      // A plugin that is not loaded is not a start in progress: the docs say
      // when OpenChamber did not launch the OpenCode it talks to, the managed
      // plugin never arrives. Saying "try again in a moment" forever is a lie.
      pluginInactive = data.code === "PLUGIN_INACTIVE";
      errorText = "";
      clearSlowStart();
      render();
      return;
    }
    startingSince = 0;
    pluginInactive = false;
    clearSlowStart();
    applySnapshot(data.state);
    phase = "ready";
    errorText = "";
    // Only repaint on a real change; the poll must be invisible.
    //
    // The comparison is against what the last paint showed, not against a
    // signature taken here: `pendingQuestions` is assigned above, so a signature
    // computed after the read is identical on both sides and a changed question
    // list never repaints. Measured: answering a question left its row on screen.
    const after = snapshotSignature(snapshot);
    // The signature covers the colony in this project; a change in the list of
    // running colonies elsewhere has to be noticed separately. It used to
    // compare against the unfiltered list, so two closed colonies kept saying
    // "changed" and the panel repainted on every poll.
    const coloniesChanged = otherColonies.length !== lastOtherColonies;
    // The first answer always paints. Its signature for "no colony" is the same
    // string the panel starts with, so comparing alone left the body empty on a
    // project with no colony yet: measured in a clean 2.8.3 host, the header
    // said "No colony yet" and the body stayed blank.
    if (!paintedOnce || after !== lastPaintedSignature || coloniesChanged) render();
  } catch (error) {
    phase = "error";
    errorText =
      friendlyError(error);
    render();
  } finally {
    refreshing = false;
    emptyPolls = snapshot ? 0 : emptyPolls + 1;
    schedulePoll();
    if (refreshAgain) {
      refreshAgain = false;
      void refresh();
    }
  }
}

/**
 * What the panel shows, as one cheap string.
 *
 * A ten-second poll that rebuilds the whole DOM makes the board look like it
 * reloads and throws away scroll, focus and open states. Repaint only when
 * something the eye can see has actually moved.
 */
/**
 * What the panel is showing, as one string, to decide whether a read changed
 * anything worth a repaint.
 *
 * The pending questions are part of it. They are not in the colony state: a
 * question lives in the host and this list, so answering one changed nothing in
 * this signature and the panel kept the answered question on screen until
 * something else happened. Measured: the answer was sent and recorded, and the
 * row stayed.
 */
function snapshotSignature(state: ColonySnapshot | null): string {
  return signatureOf(state, pendingQuestions, phase, errorText, Boolean(startingSince));
}

function applySnapshot(next: ColonySnapshot): void {
  if (next.models && !modelsDirty) modelsDraft = next.models;
  if (!next.id) {
    snapshot = null;
    return;
  }
  if (snapshot && snapshot.id === next.id && next.board.length < snapshot.board.length) {
    const bySeq = new Map(snapshot.board.map((post) => [post.seq, post]));
    for (const post of next.board) bySeq.set(post.seq, post);
    next = { ...next, board: [...bySeq.values()].sort((a, b) => a.seq - b.seq) };
  }
  snapshot = next;
}


/**
 * The kit's button, with the delegated data-* attributes and the custom
 * classes on the node itself: the click routing and the existing CSS keep
 * working unchanged. Extra children (sprites, icons) ride after the label.
 */
function kitButton(
  label: string,
  opts: {
    variant?: ButtonVariant;
    size?: ButtonSize;
    disabled?: boolean;
    dataset?: Record<string, string>;
    id?: string;
    class?: string;
    ariaLabel?: string;
    pressed?: boolean;
    title?: string;
    children?: Array<Node | string>;
    onClick?: () => void;
  } = {},
): HTMLButtonElement {
  const mount = el("span");
  mountButton(mount, {
    label,
    variant: opts.variant ?? "default",
    size: opts.size ?? "default",
    disabled: opts.disabled,
    onClick: opts.onClick ?? (() => {}),
  });
  const node = mount.firstElementChild as HTMLButtonElement;
  // `mountButton` always builds its own label span. With children, that span is
  // an empty first cell in a flex row: it pushes the real content off-centre
  // and lets a long line escape its own button (the "running elsewhere" row
  // painted its text outside the frame). Drop it when the caller supplies the
  // content itself, so the button's children are the layout.
  const builtLabel = node.querySelector(":scope > span");
  if (builtLabel && (opts.children?.length ?? 0) > 0 && label === "") {
    builtLabel.remove();
  }
  for (const [key, value] of Object.entries(opts.dataset ?? {})) node.dataset[key] = value;
  if (opts.id) node.id = opts.id;
  if (opts.class) node.classList.add(...opts.class.split(" ").filter(Boolean));
  if (opts.ariaLabel) node.setAttribute("aria-label", opts.ariaLabel);
  if (opts.pressed !== undefined) node.setAttribute("aria-pressed", String(opts.pressed));
  for (const child of opts.children ?? []) node.append(child);
  // A native title, which is what `attachHint` sets. It is a supplementary
  // hint for a pointer, not the only path to anything: every explanation a
  // finger needs lives in `infoTip`, which is a real button.
  if (opts.title) attachHint(node, opts.title);
  return node;
}

function setLocale(next: string | null | undefined): void {
  const normalized = String(next || "en").trim() || "en";
  const changed = normalized !== locale;
  locale = normalized;
  t = makeTranslator(locale);
  document.documentElement.lang = locale.split("-")[0] || "en";
  document.documentElement.dataset.locale = locale;
  // Arabic and Hebrew mirror the whole panel, like the host does.
  document.documentElement.dir = isRTL(locale) ? "rtl" : "ltr";
  if (changed && mounted) {
    render();
  }
}

async function ensureCatalog(): Promise<void> {
  if (catalogLoaded) return;
  catalogLoaded = true;
  try {
    const data = await rpc<{ ok?: boolean; models?: unknown; saved?: unknown }>("GET", "/catalog", {
      query: directory ? { directory } : undefined,
    });
    if (data?.ok) {
      catalog = catalogFrom({ data: data.models });
      if (data.saved && !modelsDirty) modelsDraft = normalizeDraft(data.saved);
    }
  } catch {
    // The catalog is optional: the advanced field still accepts a ref.
  }
  // Without a colony there is no bridge and no `saved`: read the project file
  // so Settings shows the choice that will be used on start.
  if (!snapshot && !modelsDirty && catalog.length > 0) {
    const saved = await rpc<{ status: string; models?: unknown; language?: string }>("GET", "/models", {
      query: directory ? { directory } : undefined,
    }).catch(() => null);
    if (saved?.language) colonyLanguage = normalizeLanguage(saved.language);
    const models = (saved?.models ?? null) as { queen?: string; worker?: string; rotation?: string[] } | null;
    if (models) {
      modelsDraft = {
        queen: parseModelRef(models.queen),
        worker: parseModelRef(models.worker),
        rotation: (models.rotation ?? []).map((item) => parseModelRef(item)).filter((item): item is ModelRef => Boolean(item)),
      };
    }
  }
  if (mounted) render();
}

function normalizeDraft(raw: unknown): ColonyModels {
  const record = (raw ?? {}) as Record<string, unknown>;
  const rotation = Array.isArray(record.rotation)
    ? record.rotation.map((item) => parseModelRef(formatModelRef(item as ModelRef))).filter((item): item is ModelRef => Boolean(item))
    : [];
  return {
    queen: parseModelRef(formatModelRef(record.queen as ModelRef | null)),
    worker: parseModelRef(formatModelRef(record.worker as ModelRef | null)),
    rotation,
  };
}

async function saveModels(): Promise<void> {
  await run(async () => {
    const payload = {
      queen: modelsDraft.queen ? formatModelRef(modelsDraft.queen) : null,
      worker: modelsDraft.worker ? formatModelRef(modelsDraft.worker) : null,
      rotation: modelsDraft.rotation.map((item) => formatModelRef(item)),
    };
    if (snapshot) {
      // A colony is open: the plugin applies the change to the live sessions.
      await command("setModels", payload);
    } else {
      // No colony yet (or none in this project): write the same project file
      // the plugin reads on start, so the choice is not lost.
      await rpc("POST", "/models", {
        query: directory ? { directory } : undefined,
        body: payload,
      });
    }
    modelsDirty = false;
    await refresh();
    toast("success", t("models.saved"));
  });
}

function loadGraphPrefs(): void {
  try {
    const raw = localStorage.getItem("colony.graph.v1");
    if (!raw) return;
    const saved = JSON.parse(raw) as Partial<{
      mode: GraphMode;
      pacing: Pacing;
      speed: number;
      hideInactive: boolean;
      expandAll: boolean;
    }>;
    if (saved.mode === "nest" || saved.mode === "mentions") graphMode = saved.mode;
    if (saved.pacing === "even" || saved.pacing === "real") pacing = saved.pacing;
    if (saved.speed === 1 || saved.speed === 2 || saved.speed === 4) speed = saved.speed;
    if (typeof saved.hideInactive === "boolean") hideInactive = saved.hideInactive;
    if (typeof saved.expandAll === "boolean") expandAll = saved.expandAll;
  } catch {
    // A stale or private-mode preference is ignored.
  }
}

function saveGraphPrefs(): void {
  try {
    localStorage.setItem(
      "colony.graph.v1",
      JSON.stringify({ mode: graphMode, pacing, speed, hideInactive, expandAll }),
    );
  } catch {
    // Storage can be unavailable in private mode; the graph still works.
  }
}

/**
 * The host's own look, injected first so this panel's rules can refine it.
 * Hand-rolling these components is how a guest stops matching the app.
 */
function applyNativeLook(): void {
  if (root.querySelector("#guest-ui-look")) return;
  const style = document.createElement("style");
  style.id = "guest-ui-look";
  style.textContent = GUEST_UI_LOOK_CSS;
  document.head.append(style);
}

function shell(): void {
  applyNativeLook();
  const header = el("header", { class: "header" });
  header.append(
    el(
      "div",
      { class: "brand" },
      antMark(20, "brand-mark"),
      el(
        "div",
        { class: "brand-copy" },
        el("h1", { class: "brand-title", textContent: t("brand.title") }),
        el("div", { id: "subtitle", class: "brand-sub", textContent: t("brand.project") }),
      ),
    ),
    el(
      "div",
      { class: "header-actions" },
      el("span", { id: "status-pill", class: "pill" }),
      el("span", { id: "counts", class: "counts" }),
      // A colony starts in the chat; the panel never spawns sessions. The only
      // action here is to reach the conversation that runs it.
      kitButton(t("actions.openQueen"), { variant: "secondary", id: "btn-queen" }),
    ),
  );

  // The host's own tab strip: labels and counts come from the same kit the
  // rest of the app uses, instead of a hand-rolled tablist.
  const tabs = el("nav", { class: "tabs", attrs: { "aria-label": t("brand.title") } });
  tabsHandle = mountTabs(tabs, {
    items: tabItems(),
    activeId: tab,
    onChange: (id) => {
      const next = id as Tab;
      if (tab === "graph" && next !== "graph") {
        stopReplay();
        // Leaving the graph leaves focus with it. Without this, a focus set in
        // Graph kept `body.graph-focused` on after switching to another tab,
        // and that class hides the header and the tabs: the panel showed a
        // tab it could not leave.
        if (graphFocused) {
          graphFocused = false;
          document.body.classList.remove("graph-focused");
        }
      }
      tab = next;
      // The kit reports the tab and keeps its own active one until told.
      tabsHandle?.update({ activeId: tab });
      if (tab === "overview") void ensureCatalog();
      render();
    },
    // No `trackBackground`: that option turns the strip into a raised
    // segmented control (a filled track and a boxed active tab). The native
    // Swarm pane is plain text with an underline, and the kit's own rule for
    // it outranks ours, so the state is chosen here instead of overridden.
    trackBackground: false,
  });

  const banner = el("div", { id: "banner", class: "banner", hidden: true, attrs: { role: "alert" } });
  const view = el("main", { id: "view", class: "view", attrs: { role: "tabpanel" } });
  const composer = el("footer", { id: "composer", class: "composer", hidden: true });


  root.append(header, tabs, banner, view, composer);
  bindShell();
}


function bindShell(): void {
  // An element with role="button" must answer Enter and Space, or a screen
  // reader announces a control that does nothing. The member rows carry the
  // role and were click-only. The key press is turned into the same click the
  // mouse produces, so there is one behaviour to maintain.
  root.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    // A real button, a link or a field handles its own keys.
    if (target.closest("button, a, input, textarea, select, [contenteditable]")) return;
    const role = target.closest<HTMLElement>('[role="button"]');
    if (!role) return;
    event.preventDefault();
    role.click();
  });

  // Capture phase: popover anchors intercept clicks on touch, so the routed
  // action has to run before them. Hover previews are unaffected.
  root.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const graphNode = target.closest<HTMLElement>("[data-graph-node]");
    if (graphNode?.dataset.graphNode) {
      graphDetail = graphDetail === graphNode.dataset.graphNode ? null : graphNode.dataset.graphNode;
      paintGraphDetail();
      return;
    }
    const graphAction = target.closest<HTMLElement>("[data-graph-action]");
    if (graphAction?.dataset.graphAction === "graph-focus") {
      graphFocused = !graphFocused;
      render();
      return;
    }
    if (graphAction?.dataset.graphAction) {
      const action = graphAction.dataset.graphAction;
      if (action === "graph-mode" && graphAction.dataset.mode) setGraphMode(graphAction.dataset.mode as GraphMode);
      else if (action === "replay-start") {
        stopReplay();
        replayCount = 0;
        paintGraph();
      } else if (action === "replay-prev") stepReplay(-1);
      else if (action === "replay-next") stepReplay(1);
      else if (action === "replay-toggle") toggleReplay();
      else if (action === "replay-live") {
        stopReplay();
        replayCount = null;
        paintGraph();
      } else if (action === "graph-zoom-in") zoomGraphCenter(1.2);
      else if (action === "graph-zoom-out") zoomGraphCenter(1 / 1.2);
      else if (action === "graph-fit") fitGraphStage();
      else if (action === "graph-close-detail") {
        graphDetail = null;
        paintGraphDetail();
      } else if (action === "export-gif") void exportGraph();
      return;
    }
    const action = target.closest<HTMLElement>("[data-action]");
    if (!action) return;
    const kind = action.dataset.action;
    if (kind === "expand-post") {
      const post = action.closest<HTMLElement>(".post");
      const text = post?.querySelector<HTMLElement>(".post-text");
      if (text) {
        text.classList.remove("is-clamped");
        action.remove();
      }
      return;
    }
    if (kind === "open" && action.dataset.session) {
      // A session can be gone by the time its row is clicked. The host answers
      // NOT_FOUND, and an unhandled rejection leaves the click looking ignored.
      void host.openSession(action.dataset.session).catch(() => {
        toast("error", t("error.sessionGone"));
      });
      return;
    }
    if (kind === "show-shot" && action.dataset.path) {
      void loadShot(action.dataset.path).then(() => openShotViewer(action.dataset.path!));
      return;
    }
    if (kind === "open-shot" && action.dataset.path) {
      // A full-size look without leaving the panel: the same data URL, in a
      // dialog, so the CSP never has to allow a file:// or http:// URL.
      openShotViewer(action.dataset.path);
      return;
    }
    if (kind === "toggle-models") {
      modelsOpen = !modelsOpen;
      render();
      return;
    }
    if (kind === "raw-file" && action.dataset.rawFile) {
      rawFile = action.dataset.rawFile as "members" | "board" | "plan";
      render();
      return;
    }
    if (kind === "gif-close") {
      closeGifModal();
      return;
    }
    if (kind === "raw-copy") {
      const state = snapshot;
      const payload = rawPayload(state, rawFile);
      // The host refuses anything past `GUEST_CLIPBOARD_TEXT_MAX`, so a long
      // board would copy nothing and still claim it had. The view already
      // shows the size; the copy says when it had to cut.
      const copy = clipboardBody(payload.body, GUEST_CLIPBOARD_TEXT_MAX);
      void host.writeClipboard(copy.body).then(
        () => toast("success", copy.clipped ? t("raw.copiedClipped", { max: GUEST_CLIPBOARD_TEXT_MAX }) : t("raw.copied")),
        () => toast("error", t("raw.copyFailed")),
      );
      return;
    }
    if (kind === "save-models") {
      void saveModels();
      return;
    }
    if (kind === "reset-models") {
      modelsDraft = snapshot?.models ?? { queen: null, worker: null, rotation: [] };
      modelsDirty = false;
      render();
      return;
    }
    if (kind === "rotation-add") {
      const select = root.querySelector<HTMLSelectElement>("[data-rotation-add]");
      const model = parseModelRef(select?.value ?? "");
      if (model && !modelsDraft.rotation.some((item) => sameModel(item, model))) {
        modelsDraft = { ...modelsDraft, rotation: [...modelsDraft.rotation, model] };
        modelsDirty = true;
        render();
      }
      return;
    }
    if (kind === "rotation-remove" && action.dataset.index) {
      const index = Number(action.dataset.index);
      modelsDraft = { ...modelsDraft, rotation: modelsDraft.rotation.filter((_, item) => item !== index) };
      modelsDirty = true;
      render();
      return;
    }
    if (kind === "accept-advised") {
      // Read the rule at the moment of the click, not at paint time: a report
      // that arrived (or was un-advised) since then must not be swept in.
      const covered = (snapshot?.tasks ?? [])
        .filter((task) => task.status === "review" && task.report && advisories.get(task.id)?.verdict === "accept")
        .map((task) => task.id);
      if (covered.length === 0) return;
      void run(async () => {
        for (const taskID of covered) {
          await command("review", {
            taskID,
            decision: "accept",
            sessionID: snapshot?.queen?.sessionID ?? "",
          });
        }
        await refresh();
        toast("success", t("toast.acceptedAll", { n: covered.length }));
      });
      return;
    }
    if (kind === "toggle-queue-text" && action.dataset.key) {
      const key = action.dataset.key;
      if (expanded.has(key)) expanded.delete(key);
      else expanded.add(key);
      render();
      return;
    }
    if (kind === "review-task" && action.dataset.task && action.dataset.decision) {
      void reviewTask(action.dataset.task, action.dataset.decision === "rework" ? "rework" : "accept");
      return;
    }
    if (kind === "unretire" && action.dataset.member) {
      const name = action.dataset.member;
      void run(async () => {
        const result = await command<{ restored: string[]; lost: string[] }>("unretire", { member: name });
        await refresh();
        // Say what came back and what could not: an undo that claims everything
        // returns is the same lie as a state that hides its cause.
        const restored = result.restored.length > 0;
        toast(
          restored ? "success" : "error",
          restored
            ? result.lost.length > 0
              ? t("toast.unretiredPartial", { name, lost: result.lost.join(", ") })
              : t("toast.unretired", { name })
            : t("toast.unretireFailed", { name }),
        );
      });
      return;
    }
    if (kind === "retire" && action.dataset.member) {
      const name = action.dataset.member;
      if (pendingRetire !== name) {
        pendingRetire = name;
        render();
        return;
      }
      pendingRetire = null;
      void run(async () => {
        await command("retire", { member: name });
        await refresh();
        toast("success", t("toast.retired", { name }));
      });
      return;
    }
    if (kind === "cancel-retire") {
      pendingRetire = null;
      render();
      return;
    }
    if (kind === "toggle-model-picker" && action.dataset.role) {
      const role = action.dataset.role === "queen" ? "queen" : "worker";
      if (modelEditing.has(role)) modelEditing.delete(role);
      else modelEditing.add(role);
      render();
      return;
    }
    if (kind === "check-decision") {
      // A real call, so the page answers "does it work" rather than "is a key
      // stored". The button exists for exactly that difference.
      void (async () => {
        const status = await rpc<DecisionStatus & { status?: string }>("GET", "/decision").catch((): DecisionStatus => ({}));
        decisionStatus = status;
        decisionConfigured = Boolean(status.usable ?? status.configured);
        render();
        toast(
          status.usable ? "success" : "error",
          status.usable
            ? t("settings.statusReady", { model: status.model || t("settings.statusModelUnknown") })
            : t("settings.statusFailed", { error: status.error || t("settings.statusNoKey") }),
        );
      })();
      return;
    }
    if (kind === "pick-language" && action.dataset.language) {
      // One choice, saved where the plugin reads it, so a clone starts in the
      // same language. Nothing is sent to a model here.
      void (async () => {
        colonyLanguage = normalizeLanguage(action.dataset.language);
        const payload = await rpc<{ ok?: boolean }>("POST", "/language", {
          query: directory ? { directory } : undefined,
          body: { language: colonyLanguage },
        }).catch(() => null);
        if (!payload?.ok) {
          toast("error", t("language.failed"));
        }
        render();
      })();
      return;
    }
    if (kind === "clear-settings") {
      void saveDecisionSwitch(false);
      return;
    }
    if (kind === "advise-task" && action.dataset.task) {
      void adviseTask(action.dataset.task);
      return;
    }
    if (kind === "answer-question" && action.dataset.form && action.dataset.field) {
      void answerQuestion(action.dataset.form, { [action.dataset.field]: action.dataset.value ?? "" });
      return;
    }
    if (kind === "submit-question" && action.dataset.form) {
      submitQuestion(action.dataset.form);
      return;
    }
    if (kind === "dismiss-question" && action.dataset.form) {
      void answerQuestion(action.dataset.form, {}, true);
      return;
    }
    if (kind === "open-colony" && action.dataset.directory) {
      // Opening the other project's session is what switches the panel: its
      // directory becomes the current one and the colony appears here.
      void openOtherColony(action.dataset.directory);
      return;
    }
    if (kind === "finish-colony") {
      if (pendingFinish) {
        pendingFinish = false;
        void run(async () => {
          await command("finish", { summary: t("finish.summary"), sessionID: snapshot?.queen?.sessionID ?? "", userInitiated: true });
          await refresh();
          toast("success", t("toast.finished"));
        });
      } else {
        pendingFinish = true;
        render();
      }
      return;
    }
    if (kind === "cancel-finish") {
      pendingFinish = false;
      render();
      return;
    }
    if (kind === "reset-colony") {
      void run(async () => {
        await command("reset", { sessionID: snapshot?.queen?.sessionID ?? "", userInitiated: true });
        pendingFinish = false;
        await refresh();
        toast("success", t("toast.reset"));
      });
      return;
    }
    if (kind === "open-chat") {
      // The plugin only exists after a turn in this project. There is no host
      // call that opens a chat, so this composes the first message and the
      // user sends it — the one thing that makes the bridge appear.
      void host.compose({ text: t("waiting.compose"), mode: "replace" }).catch(() => {
        toast("error", t("waiting.failed"));
      });
      return;
    }
    if (kind === "retry") {
      startingSince = 0;
      // Stay ready: "starting" disables every control, which is what made the
      // panel look frozen and non-clickable.
      phase = "ready";
      errorText = "";
      render();
      void refresh();
      return;
    }
    if (kind === "send") {
      void sendComposer();
      return;
    }
    if (kind === "dismiss-error") {
      errorText = "";
      render();
    }
  }, true);


  root.addEventListener("input", (event) => {
    const target = event.target as HTMLElement;
    if (target.id === "board-search") {
      boardQuery = (target as HTMLInputElement).value;
      filterBoardRows();
      return;
    }
    if (target.id === "members-search") {
      membersQuery = (target as HTMLInputElement).value;
      filterMembers();
      return;
    }
    const advancedRole = ((target as HTMLInputElement).dataset?.modelAdvanced ?? (target as HTMLInputElement).dataset?.modelAdvancedRaw) as
      | "queen"
      | "worker"
      | undefined;
    if (advancedRole) {
      modelsDraft = { ...modelsDraft, [advancedRole]: parseModelRef((target as HTMLInputElement).value) };
      modelsDirty = true;
      return;
    }
    if (target.id === "replay-slider") {
      stopReplay();
      const value = Number((target as HTMLInputElement).value);
      replayCount = value >= replayMax() ? null : value;
      graphFitPending = false;
      paintGraph();
    }
  });

  root.addEventListener("change", (event) => {
    const target = event.target as HTMLElement;
    const modelRole = (target as HTMLSelectElement).dataset?.modelRole as "queen" | "worker" | undefined;
    if (modelRole) {
      const base = parseModelRef((target as HTMLSelectElement).value);
      const previous = modelsDraft[modelRole];
      const keepVariant = previous && base && previous.providerID === base.providerID && previous.modelID === base.modelID ? previous.variant : undefined;
      modelsDraft = { ...modelsDraft, [modelRole]: base ? { ...base, ...(keepVariant ? { variant: keepVariant } : {}) } : null };
      modelsDirty = true;
      render();
      return;
    }
    const effortRole = (target as HTMLSelectElement).dataset?.effortRole as "queen" | "worker" | undefined;
    if (effortRole) {
      const current = modelsDraft[effortRole];
      if (!current) return;
      const variant = (target as HTMLSelectElement).value || undefined;
      modelsDraft = { ...modelsDraft, [effortRole]: { ...current, ...(variant ? { variant } : {}) } };
      if (!variant) delete (modelsDraft[effortRole] as ModelRef).variant;
      modelsDirty = true;
      render();
      return;
    }
  });

  root.addEventListener(
    "wheel",
    (event) => {
      const stage = (event.target as HTMLElement).closest<HTMLElement>("#graph-stage");
      if (!stage) return;
      event.preventDefault();
      zoomGraphAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.12 : 1 / 1.12);
    },
    { passive: false },
  );

  let drag: { pointerID: number; x: number; y: number; panX: number; panY: number; moved: boolean } | null = null;
  root.addEventListener("pointerdown", (event) => {
    const stage = (event.target as HTMLElement).closest<HTMLElement>("#graph-stage");
    if (!stage) return;
    if ((event.target as HTMLElement).closest("button, input, select, a")) return;
    drag = { pointerID: event.pointerId, x: event.clientX, y: event.clientY, panX: graphPanX, panY: graphPanY, moved: false };
    stage.setPointerCapture(event.pointerId);
    stage.classList.add("is-grabbing");
  });
  root.addEventListener("pointermove", (event) => {
    if (!drag || drag.pointerID !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    graphPanX = drag.panX + dx;
    graphPanY = drag.panY + dy;
    applyGraphTransform();
  });
  const endDrag = (event: PointerEvent): void => {
    if (!drag || drag.pointerID !== event.pointerId) return;
    const stage = root.querySelector<HTMLElement>("#graph-stage");
    stage?.classList.remove("is-grabbing");
    drag = null;
  };
  root.addEventListener("pointerup", endDrag);
  root.addEventListener("pointercancel", endDrag);

  root.querySelector("#composer")?.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void sendComposer();
    }
  });

  // One chord beyond the composer's own: answer the pending question.
  //
  // Tab chords were tried and removed. Chrome's own documentation lists
  // Ctrl+1..8 and Cmd+1..8 as "jump to a specific tab", and Cmd+Shift+A as
  // "Search Tabs"; the browser handles them before the page, so preventDefault
  // never runs and the panel looks broken when the whole window switches tab.
  // The tab strip does not need a chord either: the kit's tablist already moves
  // with the arrow keys.
  document.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) return;
    if (event.key !== "Enter") return;
    const question = pendingQuestions[0];
    if (!question) return;
    event.preventDefault();
    submitQuestion(question.formId);
  });
}

/** Accept or send back a report. Shared by the button and the chord. */
async function reviewTask(taskID: string, decision: "accept" | "rework", note?: string): Promise<void> {
  await run(async () => {
    await command("review", {
      taskID,
      decision,
      ...(note ? { note } : {}),
      sessionID: snapshot?.queen?.sessionID ?? "",
    });
    await refresh();
  });
}

/** Answer a pending question with the values its inputs hold. Shared by the
 * button and the chord. */
function submitQuestion(formID: string): void {
  void answerQuestion(formID, draftAnswers(formID));
}

/**
 * What the reader has typed or picked so far for a form. A conditional field
 * depends on an earlier answer, so the check reads the live inputs rather than
 * the fields' own defaults.
 */
function draftAnswers(formID: string): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const slot of root.querySelectorAll<HTMLElement>(`[data-question-input="${formID}"]`)) {
    const input = slot.querySelector<HTMLInputElement>("input");
    if (slot.dataset.field && input) answers[slot.dataset.field] = input.value;
  }
  return answers;
}

async function run(task: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  root.dataset.busy = "true";
  updateBusyState();
  try {
    await task();
  } catch (error) {
    errorText = friendlyError(error);
    render();
  } finally {
    busy = false;
    root.dataset.busy = "false";
    updateBusyState();
  }
}

async function sendComposer(): Promise<void> {
  const text = composerDraft.trim();
  if (!text) return;
  const target = composerTarget;
  await run(async () => {
    if (target === "board") {
      await command("post", { text, from: "panel", wake: true });
    } else {
      await command("message", { to: target === "queen" ? "queen" : target, text });
    }
    composerDraft = "";
    focusComposer = true;
    await refresh();
  });
}

/** Labels and counts for the kit tab strip; rebuilt on every render. */
function tabItems(): Array<{ id: string; label: string; count?: number }> {
  const activeWorkers = snapshot
    ? Object.values(snapshot.members).filter((member) => member.status !== "retired" && member.status !== "stopped").length
    : 0;
  return [
    { id: "overview", label: t("tabs.overview") },
    { id: "board", label: t("tabs.board"), count: snapshot?.board.length ?? 0 },
    { id: "members", label: t("tabs.members"), count: snapshot ? activeWorkers + (snapshot.queen ? 1 : 0) : 0 },
    { id: "graph", label: t("tabs.graph") },
    { id: "raw", label: t("tabs.raw") },
    { id: "settings", label: t("tabs.settings") },
  ];
}

/**
 * Show a toast within the host's limit. `GUEST_TOAST_MAX` is the SDK's own
 * constant, not a copy: a longer message is refused whole, and a toast that
 * never appears while the command succeeded reads as the command failing.
 * The text is clipped on a word boundary so the reason stays readable.
 */
function toast(kind: "info" | "success" | "error", message: string): void {
  void host.toast({ kind, message: toastText(message, GUEST_TOAST_MAX) }).catch(() => undefined);
}

function render(): void {
  if (!root.querySelector("#view")) return;
  try {
    root.dataset.busy = String(busy);
    renderHeader();
    renderBanner();
    renderView();
    renderComposer();
    updateBusyState();
    tabsHandle?.update({ items: tabItems(), activeId: tab });
    keepActiveTabVisible();
    restoreModelFocus();
  } catch (error) {
    // A render that throws used to freeze the last paint forever. The frame
    // stays alive, but a silent catch hides a real defect: the comment here
    // promised "say why" and the block was empty. A panel that stops updating
    // now shows one line, once, instead of looking asleep.
    reportRenderFailure(error);
  }
}

let renderFailureShown = false;

/**
 * Say that the panel could not draw, once per failure streak.
 *
 * A toast per frame would bury the interface when a render throws on every
 * tick; one line when it starts failing is enough to tell the user this is a
 * bug and not an empty colony.
 */
function reportRenderFailure(error: unknown): void {
  console.error("[colony] the panel could not draw", error);
  if (renderFailureShown) return;
  renderFailureShown = true;
  const message = error instanceof Error ? error.message : String(error);
  toast("error", t("error.renderFailed", { message: message.slice(0, 120) }));
  setTimeout(() => {
    renderFailureShown = false;
  }, 30_000);
}

/**
 * Bring the active tab into view.
 *
 * The strip scrolls sideways on a narrow panel, and the selected tab can sit
 * past the right edge: at 380px the strip is 342 wide and its content 423, so
 * choosing Settings leaves the tab you are on invisible. `scrollIntoView` with
 * `inline: "nearest"` moves the strip only when it has to.
 */
function keepActiveTabVisible(): void {
  const active = root.querySelector<HTMLElement>(".oc-sdk-tab[aria-selected=\"true\"]");
  if (!active) return;
  const strip = active.parentElement;
  if (!strip || strip.scrollWidth <= strip.clientWidth) return;
  const tab = active.getBoundingClientRect();
  const box = strip.getBoundingClientRect();
  if (tab.left >= box.left && tab.right <= box.right) return;
  active.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function updateBusyState(): void {
  const queen = root.querySelector<HTMLButtonElement>("#btn-queen");
  if (queen) queen.disabled = !snapshot?.queen || busy;
  const send = root.querySelector<HTMLButtonElement>("#composer [data-action=send]");
  if (send) send.disabled = busy;
  for (const retire of root.querySelectorAll<HTMLButtonElement>("[data-action=retire]")) retire.disabled = busy;
  const view = root.querySelector<HTMLElement>("#view");
  if (view) view.setAttribute("aria-busy", String(busy));
}

function renderHeader(): void {
  const subtitle = root.querySelector<HTMLElement>("#subtitle");
  if (subtitle) {
    if (!snapshot) {
      // Same rule as the body: "starting" is for a wait that exists. Below the
      // threshold the header keeps the brand line rather than announcing a
      // start that is already over.
      const pending = phase === "starting" || phase === "loading";
      subtitle.textContent = pluginInactive
        ? t("status.pluginInactive")
        : phase === "error"
          ? t("status.error")
          : pending && slowStartElapsed
            ? t("status.starting")
            : t("brand.noColony");
    } else if (snapshot.plan.line || snapshot.plan.title || snapshot.plan.goal) {
      // The header carries the short line, not the whole goal: a long subtitle
      // wraps over the tabs and stops being a subtitle.
      subtitle.textContent = snapshot.plan.line || snapshot.plan.title || snapshot.plan.goal || null;
    } else if (snapshot.board.length === 0) {
      subtitle.textContent = snapshot.queen ? t("statusSection.queen") : t("brand.noActivity");
    } else {
      const last = snapshot.board.at(-1);
      subtitle.textContent = last
        ? `#${last.seq} ${fromLabel(last)}: ${displayPostText(last, t)}`
        : t("brand.noActivity");
    }
    subtitle.title = directory ?? "";
  }

  const pill = root.querySelector<HTMLElement>("#status-pill");
  if (pill) {
    // The pill follows the same rule as the body and the subtitle. It used to
    // read "Starting" from the first millisecond, which is the state a reader
    // saw on every open of the panel.
    const pending = phase === "starting" || phase === "loading";
    const text =
      pluginInactive
        ? t("status.pluginInactive")
        : phase === "ready"
          ? snapshot
            ? snapshot.status === "done"
              ? t("status.done")
              : t("status.active")
            : t("status.idle")
          : phase === "error"
            ? t("status.error")
            : pending && slowStartElapsed
              ? t("status.starting")
              : t("status.idle");
    pill.textContent = text;
    // A plugin that is not loaded is a warning, not a healthy green: the pill
    // said "success" while the body said nothing could run.
    pill.dataset.tone = pluginInactive
      ? "warning"
      : phase === "error"
        ? "error"
        : snapshot?.status === "done"
          ? "muted"
          : "success";
  }

  const counts = root.querySelector<HTMLElement>("#counts");
  if (counts) {
    counts.textContent = snapshot
      ? `${t("counts.active", { n: snapshot.counts.active })} · ${t("counts.posts", { n: snapshot.counts.posts })}`
      : "";
  }

  const queen = root.querySelector<HTMLButtonElement>("#btn-queen");
  if (queen) {
    // Only the label span: the kit owns the button's other children.
    const label = queen.querySelector("span");
    if (label) label.textContent = t("actions.openQueen");
    queen.disabled = !snapshot?.queen || busy;
  }
}

function renderBanner(): void {
  const banner = root.querySelector<HTMLElement>("#banner");
  if (!banner) return;
  const visible = Boolean(errorText) && phase !== "error";
  banner.hidden = !visible;
  banner.textContent = "";
  if (!visible) return;
  banner.append(
    el("span", { class: "banner-text", textContent: errorText }),
    kitButton(t("actions.dismiss"), { variant: "ghost", size: "xs", dataset: { action: "dismiss-error" } }),
  );
}

function renderView(): void {
  const view = root.querySelector<HTMLElement>("#view");
  if (!view) return;
  // Rebuilding the tree resets the scroll to the top, which reads as a reload
  // every time anything repaints. Keep the reader where they were.
  // What this paint shows, so the next read can tell whether anything moved.
  lastPaintedSignature = snapshotSignature(snapshot);
  lastOtherColonies = otherColonies.length;
  paintedOnce = true;
  const keepTop = view.scrollTop;
  if (tab !== "settings" && settingsShell) {
    settingsShell.remove();
  }
  view.textContent = "";
  if (phase === "loading" || phase === "starting") {
    // The first answer takes about a millisecond: the service is local and the
    // panel asks as soon as the frame is ready. A full-screen "loading the
    // colony" for that one frame is what a reader saw every time the panel
    // opened, and it claimed a wait that does not exist.
    //
    // It is still the right thing to say when a wait is real. `SLOW_START_MS`
    // is the line: below it the body stays empty and the first data replaces
    // it, above it the reader is told why nothing is there yet.
    if (tab === "settings") renderSettingsTab(view);
    else if (slowStartElapsed) renderStarting(view);
    return;
  }
  if (phase === "error" && !snapshot) {
    renderError(view);
    return;
  }
  if (!snapshot) {
    // Settings do not need a colony: the decision model is configured once,
    // before anything runs, and a broken colony must still be fixable.
    if (tab === "settings") renderSettingsTab(view);
    // A plugin that never loaded is not an empty colony: no amount of waiting
    // or asking in the chat starts one. It needs a different answer.
    else if (pluginInactive) renderPluginInactive(view);
    else renderEmpty(view);
    return;
  }
  if (tab === "overview") renderOverview(view, snapshot);
  else if (tab === "board") renderBoard(view, snapshot);
  else if (tab === "members") renderMembers(view, snapshot);
  else if (tab === "raw") renderRawTab(view, snapshot);
  else if (tab === "settings") renderSettingsTab(view);
  else renderGraph(view, snapshot);
  if (keepTop > 0) view.scrollTop = keepTop;
}



/** The moment between opening the panel and knowing what is there. */
function renderStarting(view: HTMLElement): void {
  view.append(
    el(
      "div",
      { class: "empty" },
      antMark(46, "empty-mark"),
      el("h2", { textContent: t("starting.title") }),
      el("p", { class: "empty-cta", textContent: t("starting.body") }),
    ),
  );
}

function renderError(view: HTMLElement): void {
  // The reason is the answer to the only question a reader has here, and it used
  // to live in a 13px dot's tooltip: invisible on touch, and unreadable for
  // anyone who does not think to hover. It is a line now.
  view.append(
    el(
      "div",
      { class: "empty" },
      antMark(46, "empty-mark"),
      el("h2", { textContent: t("statusSection.title.error") }),
      el("p", { class: "empty-error-reason", textContent: errorText || t("error.generic", { message: "" }) }),
      kitButton(t("actions.retry"), { dataset: { action: "retry" } }),
    ),
  );
}

/**
 * The rich tooltip: a host popover anchored to an element, rendered with the
 * host's own chrome and theme. Native title= is not used on controls.
 */
/**
 * A hint on a control. Popovers are optional in the host: when the ready
 * payload does not grant them, or attaching one throws, fall back to the
 * native title. A hint is decoration and must never break a paint.
 */
/**
 * A hint is a native title. The kit's popover anchor installs a document-wide
 * MutationObserver plus nine listeners per element, and the panel rebuilds its
 * tree on every paint: anchoring in the render path is a feedback loop.
 */
function attachHint(element: HTMLElement, text: string): HTMLElement {
  if (text) element.title = text;
  return element;
}

/**
 * A help dot that opens its text.
 *
 * The text used to live in a native `title`: a mouse hover shows it, a finger
 * cannot, and a keyboard mostly cannot either. The panel runs on a phone, so
 * eleven explanations were unreachable there.
 *
 * The dot is a real button now and the text sits in the page, one line under the
 * label it belongs to. It needs nothing from the host, which matters inside a
 * sandboxed frame: the host popovers the panel tried first are optional, and
 * mounting one per render is what saturated the frame before.
 */
function infoTip(text: string, label: string): HTMLElement {
  const wrap = el("span", { class: "info-tip-wrap" });
  const bodyId = `tip-${tipSeq()}`;
  const body = el("span", { class: "info-tip-text", textContent: text, hidden: true, attrs: { id: bodyId } });
  const tip = el("button", {
    class: "info-tip",
    textContent: "i",
    attrs: {
      type: "button",
      "aria-label": label,
      "aria-expanded": "false",
      "aria-controls": bodyId,
      title: text,
    },
  });
  tip.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = tip.getAttribute("aria-expanded") === "true";
    tip.setAttribute("aria-expanded", String(!open));
    body.hidden = open;
  });
  // Escape closes it, as any disclosure should.
  tip.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent) || event.key !== "Escape") return;
    if (tip.getAttribute("aria-expanded") !== "true") return;
    event.preventDefault();
    tip.setAttribute("aria-expanded", "false");
    body.hidden = true;
    tip.focus();
  });
  wrap.append(tip, body);
  return wrap;
}

let tipCounter = 0;
function tipSeq(): number {
  tipCounter += 1;
  return tipCounter;
}

function colonyPreview(): HTMLElement {
  // The colony, shown instead of explained: a queen and its workers.
  const preview = el("div", { class: "colony-preview", attrs: { "aria-hidden": "true" } });
  preview.append(queenSprite("md"));
  preview.append(el("span", { class: "preview-link" }));
  for (const color of ["amber", "green", "violet"] as const) {
    preview.append(workerPreview(color));
  }
  return preview;
}

function workerPreview(color: "amber" | "green" | "violet"): HTMLElement {
  const well = el("span", { class: `sprite-well md preview-worker ${color}` });
  well.append(antSprite(color));
  return well;
}

/**
 * Who is working right now, as one line per worker. The full roster lives in
 * Members; this is the "is anything happening" strip, and it disappears when
 * nothing is running.
 */
function renderRunning(view: HTMLElement, state: ColonySnapshot): void {
  const running = Object.values(state.members)
    .filter((member) => member.status === "working" || member.status === "starting")
    .slice(0, 4);
  if (running.length === 0) return;
  const section = el("section", { class: "section running-section" });
  section.append(
    el("div", { class: "label-line" },
      el("h2", { textContent: t("overview.running") }),
      el("span", { class: "running-count", textContent: String(running.length) }),
    ),
  );
  const rows = el("div", { class: "running-rows" });
  for (const member of running) {
    rows.append(
      kitButton("", {
        variant: "ghost",
        class: "running-row",
        dataset: { action: "open", session: member.sessionID },
        children: [
          memberSprite(member, "sm"),
          el("span", { class: "running-name", textContent: `@${member.name}` }),
          el("span", { class: "running-task", textContent: member.task ? member.task.slice(0, 90) : (member.taskID ?? ""), title: member.task ?? "" }),
          el("span", { class: `running-state tone-${statusTone(member.status)}`, textContent: statusLabel(member) }),
        ],
      }),
    );
  }
  section.append(rows);
  view.append(section);
}

/**
 * Raw data, as the native pane shows it: the colony's own JSON, one file at a
 * time, with its path, its size and a copy. No formatting beyond JSON, no
 * interpretation: this tab exists to check what the plugin actually recorded.
 */
let rawFile: RawFile = "members";

function renderRawTab(view: HTMLElement, state: ColonySnapshot | null): void {
  const section = el("section", { class: "section raw-section" });
  const payload = rawPayload(state, rawFile);

  const toolbar = el("div", { class: "raw-toolbar" });
  const files = el("div", { class: "segmented", attrs: { role: "group", "aria-label": t("raw.file") } });
  for (const [id, label] of [
    ["members", "members.json"],
    ["board", "board.jsonl"],
    ["plan", "plan.json"],
  ] as Array<["members" | "board" | "plan", string]>) {
    files.append(
      el("button", {
        class: `raw-btn${rawFile === id ? " is-on" : ""}`,
        attrs: { type: "button", "aria-pressed": String(rawFile === id) },
        // The click router looks for `[data-action]` first and returns when it
        // finds none, so a button carrying only `data-raw-file` was never
        // reached: the file never changed.
        dataset: { action: "raw-file", rawFile: id },
        textContent: label,
      }),
    );
  }
  const copy = kitButton(t("raw.copy"), {
    variant: "ghost",
    size: "xs",
    dataset: { action: "raw-copy" },
  });
  toolbar.append(files, copy);
  section.append(toolbar);

  const meta = el("div", { class: "raw-meta" });
  meta.append(
    el("span", { class: "raw-path", textContent: payload.name, title: payload.name }),
    el("span", { class: "raw-size", textContent: t("raw.size", { n: payload.body.length }) }),
  );
  section.append(meta);

  const pre = el("pre", { class: "raw", attrs: { tabindex: "0" } });
  pre.textContent = payload.body || t("raw.empty");
  section.append(pre);
  view.append(section);
}

/** The settings page: one job, no colony required. */
/**
 * The settings page.
 *
 * The decision model is one switch. Where Jev actually goes is OpenChamber's own
 * routing, read from its configuration, so there is nothing to pick here and no
 * second opinion that can disagree with the host's.
 */
/**
 * The settings page is mounted once and then updated, as the kit asks: a
 * control that is re-mounted on every paint loses the cursor in a field, an
 * open dropdown and a half-made choice. The page is a fixed set of sections, so
 * its shell is built once and the changing parts (the decision status line, the
 * models block) are repainted inside it.
 */
let settingsShell: HTMLElement | null = null;
let decisionSwitchHandle: CheckboxHandle | null = null;

function renderSettingsTab(view: HTMLElement): void {
  if (!settingsShell) {
    settingsShell = buildSettingsShell();
  }
  view.append(settingsShell);

  // The kit keeps the switch's own state, so it is told through its handle.
  // Reaching into the DOM here did nothing: the mounted control is a button
  // with aria-checked, not an input with `checked`.
  decisionSwitchHandle?.update({ checked: decisionEnabled });

  const modelsBlock = settingsShell.querySelector<HTMLElement>("[data-colony-models]");
  if (modelsBlock) {
    modelsBlock.textContent = "";
    renderModels(modelsBlock);
  }

  paintDecisionStatus();
}

function buildSettingsShell(): HTMLElement {
  const page = el("div", { class: "settings-page" });

  page.append(
    el("div", { class: "label-line" },
      el("h2", { textContent: t("settings.title") }),
      infoTip(t("settings.hint"), t("settings.title")),
    ),
  );

  // The same shape as REINA and WORKERS: a quiet label row, then the control.
  // The explanation lives in the tip, where the other sections keep theirs,
  // instead of a muted sentence repeated under the switch.
  const decision = el("section", { class: "settings-decision" });
  const head = el("div", { class: "model-role-head section-head" });
  head.append(
    el("span", { class: "model-role-name", textContent: t("settings.source") }),
    infoTip(t("settings.sourceHint"), t("settings.source")),
  );
  decision.append(head);

  const row = el("div", { class: "decision-switch" });
  const slot = el("div", { class: "decision-switch-kit" });
  decisionSwitchHandle = mountSwitch(slot, {
    label: t("settings.adviseReports"),
    checked: decisionEnabled,
    onChange: (next: boolean) => {
      decisionEnabled = next;
      // Reported, not committed: without this the switch springs back to the
      // stored value and the setting looks like it did not take.
      decisionSwitchHandle?.update({ checked: next });
      void saveDecisionSwitch(next);
    },
  });
  row.append(slot);
  decision.append(row);

  // The state line and its button are owned by paintDecisionStatus(), which
  // runs after the shell exists and on every later render. Mounting them here
  // would leave them frozen at the value the page was built with.
  const status = el("div", { class: "decision-status", dataset: { colonyDecisionStatus: "1" }, attrs: { hidden: "true" } });
  decision.append(status);
  const actions = el("div", { class: "settings-actions", dataset: { colonyDecisionActions: "1" }, attrs: { hidden: "true" } });
  actions.append(kitButton(t("settings.check"), { size: "xs", variant: "ghost", dataset: { action: "check-decision" } }));
  decision.append(actions);
  page.append(decision);

  // Model, provider and effort are configuration, not colony state: they must
  // be chosen before a colony exists, and they survive it. The block is a slot:
  // its contents change with the draft, its place in the page does not.
  const modelsBlock = el("div", { class: "settings-models", dataset: { colonyModels: "1" } });
  page.append(modelsBlock);

  const languageBlock = el("div", { class: "settings-language" });
  renderLanguage(languageBlock);
  page.append(languageBlock);

  const replayBlock = el("div", { class: "settings-replay" });
  renderReplaySettings(replayBlock);
  page.append(replayBlock);

  return page;
}

/**
 * The decision model's live state, painted into the shell rather than around it.
 *
 * It answers one question, "does my advice actually work", and only while the
 * switch is on, so the line and its button exist in the shell and are hidden
 * when they do not apply.
 */
function paintDecisionStatus(): void {
  if (!settingsShell) return;
  const status = settingsShell.querySelector<HTMLElement>("[data-colony-decision-status]");
  const actions = settingsShell.querySelector<HTMLElement>("[data-colony-decision-actions]");
  if (!status || !actions) return;

  if (!decisionEnabled) {
    status.hidden = true;
    actions.hidden = true;
    status.textContent = "";
    return;
  }

  const state = decisionStatus.usable
    ? { tone: "success", text: t("settings.statusReady", { model: decisionStatus.model || t("settings.statusModelUnknown") }) }
    : decisionStatus.configured === false
      ? { tone: "muted", text: decisionStatus.error || t("settings.statusNoKey") }
      : { tone: "error", text: decisionStatus.error || t("settings.statusFailed", { error: t("settings.statusNoKey") }) };
  status.className = `decision-status tone-${state.tone}`;
  status.textContent = "";
  status.append(
    el("span", { class: `status-dot tone-${state.tone}` }),
    el("span", { class: "decision-status-text", textContent: state.text }),
  );
  if (decisionStatus.openchamberSource) {
    status.append(
      el("span", { class: "decision-keyfrom", textContent: t("settings.viaOpenChamber", { source: decisionStatus.openchamberSource }) }),
    );
  }
  status.hidden = false;
  actions.hidden = false;
}

/**
 * Replay preferences.
 *
 * These were two selects in the graph toolbar, which is 451px wide: they pushed
 * the export button out of the panel and then truncated their own labels to
 * "Rit…". They are set once and rarely touched while watching, so they belong
 * with the other preferences rather than with the transport controls.
 */
function renderReplaySettings(target: HTMLElement): void {
  const section = el("section", { class: "settings-replay-block" });
  section.append(
    el("div", { class: "label-line section-head" },
      el("h3", { textContent: t("graph.replay") }),
      infoTip(t("graph.replayHint"), t("graph.replay")),
    ),
  );

  // A select reports the change but keeps painting the value it was mounted
  // with: the doc says "save the new value and pass it back with `update`".
  // Without the handle the stored choice and the visible one drift apart, and
  // reopening the section shows the old one.
  let pacingHandle: SelectHandle | null = null;
  const pacingMount = el("div", { class: "settings-replay-field" });
  pacingHandle = mountSelect(pacingMount, {
    value: pacing,
    label: t("graph.pacing"),
    placeholder: t("graph.pacing"),
    options: [
      { id: "even", label: t("graph.even") },
      { id: "real", label: t("graph.real") },
    ],
    onChange: (next) => {
      pacing = next === "real" ? "real" : "even";
      pacingHandle?.update({ value: pacing });
      saveGraphPrefs();
    },
  });

  let speedHandle: SelectHandle | null = null;
  const speedMount = el("div", { class: "settings-replay-field" });
  speedHandle = mountSelect(speedMount, {
    value: String(speed),
    label: t("graph.speed"),
    placeholder: t("graph.speed"),
    options: [1, 2, 4].map((value) => ({ id: String(value), label: `${value}x` })),
    onChange: (next) => {
      const value = Number(next);
      speed = value === 2 || value === 4 ? value : 1;
      speedHandle?.update({ value: String(speed) });
      saveGraphPrefs();
    },
  });

  section.append(pacingMount, speedMount);
  target.append(section);
}

/** The switch saves itself: a toggle that needs a Save button is a form, not a switch. */
async function saveDecisionSwitch(enabled: boolean): Promise<void> {
  const result = await rpc<DecisionStatus & { ok?: boolean }>("POST", "/settings", {
    query: directory ? { directory } : undefined,
    body: { enabled },
  }).catch(() => null);
  if (!result?.ok) {
    // Saving failed: put the switch back where it was instead of showing a
    // state the service does not have.
    decisionEnabled = !enabled;
    toast("error", t("settings.failed"));
    render();
    return;
  }
  // The service is the source of truth for the state it stored, so the draft
  // takes its answer. Leaving the draft untouched is what let a later refresh
  // reset the switch from a stale read.
  decisionEnabled = result.enabled === true;
  decisionStatus = result;
  decisionConfigured = Boolean(result.usable);
  render();
}

/** The language the colony writes in. One choice, and what it does not touch. */
function renderLanguage(target: HTMLElement): void {
  const section = el("section", { class: "settings-language-block" });
  section.append(
    el("div", { class: "label-line section-head" },
      el("h3", { textContent: t("language.title") }),
      infoTip(t("language.hint"), t("language.title")),
    ),
  );
  const options = el("div", { class: "language-options", attrs: { role: "radiogroup", "aria-label": t("language.title") } });
  for (const tag of ["en", "es", "de", "fr", "it", "nl", "pl", "pt-BR", "tr", "uk", "ja", "ko", "zh-CN", "zh-TW", "ar", "he"]) {
    const selected = colonyLanguage === tag;
    const option = el("button", {
      class: `language-option${selected ? " is-selected" : ""}`,
      attrs: { type: "button", role: "radio", "aria-checked": String(selected), lang: tag, dir: tag === "ar" || tag === "he" ? "rtl" : "ltr" },
      dataset: { action: "pick-language", language: tag },
      textContent: languageLabel(tag),
    });
    options.append(option);
  }
  section.append(options);
  target.append(section);
}

/**
 * Everything waiting on the user, in one queue.
 *
 * A colony produces four kinds of wait: a question, a report to judge, a
 * blocker and a failed worker. They used to live in four different blocks, so
 * nothing was ever clearly "yours". This collects them, orders them by urgency
 * and lets each be resolved without leaving the panel.
 */
type QueueItem = {
  key: string;
  kind: "question" | "review" | "blocked" | "failed";
  who: string;
  text: string;
  note?: string;
  formID?: string;
  taskID?: string;
  sessionID?: string;
  at: number;
  /** What the report claims, in the two numbers a reader can check. */
  facts?: string;
};

/** Never print "[object Object]": a non-string report is a bug upstream. */
function asText(value: unknown, fallback: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text !== "[object Object]" ? text : fallback;
}

function queueOf(state: ColonySnapshot | null): QueueItem[] {
  const out: QueueItem[] = [];
  for (const question of pendingQuestions) {
    const field = question.fields[0];
    out.push({
      key: `q:${question.formId}`,
      kind: "question",
      who: "",
      text: field?.title || question.title,
      note: field?.description ?? undefined,
      formID: question.formId,
      sessionID: question.sessionId,
      at: question.at,
    });
  }
  for (const task of state?.tasks ?? []) {
    if (task.status === "review" && task.report) {
      const blocked = task.report.outcome === "blocked";
      // A report can be a page of prose. The decision needs the shape of it:
      // outcome, how many files and tests it names. The words stay reachable
      // behind "show more" instead of arriving as one bold paragraph.
      const files = task.report.files?.length ?? 0;
      const tests = task.report.tests?.length ?? 0;
      const passed = (task.report.tests ?? []).filter((test) => test.result === "passed").length;
      const facts = [
        task.report.outcome,
        files > 0 ? t("queue.files", { n: files }) : "",
        tests > 0 ? t("queue.tests", { n: passed, total: tests }) : "",
      ].filter(Boolean).join(" · ");
      out.push({
        key: `t:${task.id}`,
        kind: blocked ? "blocked" : "review",
        who: task.owner ?? "",
        facts,
        text: task.report.summary,
        note: task.report.outcome === "partial" ? t("queue.partial") : undefined,
        taskID: task.id,
        sessionID: task.owner ? state?.members[task.owner]?.sessionID : undefined,
        at: task.reportedAt ?? task.updatedAt,
      });
    }
  }
  for (const member of Object.values(state?.members ?? {})) {
    if (member.status !== "failed") continue;
    out.push({
      key: `m:${member.name}`,
      kind: "failed",
      who: member.name,
      text: asText(member.lastReport, t("queue.failedNoReason")),
      sessionID: member.sessionID,
      at: member.updatedAt,
    });
  }
  // Urgency: a question blocks a turn outright, then a report, then a failure.
  const rank: Record<QueueItem["kind"], number> = { question: 0, blocked: 1, review: 2, failed: 3 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || b.at - a.at).slice(0, 8);
}

function renderQueue(view: HTMLElement, state: ColonySnapshot | null): void {
  const items = queueOf(state);
  const section = el("section", { class: `section queue-section${items.length ? " has-items" : ""}` });
  section.append(
    el("div", { class: "label-line" },
      el("h2", { textContent: t("queue.title") }),
      el("span", {
        class: `queue-count${items.length ? " is-n" : ""}`,
        textContent: items.length ? String(items.length) : "✓",
        attrs: { "aria-label": items.length ? t("queue.count", { n: items.length }) : t("queue.clear") },
      }),
    ),
  );
  if (items.length === 0) {
    // Not an empty card: one quiet line saying nothing is waiting.
    section.append(el("p", { class: "queue-clear", textContent: t("queue.clear") }));
    view.append(section);
    return;
  }
  const list = el("div", { class: "queue-list" });
  for (const item of items) {
    const row = el("article", { class: `queue-item is-${item.kind}` });
    row.append(
      el("span", { class: `queue-kind kind-${item.kind}`, textContent: t(`queue.kind.${item.kind}`), attrs: { "aria-hidden": "true" } }),
    );
    const body = el("div", { class: "queue-body" });
    if (item.who) body.append(el("span", { class: "queue-who", textContent: `@${item.who}` }));
    if (item.facts) body.append(el("p", { class: "queue-facts", textContent: item.facts }));
    const shown = queueSummaryText(item.text, expanded.has(item.key));
    body.append(el("p", { class: "queue-text", textContent: shown, title: item.text }));
    if (queueCanExpand(item.text, expanded.has(item.key))) {
      body.append(
        kitButton(t("queue.more"), {
          size: "xs",
          variant: "ghost",
          dataset: { action: "toggle-queue-text", key: item.key },
        }),
      );
    }
    if (item.note) body.append(el("p", { class: "queue-note", textContent: item.note }));
    row.append(body);
    row.append(queueActions(item));
    list.append(row);
  }
  section.append(list);
  view.append(section);
}

/** Which queue items have their full text open. */
const expanded = new Set<string>();

/** How much of a report the queue shows before the reader asks for more. */
const QUEUE_TEXT_MAX = 240;

function queueSummaryText(text: string, open: boolean): string {
  if (open || text.length <= QUEUE_TEXT_MAX) return text;
  // Cut at a word, not mid-token: a report about numbers is read by people who
  // notice a broken word.
  const cut = text.slice(0, QUEUE_TEXT_MAX);
  const at = cut.lastIndexOf(" ");
  return `${(at > QUEUE_TEXT_MAX * 0.6 ? cut.slice(0, at) : cut).trimEnd()}…`;
}

function queueCanExpand(text: string, open: boolean): boolean {
  return !open && text.length > QUEUE_TEXT_MAX;
}

/** The action for each kind, where it is, not in another tab. */
function queueActions(item: QueueItem): HTMLElement {
  const actions = el("div", { class: "queue-actions" });
  const answerRows: HTMLElement[] = [];
  if (item.kind === "question" && item.formID) {
    const question = pendingQuestions.find((q) => q.formId === item.formID);
    for (const field of question?.fields ?? []) {
      // A field whose `when` condition fails is not part of the form. Showing it
      // asks a question the host is not asking, and the answer is dropped
      // anyway because the conditions on the server see no value for it.
      if (!fieldApplies(field, draftAnswers(item.formID))) continue;
      const options = field.options ?? [];
      for (const option of options) {
        actions.append(
          kitButton(option.label, { variant: "secondary", size: "xs", dataset: { action: "answer-question", form: item.formID, field: field.key, value: option.value } }),
        );
      }
      if (options.length === 0) {
        // A free answer is its own row: the field and its send belong together,
        // and neither belongs on the options line.
        const answerRow = el("div", { class: "queue-answer" });
        const answerSlot = el("span", { class: "queue-input", dataset: { questionInput: item.formID, field: field.key } });
        const answerField = mountTextField(answerSlot, {
          value: "",
          placeholder: t("questions.freePlaceholder"),
          onChange: (next) => {
            // The field keeps its own value; passing it back is what makes the
            // reader's text survive the next render of this card.
            answerField.update({ value: next });
          },
        });
        answerRow.append(
          answerSlot,
          // The chord is named here, on the control it drives: a shortcut nobody
          // can discover saves nothing. It is the second of the two chords only
          // when no answer has been typed, so the hint says what it does.
          kitButton(t("questions.send"), {
            size: "xs",
            dataset: { action: "submit-question", form: item.formID },
            ...(item.formID === pendingQuestions[0]?.formId ? { title: t("questions.sendHint") } : {}),
          }),
        );
        answerRows.push(answerRow);
      }
    }
    actions.append(
      kitButton(t("questions.dismiss"), { variant: "ghost", size: "xs", dataset: { action: "dismiss-question", form: item.formID } }),
    );
    // Answer rows stack under the option row, full width.
    if (answerRows.length > 0) {
      const wrap = el("div", { class: "queue-answers" });
      for (const row of answerRows) wrap.append(row);
      wrap.append(actions);
      return wrap;
    }
    return actions;
  }
  if ((item.kind === "review" || item.kind === "blocked") && item.taskID) {
    if (decisionConfigured) {
      actions.append(
        kitButton(advisories.has(item.taskID) ? t("task.adviceAgain") : t("task.advice"), { variant: "ghost", size: "xs", dataset: { action: "advise-task", task: item.taskID } }),
      );
    }
    actions.append(
      kitButton(item.kind === "blocked" ? t("queue.resolve") : t("task.accept"), { size: "xs", dataset: { action: "review-task", task: item.taskID, decision: "accept" } }),
      kitButton(t("task.rework"), { variant: "ghost", size: "xs", dataset: { action: "review-task", task: item.taskID, decision: "rework" } }),
    );
    return actions;
  }
  if (item.sessionID) {
    actions.append(
      kitButton(t("queue.open"), { variant: "secondary", size: "xs", dataset: { action: "open", session: item.sessionID } }),
    );
  }
  return actions;
}

/**
 * Ask the configured decision model about a doubtful report. It only advises:
 * the answer is shown under the task and changes nothing on its own.
 */
async function adviseTask(taskID: string): Promise<void> {
  const task = (snapshot?.tasks ?? []).find((item) => item.id === taskID);
  if (!task?.report) return;
  try {
    const result = await rpc<{ ok?: boolean; score?: Advisory | null; code?: string }>("POST", "/decision", {
      body: {
        task: task.description || task.title,
        summary: task.report.summary,
        files: task.report.files,
        tests: task.report.tests,
      },
    });
    advisories.set(taskID, result.score ?? null);
    if (result.code === "NOT_CONFIGURED") toast("info", t("task.adviceNotConfigured"));
    render();
  } catch {
    advisories.set(taskID, null);
    render();
  }
}

/** Answer or dismiss a pending question, then re-read the queue. */
async function answerQuestion(formId: string, answers: Record<string, string>, dismiss = false): Promise<void> {
  try {
    const result = await rpc<{ ok?: boolean; error?: string; stale?: boolean }>("POST", "/questions/answer", {
      body: { formId, answers, ...(dismiss ? { dismiss: true } : {}) },
    });
    if (!result?.ok) {
      // A question the session already resolved is not a failure of the panel:
      // say what happened and refresh, so it stops being listed.
      toast(result?.stale ? "info" : "error", result?.stale ? t("questions.stale") : result?.error || t("questions.failed"));
      if (result?.stale) await refresh();
      return;
    }
    toast("success", dismiss ? t("questions.dismissed") : t("questions.answered"));
    await refresh();
  } catch {
    toast("error", t("questions.failed"));
  }
}


/**
 * Colonies that live in another directory. The panel is bound to one project,
 * so without this a worktree or a sandbox colony is invisible: the user sees
 * "no colony" while one is running two clicks away.
 */
function renderElsewhere(view: HTMLElement): void {
  if (otherColonies.length === 0) return;
  const section = el("section", { class: "section elsewhere" });
  section.append(
    el("div", { class: "label-line" },
      el("h2", { textContent: t("elsewhere.title") }),
      infoTip(t("elsewhere.hint"), t("elsewhere.title")),
    ),
  );
  const list = el("div", { class: "elsewhere-list" });
  for (const colony of otherColonies.slice(0, 4)) {
    // A plain button, not the kit's. The kit fixes a button at 32px tall in a
    // single nowrap row, which crushed this column's path to 1.3px and its
    // metrics to 1.2px; fighting that with CSS is how the removed tab restyle
    // started. A list row that shows three lines is not the kit's button shape.
    const row = el("button", {
      class: `elsewhere-row${colony.status === "done" ? " is-done" : ""}`,
      attrs: { type: "button", title: colony.directory },
      dataset: { action: "open-colony", directory: colony.directory },
    });
    row.append(
      el("span", { class: "elsewhere-head" },
        el("span", { class: "elsewhere-name", textContent: colony.headline }),
        el("span", { class: `elsewhere-state${colony.status === "done" ? " is-done" : ""}`, textContent: t(`elsewhere.state.${colony.status}`) }),
      ),
      el("span", { class: "elsewhere-path", textContent: shortPath(colony.directory) }),
      el("span", { class: "elsewhere-metrics", textContent: t("elsewhere.metrics", { active: colony.counts.active, open: colony.counts.open }) }),
    );
    list.append(row);
  }
  section.append(list);
  view.append(section);
}

/**
 * Jump to another directory's colony. The host moves the panel with the
 * session, so opening the queen is enough: `onDirectory` then re-reads state.
 */
async function openOtherColony(directory: string): Promise<void> {
  try {
    const data = await rpc<{ status: string; colonies?: OtherColony[] }>("GET", "/colonies", {
      query: { directory },
    });
    const target = (data.colonies ?? []).find((colony) => colony.directory === directory);
    const queen = (target as { queenSessionID?: string } | undefined)?.queenSessionID;
    if (!queen) {
      toast("error", t("elsewhere.noQueen"));
      return;
    }
    await host.openSession(queen);
  } catch {
    toast("error", t("toast.openFailed"));
  }
}

/** The tail of a path, so two worktrees are told apart at a glance. */
function shortPath(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts.slice(-2).join("/");
}

/**
 * The OpenCode plugin is not loaded.
 *
 * The host's own documentation describes the case: when OpenChamber did not
 * start the OpenCode it talks to, or the environment sets its own
 * OPENCODE_CONFIG, the extension's plugin never arrives. The colony cannot run
 * without it, and the panel used to say "starting, try again in a moment",
 * which never became true.
 */
function renderPluginInactive(view: HTMLElement): void {
  view.append(
    el(
      "div",
      { class: "empty" },
      antMark(46, "empty-mark"),
      el("h2", { textContent: t("pluginInactive.title") }),
      el("p", { class: "empty-cta", textContent: t("pluginInactive.body") }),
      el("p", { class: "empty-cta", textContent: t("pluginInactive.fix") }),
    ),
  );
}

/**
 * What each tab will show, said while there is nothing to show.
 *
 * Every tab but Settings used to draw the same card, so clicking Board selected
 * "Board" and painted "No colony yet" again: measured at 626px, five tabs and
 * one screen. The tabs are worth keeping (they say what the panel is for), so
 * each one names what will appear there.
 */
const EMPTY_TAB_KEY: Partial<Record<Tab, string>> = {
  board: "empty.tab.board",
  members: "empty.tab.members",
  graph: "empty.tab.graph",
  raw: "empty.tab.raw",
};

function renderEmpty(view: HTMLElement): void {
  const tabKey = EMPTY_TAB_KEY[tab];
  view.append(
    el(
      "div",
      { class: "empty compact" },
      colonyPreview(),
      el("div", { class: "empty-head" },
        el("h2", { textContent: t("empty.title") }),
        infoTip(t("empty.body"), t("empty.about")),
      ),
      // One line of guidance and nothing else. Copying a prompt is not an
      // action a user takes here: the colony starts in the chat.
      el("p", { class: "empty-cta", textContent: t("empty.cta"), title: t("empty.ctaHint") }),
      tabKey ? el("p", { class: "empty-tab", textContent: t(tabKey) }) : null,
    ),
  );
  renderQueue(view, snapshot);
  renderElsewhere(view);
}

/**
 * Choosing a model, for someone with 835 of them.
 *
 * A dropdown of every option is not a control: nothing is findable and nothing
 * is comparable. This is a search field, a provider filter and a list of
 * matches — the same three moves the host's own pickers make — and the effort
 * select that belongs to whatever model is chosen.
 */
function modelPicker(role: "queen" | "worker", value: ModelRef | null, label: string, hint: string): HTMLElement {
  const wrap = el("div", { class: "model-picker" });
  const pick = modelPick.get(role) ?? { query: "", provider: "" };
  modelPick.set(role, pick);

  const head = el("div", { class: "label-line" });
  head.append(el("span", { class: "field-label", textContent: label }), infoTip(hint, label));
  wrap.append(head);

  const queryMount = el("div", { class: "picker-search" });
  wrap.append(queryMount);
  // The picker lives inside the models block, which the settings page repaints
  // when the draft changes. Each keystroke therefore mounts a new field, and
  // the browser drops the caret with the old one. The field is marked so the
  // paint that just ran can put the caret back in the new one, after the frame
  // rather than inside the build where focus has not moved yet.
  const query = mountSearchField(queryMount, {
    value: pick.query,
    placeholder: t("models.searchPlaceholder"),
    label: t("models.searchPlaceholder"),
    onChange: (next) => {
      pick.query = next;
      query.update({ value: next });
      modelFocus = { field: "query", role };
      render();
    },
  });
  if (modelFocus?.field === "query" && modelFocus.role === role) {
    const field = queryMount.querySelector<HTMLInputElement>("input");
    if (field) {
      field.dataset.colonyFocus = "query";
      field.dataset.colonyFocusRole = role;
      field.dataset.colonyCaret = String(pick.query.length);
    }
  }

  // The provider filter is the "obvious criterion": without it, searching
  // "deepseek" matches models from eight providers at once.
  const providers = [...new Set(catalog.map((entry) => entry.providerID))].sort();
  // The host's own combobox: it searches, it truncates nothing, and it looks
  // like the rest of the app instead of like a browser select.
  const providerMount = el("div", { class: "picker-filter" }, el("span", { class: "field-label", textContent: t("models.provider") }));
  wrap.append(providerMount);
  const providerSlot = el("div", { class: "picker-combo" });
  providerMount.append(providerSlot);
  const provider = mountSelect(providerSlot, {
    value: pick.provider || null,
    placeholder: t("models.anyProvider"),
    searchable: true,
    searchPlaceholder: t("models.searchProvider"),
    options: [{ id: "", label: t("models.anyProvider") }, ...providers.map((provider) => ({ id: provider, label: provider }))],
    onChange: (id) => {
      pick.provider = id ?? "";
      // The picker is rebuilt on render, but the select keeps its own visible
      // value until it is told: without this, the filter shows the old provider
      // over a list already filtered by the new one.
      provider.update({ value: pick.provider || null });
      render();
    },
  });

  const needle = pick.query.trim().toLowerCase();
  const matches = catalog
    .filter((entry) => (pick.provider ? entry.providerID === pick.provider : true))
    .filter((entry) => !needle || entry.label.toLowerCase().includes(needle) || entry.providerID.toLowerCase().includes(needle))
    .slice(0, 40);
  const current = formatModelRef(value);
  const listMount = el("div", { class: "picker-list" });
  wrap.append(listMount);
  mountList(listMount, {
    items: matches.map((entry) => ({
      id: entry.ref,
      title: entry.name,
      leading: entry.providerID,
      // The app's own picker puts the context window on every row, and a reader
      // choosing a model needs it more than "has effort": a worker that runs out
      // of context mid-task is a worse surprise than a smaller model.
      meta: modelHint(entry, locale) || (entry.variants.length > 0 ? t("models.hasEffort") : ""),
      badge: entry.ref === current.split("#")[0] ? { label: t("models.selected"), tone: "success" as const } : undefined,
    })),
    selectedId: current.split("#")[0] || null,
    emptyText: t("models.noMatches"),
    ariaLabel: label,
    onSelect: (id) => {
      const entry = catalog.find((item) => item.ref === id);
      if (entry) {
        // The variant resets with the model: each one has its own efforts.
        modelsDraft = {
          ...modelsDraft,
          [role]: { providerID: entry.providerID, modelID: entry.modelID },
        };
        modelsDirty = true;
      }
      render();
    },
  });

  const entry = findEntry(catalog, value);
  if (entry && entry.variants.length > 0) {
    const effortWrap = el("div", { class: "picker-effort" }, el("span", { class: "field-label", textContent: t("models.effort") }));
    const effortSlot = el("div", { class: "picker-combo" });
    effortWrap.append(effortSlot);
    wrap.append(effortWrap);
    const effort = mountSelect(effortSlot, {
      value: value?.variant ?? null,
      placeholder: t("models.effortDefault"),
      options: entry.variants.map((item) => ({ id: item.id, label: effortLabel(item.id) })),
      onChange: (id) => {
        const base = modelsDraft[role];
        if (!base) return;
        modelsDraft = {
          ...modelsDraft,
          [role]: { ...base, ...(id ? { variant: id } : {}) },
        };
        modelsDirty = true;
        // Same rule as every select: the change is reported, not committed.
        effort.update({ value: id ?? null });
        render();
      },
    });
  }
  return wrap;
}

/**
 * The colony's own models, in Settings.
 *
 * No rotation: one worker model plus a per-worker override covers it, and the
 * override belongs to the queen in the chat, not to another list here.
 */
/**
 * The models section: what runs what, at a glance.
 *
 * It used to be two identical forms — search, provider, list, effort — repeated
 * for queen and workers. The question a user actually has is "what is running
 * this colony", so each role is one row that answers it, and editing is a
 * deliberate second step behind "Change".
 */
function renderModels(view: HTMLElement): void {
  const section = el("section", { class: "models-section" });
  section.append(
    el("div", { class: "label-line section-head" },
      el("h3", { textContent: t("models.title") }),
      infoTip(t("models.subtitle"), t("models.title")),
    ),
  );

  const roles = el("div", { class: "model-roles" });
  roles.append(
    modelRole("queen", modelsDraft.queen, t("models.queen"), t("models.queenHint")),
    modelRole("worker", modelsDraft.worker, t("models.workers"), t("models.workersHint")),
  );
  section.append(roles);

  if (modelsDirty) {
    const actions = el("div", { class: "models-actions" });
    actions.append(
      kitButton(t("models.save"), { size: "sm", dataset: { action: "save-models" } }),
      kitButton(t("actions.cancel"), { variant: "ghost", size: "xs", dataset: { action: "reset-models" } }),
    );
    section.append(actions);
  }
  view.append(section);
}

/** Which roles are open for editing. Closed by default: the row is the answer. */
const modelEditing = new Set<"queen" | "worker">();

/**
 * One role: a glyph, the model, the effort, and the action.
 *
 * The glyph is a monogram derived from the provider id. It is the honest
 * identity here: the catalog carries no logo, and the extension cannot reach
 * OpenChamber's, so a deterministic mark beats an empty space.
 */
function modelRole(role: "queen" | "worker", value: ModelRef | null, label: string, hint: string): HTMLElement {
  const entry = findEntry(catalog, value);
  const row = el("div", { class: "model-role" });

  const head = el("div", { class: "model-role-head" });
  head.append(el("span", { class: "model-role-name", textContent: label }), infoTip(hint, label));

  const line = el("div", { class: "model-role-line" });
  const providerID = value?.providerID ?? "";
  const theme = document.documentElement.dataset.ocTheme === "light" ? "light" : "dark";
  const ink = providerInk(providerID, theme);
  const glyph = el("span", { class: "model-role-glyph", attrs: { "aria-hidden": "true" } });
  glyph.style.setProperty("--glyph-bg", ink.bg);
  glyph.style.setProperty("--glyph-border", ink.border);
  glyph.append(providerMark(providerID));

  const text = el("div", { class: "model-role-text" });
  text.append(
    el("span", { class: "model-role-model", textContent: entry?.name ?? (value ? value.modelID : t("models.inherited")) }),
    el("span", { class: "model-role-provider", textContent: providerID || t("models.inheritedFrom") }),
  );
  line.append(glyph, text);

  if (value?.variant) {
    line.append(el("span", { class: "model-role-effort", textContent: effortLabel(value.variant) }));
  }

  const change = kitButton(
    modelEditing.has(role) ? t("actions.close") : value ? t("models.change") : t("models.choose"),
    {
      variant: modelEditing.has(role) ? "ghost" : "secondary",
      size: "xs",
      dataset: { action: "toggle-model-picker", role },
    },
  );
  line.append(change);
  row.append(head, line);

  if (modelEditing.has(role)) {
    row.append(modelPicker(role, value, label, hint));
  }
  return row;
}

function taskRows(tasks: Task[]): HTMLElement {
  const list = el("div", { class: "task-list" });
  // A bulk accept, but only for what the advice already covered. The advice is
  // asked per task and costs a model call, so it cannot be a blanket "accept
  // all": that would review nothing. The rule is stated on the button with the
  // count it acts on, and it is absent while any report is uncovered.
  const inReview = tasks.filter((task) => task.status === "review" && task.report);
  const advised = inReview.filter((task) => advisories.get(task.id)?.verdict === "accept");
  if (inReview.length > 1 && advised.length === inReview.length) {
    list.append(
      el("div", { class: "bulk-row" },
        el("span", { class: "bulk-count", textContent: t("task.bulkCovered", { n: advised.length }) }),
        kitButton(t("task.acceptAll"), {
          variant: "secondary",
          size: "xs",
          dataset: { action: "accept-advised" },
        }),
      ),
    );
  }
  for (const task of tasks.slice(-20)) {
    const item = el("article", { class: `task-row is-${task.status}` });
    const head = el("div", { class: "task-head" });
    head.append(
      el("span", { class: "task-id", textContent: task.id }),
      el("span", { class: "task-title", textContent: task.title, title: task.description }),
    );
    item.append(head);
    const meta = el("div", { class: "task-meta" });
    if (task.owner) meta.append(el("span", { textContent: `@${task.owner}` }));
    if (task.report) {
      meta.append(el("span", { textContent: `${task.report.outcome} · ${task.report.files.length} ${t("task.files")}` }));
    }
    item.append(meta);
    const end = el("div", { class: "task-end" });
    end.append(el("span", { class: `task-status is-${task.status}`, textContent: t(`task.status.${task.status}`) }));
    if (task.status === "review") {
      // Advice sits before the decision, and never replaces it: the model
      // scores and explains, the queen (or the user) still accepts or reworks.
      if (decisionConfigured) {
        end.append(
          kitButton(advisories.has(task.id) ? t("task.adviceAgain") : t("task.advice"), { variant: "ghost", size: "xs", dataset: { action: "advise-task", task: task.id } }),
        );
      }
      end.append(
        kitButton(t("task.accept"), { size: "xs", dataset: { action: "review-task", task: task.id, decision: "accept" } }),
        kitButton(t("task.rework"), { variant: "ghost", size: "xs", dataset: { action: "review-task", task: task.id, decision: "rework" } }),
      );
    }
    const advisory = advisories.get(task.id);
    if (advisory !== undefined) {
      item.append(
        el("p", {
          class: `task-advisory tone-${advisory === null ? "muted" : advisory.verdict ?? "muted"}`,
          textContent: advisoryText(advisory),
          title: advisoryText(advisory),
        }),
      );
    }
    if (task.report?.summary) item.title = task.report.summary;
    item.append(end);
    list.append(item);
  }
  return list;
}

/**
 * A dialog with the shot at full size. The image is already a data URL in the
 * cache, so this works without a network round trip or a wider CSP.
 */
function openShotViewer(path: string): void {
  const cached = shotCache.get(path);
  const existing = root.querySelector<HTMLElement>("#shot-viewer");
  existing?.remove();
  if (!cached?.src) return;
  const label = timelineShots(snapshot?.board ?? []).find((shot) => shot.path === path)?.caption ?? "";
  const dialog = el("div", { class: "shot-viewer", id: "shot-viewer" });
  const figure = el("figure", { class: "shot-viewer-card" });
  const close = kitButton(t("actions.close"), { variant: "ghost", size: "xs", class: "shot-viewer-close" });
  figure.append(close, el("img", { attrs: { src: cached.src, alt: label }, title: path }));
  if (label) figure.append(el("figcaption", { class: "shot-viewer-caption", textContent: label }));
  figure.append(el("p", { class: "shot-viewer-path", textContent: path, title: path }));
  dialog.append(figure);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || close.contains(event.target as Node)) dialog.remove();
  });
  root.append(dialog);
  close.focus();
}

/** Fetch a screenshot once per path; failures stay in the cache as failures. */
async function loadShot(path: string): Promise<void> {
  if (shotCache.has(path) || shotPending.has(path)) return;
  shotPending.add(path);
  try {
    const result = await rpc<{ ok?: boolean; type?: string; data?: string }>("GET", "/shot", {
      query: { ...(directory ? { directory } : {}), path },
    });
    if (result?.ok && result.data) {
      shotCache.set(path, { src: toDataUrl(result.type ?? imageTypeFor(path), result.data), failed: false });
    } else {
      shotCache.set(path, { src: null, failed: true });
    }
  } catch {
    shotCache.set(path, { src: null, failed: true });
  } finally {
    shotPending.delete(path);
  }
}

/**
 * The timeline of screenshots the workers flagged. It only exists when someone
 * marked one: backend work must not gain an empty section.
 */
function renderShots(view: HTMLElement, state: ColonySnapshot): void {
  const shots = timelineShots(state.board);
  if (shots.length === 0) return;
  const section = el("section", { class: "section shots-section" });
  section.append(
    el("div", { class: "label-line" },
      el("h2", { textContent: t("shots.title") }),
      infoTip(t("shots.hint"), t("shots.title")),
      el("span", { class: "shots-count", textContent: String(shots.length) }),
    ),
  );
  const rail = el("ol", { class: "shots-rail" });
  const missingShots: string[] = [];
  // Newest first: the last step is what the user wants to see.
  for (const shot of [...shots].reverse().slice(0, 12)) {
    const cached = shotCache.get(shot.path);
    const item = el("li", { class: `shot${cached?.failed ? " is-broken" : ""}` });
    const thumb = kitButton("", {
      variant: "outline",
      class: "shot-thumb",
      dataset: { action: "open-shot", path: shot.path },
      ariaLabel: shot.caption || shot.path,
      title: shot.caption || shot.path,
    });
    if (cached?.src) {
      thumb.append(el("img", { attrs: { src: cached.src, alt: shot.caption || t("shots.image") }, loading: "lazy" }));
    } else if (cached?.failed) {
      thumb.append(el("span", { class: "shot-broken", textContent: t("shots.missing") }));
    } else {
      thumb.append(el("span", { class: "shot-loading", attrs: { "aria-hidden": "true" } }));
      // One repaint when the whole batch lands, not one per thumbnail: twelve
      // renders of the full panel is what made Overview stall.
      missingShots.push(shot.path);
    }
    const meta = el("div", { class: "shot-meta" });
    meta.append(
      el("span", { class: "shot-caption", textContent: shot.caption || t("shots.untitled"), title: shot.caption || shot.path }),
      el("span", { class: "shot-from", textContent: `@${shot.from} · ${relativeTime(shot.ts)}` }),
    );
    item.append(thumb, meta);
    rail.append(item);
  }
  section.append(rail);
  view.append(section);
  if (missingShots.length > 0) {
    void Promise.all(missingShots.map((path) => loadShot(path))).then(() => render());
  }
}

/**
 * The colony's health, as one word and one colour.
 *
 * This is the number that answers "is this fine right now": anything that
 * needs the user outranks the work itself, and a blocked colony outranks a
 * busy one.
 */
function healthOf(state: ColonySnapshot): { key: "blocked" | "needs" | "working" | "idle" | "closed"; detail: string } {
  const members = Object.values(state.members);
  const failed = members.filter((m) => m.status === "failed");
  const blockedTasks = (state.tasks ?? []).filter((t) => t.status === "review" && t.report?.outcome === "blocked");
  const waiting = pendingQuestions.length;
  const review = (state.tasks ?? []).filter((t) => t.status === "review").length;
  const working = members.filter((m) => m.status === "working" || m.status === "starting");
  if (state.status === "done") return { key: "closed", detail: t("health.closed") };
  if (failed.length > 0 || blockedTasks.length > 0) {
    return { key: "blocked", detail: t("health.blockedDetail", { n: failed.length + blockedTasks.length }) };
  }
  if (waiting + review > 0) return { key: "needs", detail: t("health.needsDetail", { n: waiting + review }) };
  if (working.length > 0) return { key: "working", detail: t("health.workingDetail", { n: working.length }) };
  return { key: "idle", detail: t("health.idle") };
}

/** A horizontal bar: filled part and the rest, no chart junk. */
function bar(fill: number, tone: string, label: string, value: string): HTMLElement {
  const wrap = el("div", { class: "bar-row" });
  wrap.append(el("span", { class: "bar-label", textContent: label }), el("span", { class: "bar-value", textContent: value }));
  const track = el("div", { class: "bar-track", attrs: { role: "img", "aria-label": `${label}: ${value}` } });
  track.append(el("div", { class: `bar-fill is-${tone}`, attrs: { style: `width:${Math.max(0, Math.min(100, fill))}%` } }));
  wrap.append(track);
  return wrap;
}

/** States as one segmented bar: what the colony is made of right now. */
function statesBar(state: ColonySnapshot): HTMLElement {
  const tasks = state.tasks ?? [];
  const parts = [
    { key: "done", n: tasks.filter((t) => t.status === "done").length, tone: "done" },
    { key: "review", n: tasks.filter((t) => t.status === "review").length, tone: "review" },
    { key: "doing", n: tasks.filter((t) => t.status === "doing").length, tone: "doing" },
    { key: "todo", n: tasks.filter((t) => t.status === "todo").length, tone: "todo" },
    { key: "cancelled", n: tasks.filter((t) => t.status === "cancelled").length, tone: "cancelled" },
  ];
  const total = parts.reduce((sum, part) => sum + part.n, 0);
  const wrap = el("div", { class: "states-bar" });
  const track = el("div", { class: "states-track", attrs: { role: "img", "aria-label": t("states.label") } });
  for (const part of parts) {
    if (part.n === 0) continue;
    track.append(el("div", { class: `states-seg is-${part.tone}`, attrs: { style: `flex:${part.n}` } }));
  }
  wrap.append(track);
  const legend = el("div", { class: "states-legend" });
  for (const part of parts) {
    if (part.n === 0) continue;
    legend.append(
      el("span", { class: "states-key" },
        el("span", { class: `states-dot is-${part.tone}`, attrs: { "aria-hidden": "true" } }),
        el("span", { textContent: t(`states.${part.key}`) }),
        el("span", { class: "states-n", textContent: String(part.n) }),
      ),
    );
  }
  void total;
  wrap.append(legend);
  return wrap;
}

/**
 * Posts over time, as one quiet line.
 *
 * It answers "is anything happening", not "how much": no axis, no labels, just
 * the rhythm, so it earns its place as data rather than as ornament.
 */
function activitySpark(state: ColonySnapshot): HTMLElement {
  const wrap = el("div", { class: "spark-row" });
  wrap.append(el("span", { class: "bar-label", textContent: t("spark.label") }), el("span", { class: "bar-value", textContent: String(state.board.length) }));
  const buckets = 28;
  const posts = state.board;
  const counts = new Array<number>(buckets).fill(0);
  if (posts.length > 1) {
    const first = posts[0].ts;
    const last = posts[posts.length - 1].ts;
    const span = Math.max(1, last - first);
    for (const post of posts) {
      const index = Math.min(buckets - 1, Math.floor(((post.ts - first) / span) * buckets));
      counts[index] += 1;
    }
  } else if (posts.length === 1) {
    counts[buckets - 1] = 1;
  }
  const max = Math.max(1, ...counts);
  const width = 240;
  const height = 28;
  const points = counts.map((value, index) => `${(index / (buckets - 1)) * width},${height - (value / max) * (height - 3) - 1.5}`).join(" ");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "spark");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", t("spark.label"));
  svg.setAttribute("preserveAspectRatio", "none");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  line.setAttribute("points", points);
  line.setAttribute("class", "spark-line");
  svg.append(line);
  wrap.append(svg);
  return wrap;
}

/**
 * The signature move: ants crossing the panel.
 *
 * It sits under the numbers, never behind text, and it is the one place the
 * terrarium shows outside the Nest tab.
 */
function antStrip(): HTMLElement {
  const strip = el("div", { class: "ant-strip", attrs: { "aria-hidden": "true" } });
  for (let index = 0; index < 9; index += 1) {
    const ant = el("span", { class: "strip-ant" }, antSprite(index % 3 === 0 ? "amber" : index % 3 === 1 ? "green" : "violet", "walk"));
    ant.style.animationDelay = `${(index * -1.7).toFixed(2)}s`;
    strip.append(ant);
  }
  return strip;
}

/**
 * How much of the planned work is finished.
 *
 * Cancelled tasks are left out of both halves. They were dropped on purpose, and
 * keeping them in the denominator froze the bar below 100% forever: a colony
 * closed with pending work cancels the rest, so its bar could never read
 * complete. Measured in a real run: 4 tasks, 3 done, 1 cancelled, 75% for good.
 */
function taskProgress(tasks: readonly Task[]): { done: number; total: number; percent: number } {
  const planned = tasks.filter((task) => task.status !== "cancelled");
  const done = planned.filter((task) => task.status === "done").length;
  const total = planned.length;
  return { done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
}

function renderOverview(view: HTMLElement, state: ColonySnapshot): void {
  const usage = usageOf(state, state.usage ?? {});
  const health = healthOf(state);
  const tasks = state.tasks ?? [];

  const goal = el("section", { class: "goal-card" });

  // Health leads: it is the one answer to "is this fine right now".
  const head = el("div", { class: "health-head" });
  // Typed as the SDK's own tone, so a new key cannot slip in an invalid one.
  const healthTone: Tone = health.key === "blocked" ? "error" : health.key === "needs" ? "warning" : health.key === "working" ? "success" : health.key === "closed" ? "neutral" : "info";
  const badgeMount = el("span", { class: "health-badge" });
  const label = t(`health.${health.key}`);
  head.append(badgeMount);
  // "Cerrada" and "En reposo" carry no detail of their own; printing the label
  // again read as a duplicated card.
  if (health.detail && health.detail !== label) {
    head.append(el("p", { class: "health-detail", textContent: health.detail }));
  }
  mountBadge(badgeMount, { label: t(`health.${health.key}`), tone: healthTone });
  goal.append(head);

  // The goal, without a kicker above it: the heading carries its own weight.
  const goalTitle = state.plan.title || state.plan.goal || t("overview.noGoal");
  const goalLine = state.plan.line;
  const headText = el(
    "div",
    { class: "goal-head" },
    el("p", {
      class: `goal-title${state.plan.title || state.plan.goal ? "" : " is-empty"}`,
      textContent: goalTitle,
      title: state.plan.goal || goalTitle,
    }),
    goalLine ? el("p", { class: "goal-line", textContent: goalLine, title: goalLine }) : null,
  );
  goal.append(headText);

  // Two real charts and one rhythm line: progress, states, activity.
  const charts = el("div", { class: "goal-charts" });
  const progressMount = el("div", { class: "progress-mount" });
  const progress = taskProgress(tasks);
  mountProgress(progressMount, {
    value: progress.percent,
    tone: "success",
    label: `${t("chart.progress")} · ${progress.done}/${progress.total}`,
  });
  charts.append(progressMount, statesBar(state), activitySpark(state));
  goal.append(charts);

  const metrics = el("div", { class: "metrics" });
  metrics.append(
    el("span", { class: "metric" }, el("strong", { textContent: String(state.counts.active) }), t("metrics.active")),
    el("span", { class: "metric" }, el("strong", { textContent: String(state.counts.waiting) }), t("metrics.waiting")),
    el("span", { class: "metric" }, el("strong", { textContent: String(state.counts.posts) }), t("metrics.posts")),
    el("span", {
      class: "metric usage",
      // A colony with no recorded baseline cannot separate its own spend from
      // the chat it was started from: say so, rather than present the total as
      // the colony's.
      title: usage.lifetime ? t("usage.lifetimeHint") : t("usage.hint"),
      attrs: { "aria-label": usage.lifetime ? t("usage.lifetimeHint") : t("usage.hint") },
    },
      el("strong", { textContent: formatCost(usage.cost) }),
      // The label for the cached part comes from the dictionary, so the sentence
      // and the label cannot drift apart in any of the sixteen locales.
      t("usage.tokens", {
        n: formatTokens(usage.input + usage.cacheRead),
        pct: String(Math.round(usage.cacheRate * 100)),
        cached: t("usage.cached"),
      }),
      usage.lifetime ? el("span", { class: "metric-note", textContent: t("usage.lifetime") }) : null,
    ),
  );
  goal.append(metrics);

  // What the colony runs on, in one line. Editing lives in Settings; this
  // only says what is true right now.
  const runOn = state.models;
  const queenModel = runOn?.queen ? formatModelRef(runOn.queen) : state.queen?.model || "";
  const workerModel = runOn?.worker
    ? formatModelRef(runOn.worker)
    : runOn?.queen
      ? formatModelRef(runOn.queen)
      : state.queen?.model || "";
  if (queenModel) {
    goal.append(
      el("div", { class: "runon" },
        el("span", { class: "runon-key", textContent: t("models.queen") }),
        el("span", { class: "runon-value", textContent: queenModel }),
        el("span", { class: "runon-key", textContent: t("models.workers") }),
        el("span", { class: "runon-value", textContent: workerModel || queenModel }),
      ),
    );
  }

  // The one signature move, below the data and never behind it.
  goal.append(antStrip());
  view.append(goal);
  // A pending question outranks everything below it: work is blocked on it.
  renderQueue(view, state);
  renderRunning(view, state);
  renderShots(view, state);

  const plan = el("section", { class: "section" });
  plan.append(el("h2", { textContent: state.tasks.length > 0 ? t("overview.tasks") : t("overview.plan") }));
  const taskList = state.tasks ?? [];
  if (taskList.length > 0) {
    const planned = taskProgress(taskList);
    const row = el("div", { class: "progress-row" });
    row.append(
      el("span", { textContent: t("overview.progress", { done: planned.done, total: planned.total }) }),
      el("span", { class: "progress-track" }, el("span", { class: "progress-fill", attrs: { style: `width:${planned.percent}%` } })),
    );
    plan.append(row);
  }
  if (taskList.length > 0) {
    plan.append(taskRows(taskList));
  } else if (state.plan.steps.length === 0) {
    plan.append(el("p", { class: "muted", textContent: t("overview.noPlan") }));
  } else {
    const list = el("ul", { class: "plan" });
    for (const step of state.plan.steps) {
      const icon = svgIcon(step.status);
      const item = el("li", { class: `plan-step is-${step.status}` });
      item.append(icon, el("span", { class: "sr-only", textContent: t(`plan.status.${step.status}`) }), el("span", { class: "plan-title", textContent: step.title }));
      if (step.owner) item.append(el("span", { class: "plan-owner", textContent: `@${step.owner}` }));
      list.append(item);
    }
    plan.append(list);
  }
  view.append(plan);

  const recent = el("section", { class: "section" });
  recent.append(el("h2", { textContent: t("overview.recent") }));
  const posts = state.board.slice(-3);
  if (posts.length === 0) recent.append(el("p", { class: "muted", textContent: t("overview.noPosts") }));
  for (const post of posts) recent.append(postRow(post, state, true));
  view.append(recent);

  const actions = el("section", { class: "section run-actions" });
  actions.append(el("h2", { textContent: t("overview.run") }));
  const runRow = el("div", { class: "run-row" });
  if (state.status === "done") {
    runRow.append(
      el("p", { class: "muted", textContent: t("overview.done") }),
      kitButton(t("overview.newColony"), { variant: "secondary", size: "sm", dataset: { action: "reset-colony" } }),
    );
  } else if (pendingFinish) {
    runRow.append(
      el("p", { class: "muted", textContent: t("finish.confirm") }),
      kitButton(t("finish.confirmAction"), { variant: "destructive", size: "sm", dataset: { action: "finish-colony" } }),
      kitButton(t("actions.cancel"), { variant: "ghost", size: "xs", dataset: { action: "cancel-finish" } }),
    );
  } else {
    runRow.append(
      el("p", { class: "muted", textContent: t("finish.hint") }),
      kitButton(t("finish.action"), { variant: "secondary", size: "sm", dataset: { action: "finish-colony" } }),
    );
  }
  actions.append(runRow);
  view.append(actions);
}

function searchBar(id: string, placeholder: string, value: string): HTMLElement {
  const bar = el("div", { class: "list-toolbar" });
  const wrap = el("div", { class: "search-wrap" });
  const field = mountSearchField(wrap, {
    value,
    placeholder,
    label: placeholder,
    onChange: (next) => {
      // A search field shows what is typed, but its props still need the value:
      // without it a later update restores the old query and the list is
      // filtered by one thing while the box shows another.
      field.update({ value: next });
      if (id === "board-search") {
        boardQuery = next;
        filterBoardRows();
      } else {
        membersQuery = next;
        filterMembers();
      }
    },
  });
  bar.append(wrap);
  return bar;
}

function renderBoard(view: HTMLElement, state: ColonySnapshot): void {
  if (state.board.length === 0) {
    view.append(
      el(
        "div",
        { class: "empty small" },
        antMark(38, "empty-mark small"),
        el("h2", { textContent: t("board.emptyTitle") }),
      ),
    );
    return;
  }
  // Following the tail is right while the colony works and new posts arrive.
  // When it is idle the board must hold still: a page that scrolls itself
  // every ten seconds is unreadable.
  const active = state.counts.active > 0;
  // -1 means this is the first paint of the board. Every post is "new" then,
  // and following the tail opened the panel in the middle of the conversation:
  // measured at post 8 of 18 on first render. Opening at the top is where a
  // reader starts; only posts that arrive after that pull the view down.
  const firstPaint = lastBoardLength < 0;
  const grew = !firstPaint && state.board.length > lastBoardLength;
  lastBoardLength = state.board.length;
  const nearBottom = view.scrollHeight - view.scrollTop - view.clientHeight < 160;
  const shell = el("section", { class: "list-shell" });
  shell.append(searchBar("board-search", t("board.search"), boardQuery));
  const list = el("div", { class: "board" });
  // A run: consecutive posts by the same author. Every row stays its own row,
  // because each carries its own time and mentions; the repeated name and sprite
  // are dropped and a thin line joins them, so a long stretch reads as one voice
  // without hiding what each post says.
  let previousFrom: string | null = null;
  for (const post of state.board) {
    const row = postRow(post, state, false);
    if (post.from === previousFrom) row.classList.add("is-continuation");
    previousFrom = post.from;
    row.dataset.search = `${fromLabel(post)} ${displayPostText(post, t)} ${post.text}`.toLowerCase();
    list.append(row);
  }
  shell.append(list);
  shell.append(el("p", { id: "board-no-results", class: "empty-inline", textContent: t("board.noMatches"), hidden: true }));
  view.append(shell);
  filterBoardRows();
  if (active && grew && nearBottom) requestAnimationFrame(() => view.scrollTo({ top: view.scrollHeight }));
  view.style.scrollPaddingTop = "52px";
}

function postRow(post: Post, state: ColonySnapshot, compact: boolean): HTMLElement {
  const row = el("article", { class: `post kind-${post.kind}${compact ? " compact" : ""}` });
  const meta = el("div", { class: "post-meta" });
  // What this post answers, when it is certain, goes before the author. It used
  // to sit after the name and before the trail, so the row read "↳ #3 — @all":
  // the answer mark looked like the start of the trail and the trail looked like
  // it ran from the answered post to the targets. It is a separate statement
  // about the post, so it comes first, the way "in reply to" does everywhere.
  const answers = replyTarget(post, state.board);
  if (answers) {
    meta.append(
      el("span", {
        class: "post-reply-to",
        textContent: t("post.repliesTo", { n: answers.seq }),
        title: t("post.repliesToFull", { n: answers.seq, who: fromLabel(answers) }),
      }),
    );
  }
  meta.append(
    postAvatar(post),
    el("span", { class: `post-from from-${post.from === "queen" || post.from === "panel" ? "lead" : "worker"}`, textContent: fromLabel(post) }),
  );
  const targets = post.mentions.filter((name) => name !== "queen" || post.from !== "queen");
  if (targets.length > 0) {
    // The trail: the author, a line in the author's own colour, and the people
    // the post is addressed to. The graph draws an address as a coloured edge,
    // and this is the same address in a row. The colour is the author's; the
    // edge state (done, sent, waiting) is not repeated here because the board
    // does not derive it, and claiming it would be a second answer to a question
    // the graph already answers.
    meta.append(el("span", { class: `post-trail trail-${trailColor(post)}`, attrs: { "aria-hidden": "true" } }));
    for (const name of targets.slice(0, 3)) meta.append(el("span", { class: "post-to", textContent: name === "all" ? "@all" : `@${name}` }));
    if (targets.length > 3) meta.append(el("span", { class: "post-to", textContent: `+${targets.length - 3}` }));
  }
  meta.append(el("span", { class: "post-seq", textContent: `#${post.seq}` }));
  if (post.kind !== "post") meta.append(el("span", { class: "post-kind", textContent: t(`post.kind.${post.kind}`) }));
  meta.append(el("time", { class: "post-time", textContent: relativeTime(post.ts), title: fullTime(post.ts) }));
  row.append(meta);
  // Screenshot lines are a convention for the panel, not prose for the reader:
  // the timeline shows them, so the post only says how many it carries.
  const shots = parseShots(post.text);
  const text = displayPostText(post, t, shots.length > 0);
  const body = el("div", { class: `post-text${text.length > 700 && !compact ? " is-clamped" : ""}` });
  appendRich(body, text);
  row.append(body);
  if (shots.length > 0) {
    row.append(
      kitButton(shots.length === 1 ? t("shots.inPost.one") : t("shots.inPost.other", { n: shots.length }), {
        variant: "outline",
        size: "xs",
        dataset: { action: "show-shot", path: shots[0].path },
        title: shots.map((shot) => shot.caption || shot.path).join("\n"),
      }),
    );
  }
  if (text.length > 700 && !compact) {
    row.append(
      kitButton(t("board.more"), { variant: "ghost", size: "xs", dataset: { action: "expand-post" } }),
    );
  }
  return row;
}

function shortModel(model: string): string {
  const [ref, effort] = model.split("#", 2);
  const name = ref.slice(ref.indexOf("/") + 1);
  return effort ? `${name} · ${effort}` : name;
}

/**
 * One roster row.
 *
 * Every column has a fixed width so the rows read as a table: sprite, handle,
 * role, state, task, model. The queen is the same row with a crown sprite and
 * no role chip, not a different box.
 */
/**
 * One member, shaped like the native pane's row: a 50px avatar on the left and
 * everything else stacked in a column on the right — name and status on the
 * first line, the role under it, then what they are doing. The six-column
 * table put every fact on one line and read as a spreadsheet, not a roster.
 */
function memberRow(member: Member, state: ColonySnapshot, queen: boolean): HTMLElement {
  const retired = member.status === "retired" || member.status === "stopped";
  const row = el("article", {
    class: `member${queen ? " is-queen" : ""}${retired ? " is-retired" : ""}`,
    dataset: { action: "open", session: member.sessionID },
    attrs: { role: "button", tabindex: "0", "aria-label": `@${member.name}, ${statusLabel(member)}` },
  });
  row.dataset.search = `${member.name} ${member.role} ${member.status} ${member.model ?? ""} ${member.task ?? ""} ${member.lastReport ?? ""}`.toLowerCase();

  const task = member.taskID ? state.tasks.find((item) => item.id === member.taskID) : undefined;
  const activity = member.lastReport || task?.title || member.task || "";

  const avatar = el("span", { class: "member-avatar", attrs: { "aria-hidden": "true" } },
    queen ? queenSprite("md") : memberSprite(member, "md"),
    retired ? null : el("i", { class: `member-dot tone-${statusTone(member.status)}` }),
  );

  const col = el("div", { class: "member-col" });

  const head = el("header", { class: "member-head" });
  const who = el("span", { class: "member-who" });
  who.append(
    el("span", { class: "member-handle", textContent: queen ? "@queen" : `@${member.name}` }),
    el("span", { class: `member-stat tone-${statusTone(member.status)}`, textContent: statusLabel(member) }),
  );
  const meta = el("span", { class: "member-meta" });
  const bits: string[] = [];
  if (member.model) bits.push(shortModel(member.model));
  if (member.updatedAt) bits.push(relativeTime(member.updatedAt));
  if (bits.length > 0) meta.textContent = bits.join(" · ");
  head.append(who, meta);
  col.append(head);

  const role = queen ? t("members.role.queen") : roleLabel(member.role);
  if (role) col.append(el("div", { class: "member-role", textContent: role }));

  if (activity) {
    col.append(el("div", { class: "member-now", textContent: activity, title: activity }));
  }

  row.append(avatar, col);

  // A retired worker keeps one action: the way back. It is the only place the
  // undo exists, and the member row is where the mistake is noticed.
  // The row is a three-column grid: sprite, body, action. The action used to be
  // appended to the body column, so it stacked under the text on one row and the
  // third column stayed empty on every other, which is why "Retirar" looked
  // detached far to the right. It goes in its own column now.
  if (!queen && retired && member.status === "retired" && member.beforeRetire) {
    const back = el("div", { class: "member-actions" });
    back.append(
      kitButton(t("retire.undo"), {
        variant: "secondary",
        size: "xs",
        dataset: { action: "unretire", member: member.name },
      }),
    );
    row.append(back);
  }

  if (!queen && !retired) {
    // The action goes inside the column, not beside the avatar: a fourth grid
    // child with no track of its own landed outside the row entirely.
    const actions = el("div", { class: "member-actions" });
    if (pendingRetire === member.name) {
      // The armed state used to change nothing on screen, so the second click
      // that retires a worker was invisible. It says what will happen and
      // offers the way out, the same shape "Cerrar colonia" uses.
      actions.append(
        el("span", { class: "member-confirm", textContent: t("retire.confirm", { name: member.name }) }),
        kitButton(t("actions.retire"), {
          variant: "destructive",
          size: "xs",
          class: "member-retire",
          dataset: { action: "retire", member: member.name },
          ariaLabel: `${t("retire.confirmAction")} @${member.name}`,
        }),
        kitButton(t("actions.cancel"), {
          variant: "ghost",
          size: "xs",
          dataset: { action: "cancel-retire" },
        }),
      );
    } else {
      actions.append(
        kitButton(t("actions.retire"), {
          variant: "ghost",
          size: "xs",
          class: "member-retire",
          dataset: { action: "retire", member: member.name },
          ariaLabel: `${t("actions.retire")} @${member.name}`,
        }),
      );
    }
    row.append(actions);
  }
  return row;
}

function renderMembers(view: HTMLElement, state: ColonySnapshot): void {
  const shell = el("section", { class: "list-shell" });
  shell.append(searchBar("members-search", t("members.search"), membersQuery));

  if (state.queen) {
    shell.append(
      memberRow(
        {
          name: "queen",
          role: "queen",
          sessionID: state.queen.sessionID,
          agent: "colony-queen",
          model: state.queen.model,
          task: state.plan.goal,
          // The queen is the session the user is in. It is never retired:
          // closing the run ends the work, not the session.
          status: "waiting",
          createdAt: 0,
          updatedAt: 0,
        },
        state,
        true,
      ),
    );
  } else {
    shell.append(el("div", { class: "empty-inline", textContent: t("members.noQueen") }));
  }

  const members = Object.values(state.members);
  if (members.length === 0) {
    shell.append(el("div", { class: "empty-inline", textContent: t("members.noWorkers") }));
    view.append(shell);
    return;
  }

  const active = members.filter((member) => member.status !== "retired" && member.status !== "stopped");
  const retired = members.filter((member) => member.status === "retired" || member.status === "stopped");
  const list = el("section", { class: "members" });
  if (active.length > 0) {
    list.append(el("div", { class: "members-group" }, el("span", { class: "members-label", textContent: `${t("members.active")} ${active.length}` })));
    for (const member of active) list.append(memberRow(member, state, false));
  }
  if (retired.length > 0) {
    const details = el("details", { class: "retired-group" });
    details.open = retired.length <= 10;
    details.append(el("summary", { class: "members-label", textContent: `${t("members.retired")} ${retired.length}` }));
    for (const member of retired) details.append(memberRow(member, state, false));
    list.append(details);
  }
  shell.append(list, el("p", { id: "members-no-results", class: "empty-inline", textContent: t("members.noMatches"), hidden: true }));
  view.append(shell);
  filterMembers();
}

function graphIcon(name: "play" | "pause" | "start" | "prev" | "next" | "download" | "plus" | "minus" | "fit" | "close" | "search", size = 15): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const add = (tag: "path" | "rect" | "circle", attrs: Record<string, string>): void => {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    svg.append(node);
  };
  if (name === "play") add("path", { d: "M5 3.3v9.4L12.4 8Z", fill: "currentColor", stroke: "none" });
  else if (name === "pause") {
    add("rect", { x: "4.2", y: "3.2", width: "2.7", height: "9.6", rx: "0.7", fill: "currentColor", stroke: "none" });
    add("rect", { x: "9.1", y: "3.2", width: "2.7", height: "9.6", rx: "0.7", fill: "currentColor", stroke: "none" });
  } else if (name === "start") {
    add("rect", { x: "3.4", y: "3.2", width: "1.5", height: "9.6", rx: "0.5", fill: "currentColor", stroke: "none" });
    add("path", { d: "M12.8 3.4 6.4 8l6.4 4.6Z", fill: "currentColor", stroke: "none" });
  } else if (name === "prev") add("path", { d: "M10.4 3.5 5.4 8l5 4.5" });
  else if (name === "next") add("path", { d: "m5.6 3.5 5 4.5-5 4.5" });
  else if (name === "download") {
    add("path", { d: "M8 2.8v7.1m0 0 2.7-2.7M8 9.9 5.3 7.2" });
    add("path", { d: "M3.2 11.6v1.4h9.6v-1.4" });
  } else if (name === "plus") {
    add("path", { d: "M8 3.4v9.2M3.4 8h9.2" });
  } else if (name === "minus") add("path", { d: "M3.4 8h9.2" });
  else if (name === "fit") {
    add("path", { d: "M3.2 6V3.2H6M10 3.2h2.8V6M12.8 10v2.8H10M6 12.8H3.2V10" });
  } else if (name === "close") add("path", { d: "m4.3 4.3 7.4 7.4M11.7 4.3l-7.4 7.4" });
  else if (name === "search") {
    add("circle", { cx: "7.1", cy: "7.1", r: "3.8" });
    add("path", { d: "m10.1 10.1 2.7 2.7" });
  }
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("fill", "none");
  return svg;
}

function graphButton(action: string, icon: ReturnType<typeof graphIcon>, label: string, extra = ""): HTMLButtonElement {
  // Icon-only kit button: the SVG rides as a child and the label is the
  // accessible name only, so the glyph carries the meaning visually.
  return kitButton("", {
    variant: "ghost",
    size: "xs",
    class: `icon-btn${extra ? ` ${extra}` : ""}`,
    dataset: { graphAction: action },
    ariaLabel: label,
    title: label,
    children: [icon],
  });
}

function stopReplay(): void {
  if (replayTimer) clearTimeout(replayTimer);
  replayTimer = null;
  replayPlaying = false;
}

function replayMax(): number {
  return snapshot?.board.length ?? 0;
}

function isLive(): boolean {
  return replayCount === null || replayCount >= replayMax();
}

function setReplayCount(next: number): void {
  const max = replayMax();
  replayCount = max > 0 && next >= max ? null : Math.max(0, Math.min(next, max));
}

function scheduleReplay(): void {
  if (replayTimer) clearTimeout(replayTimer);
  replayTimer = null;
  if (!replayPlaying || !snapshot) return;
  const board = snapshot.board;
  const count = replayCount ?? board.length;
  if (count >= board.length) {
    replayPlaying = false;
    replayCount = null;
    paintGraph();
    return;
  }
  const current = board[count];
  const previous = board[count - 1];
  const base = pacing === "real" && current && previous ? Math.min(2600, Math.max(160, current.ts - previous.ts)) : 700;
  const delay = Math.max(40, Math.round(base / speed));
  replayTimer = setTimeout(() => {
    replayTimer = null;
    if (!replayPlaying || !snapshot) return;
    const next = (replayCount ?? 0) + 1;
    replayCount = next >= snapshot.board.length ? null : next;
    if (replayCount === null) replayPlaying = false;
    paintGraph();
    if (replayPlaying) scheduleReplay();
  }, delay);
}

function toggleReplay(): void {
  if (replayPlaying) {
    stopReplay();
    paintGraph();
    return;
  }
  if (!snapshot || snapshot.board.length === 0) return;
  if (replayCount === null || replayCount >= snapshot.board.length) replayCount = 0;
  replayPlaying = true;
  paintGraph();
  scheduleReplay();
}

function stepReplay(delta: number): void {
  stopReplay();
  const current = replayCount ?? replayMax();
  setReplayCount(current + delta);
  graphFitPending = false;
  paintGraph();
}

function setGraphMode(mode: GraphMode): void {
  if (graphMode === mode) return;
  graphMode = mode;
  graphDetail = null;
  graphFitPending = true;
  saveGraphPrefs();
  render();
}

function applyGraphTransform(): void {
  const world = root.querySelector<HTMLElement>("#graph-world");
  if (!world) return;
  world.style.transform = `translate(${graphPanX.toFixed(2)}px, ${graphPanY.toFixed(2)}px) scale(${graphZoom.toFixed(3)})`;
}

function fitGraphStage(): void {
  const stage = root.querySelector<HTMLElement>("#graph-stage");
  if (!stage || graphWorldWidth <= 0 || graphWorldHeight <= 0) return;
  // `contentRect` excludes borders and the scrollbar; `getBoundingClientRect`
  // includes them. Mixing the two made the observer see a different width from
  // the one the fit recorded, so every resize looked like a change and the fit
  // ran with a box 2px wider than the content it had to fill. The fit measures
  // the content box, which is what the layout actually gives it.
  const contentWidth = stage.clientWidth;
  const contentHeight = stage.clientHeight;
  if (contentWidth < 20 || contentHeight < 20) return;
  const pad = 28;
  // A chamber's name hangs below its hex, outside the world box the model
  // declares, so the pan below reserves a gutter for it.
  const labelGutter = 24;
  const padTop = pad;
  const padBottom = pad + labelGutter;
  const byWidth = (contentWidth - pad * 2) / graphWorldWidth;
  // Scale by width and let the height run.
  //
  // This used to be `Math.min(byWidth, byHeight * 1.02)`, which is fitting by
  // height, and it is why the nest sat at the 0.6 floor at every width: the
  // world is 1019x1050, the stage is 749x439, so byHeight is 0.34 and the clamp
  // always won. Widening the panel changed nothing, and the second chamber
  // drifted off to the right. The comment above already said "fill the width
  // and let the height run"; now the code agrees, and the stage scrolls.
  // No minimum of 0.6 here. That floor was compensation for the old fit, which
  // scaled by height and shrank the nest to a speck. With the fit by width it
  // is actively wrong: on a 439px stage `byWidth` is 0.376, the floor lifted it
  // to 0.6, and the world rendered 611px wide inside 439 — the horizontal
  // scrollbar the user saw on load. `byWidth` already ensures the nest fits; the
  // clamp only keeps it within the range manual zoom supports.
  graphZoom = Math.max(0.28, Math.min(2.2, byWidth));
  // Centre on the scaled world. This used to compute `graphPanX` twice, the
  // first assignment dead: the leftover is gone, so the two axes are computed
  // the same way and a reader does not have to work out which one wins.
  const scaledW = graphWorldWidth * graphZoom;
  const scaledH = graphWorldHeight * graphZoom;
  graphPanX = scaledW <= contentWidth - pad * 2
    ? (contentWidth - scaledW) / 2
    : pad - (scaledW - contentWidth + pad) / 2;
  // When the nest is taller than the stage, the pan must not go negative:
  // a negative translate moves the world above the stage's scroll origin, and
  // no amount of scrolling can bring it back. The stage scrolls instead, so
  // the nest starts at the top padding and the rest is one scroll away.
  graphPanY = scaledH <= contentHeight - padTop - padBottom
    ? padTop + (contentHeight - padTop - padBottom - scaledH) / 2
    : padTop;
  // Remember the width this fit was computed for. It is what tells a later
  // resize whether the fit is still valid.
  graphFitWidth = contentWidth;
  graphFitPending = false;
  applyGraphTransform();
}

function zoomGraphAt(clientX: number, clientY: number, factor: number): void {
  const stage = root.querySelector<HTMLElement>("#graph-stage");
  if (!stage) return;
  const rect = stage.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const worldX = (x - graphPanX) / graphZoom;
  const worldY = (y - graphPanY) / graphZoom;
  const next = Math.max(0.28, Math.min(2.8, graphZoom * factor));
  graphPanX = x - worldX * next;
  graphPanY = y - worldY * next;
  graphZoom = next;
  applyGraphTransform();
}

function zoomGraphCenter(factor: number): void {
  const stage = root.querySelector<HTMLElement>("#graph-stage");
  if (!stage) return;
  const rect = stage.getBoundingClientRect();
  zoomGraphAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
}

function renderGraph(view: HTMLElement, state: ColonySnapshot): void {
  graphResizeObserver?.disconnect();
  graphResizeObserver = null;
  if (!snapshot) return;
  const max = state.board.length;
  if (replayCount !== null && replayCount > max) replayCount = max;
  if (replayCount === null && replayPlaying) stopReplay();

  const rootSection = el("section", { class: "graph", attrs: { "aria-label": t("tabs.graph") } });
  const top = el("div", { class: "graph-top" });
  const replay = el("div", { class: "replay-bar" });
  const start = graphButton("replay-start", graphIcon("start"), t("graph.replayStart"));
  const prev = graphButton("replay-prev", graphIcon("prev"), t("graph.replayPrev"));
  const play = graphButton("replay-toggle", graphIcon(replayPlaying ? "pause" : "play"), replayPlaying ? t("graph.replayPause") : t("graph.replayPlay"), "play");
  play.id = "replay-toggle";
  const next = graphButton("replay-next", graphIcon("next"), t("graph.replayNext"));
  const slider = el("input", {
    id: "replay-slider",
    class: "replay-slider",
    type: "range",
    min: "0",
    max: String(Math.max(1, max)),
    step: "1",
    value: String(replayCount ?? max),
    attrs: { "aria-label": t("graph.meta", { posts: replayCount ?? max, span: formatSpan(timelineSpan(visiblePosts(state, replayCount)).ms) }) },
  });
  if (max === 0) slider.disabled = true;
  const live = kitButton("", {
    variant: "ghost",
    size: "xs",
    id: "replay-live",
    class: `live-btn${isLive() ? " is-live" : ""}`,
    dataset: { graphAction: "replay-live" },
    ariaLabel: t("graph.replayLive"),
    title: t("graph.replayLive"),
    children: [
      el("span", { class: "live-dot", attrs: { "aria-hidden": "true" } }),
      el("span", { textContent: t("graph.live") }),
    ],
  });
  // Pacing and speed live with the scrubber they govern. They are appended
  // here, after the playback controls, because they are built further down.
  replay.append(start, prev, play, next, slider, live);
  top.append(replay);

  const metaRow = el("div", { class: "graph-meta-row" });
  const meta = el("span", { id: "replay-meta", class: "graph-meta" });
  metaRow.append(meta);
  const zoomMini = el("div", { class: "graph-zoom-mini" });
  zoomMini.append(
    graphButton("graph-zoom-out", graphIcon("minus", 13), t("graph.zoomOut")),
    graphButton("graph-zoom-in", graphIcon("plus", 13), t("graph.zoomIn")),
    graphButton("graph-fit", graphIcon("fit", 13), t("graph.fit")),
  );
  metaRow.append(zoomMini);
  top.append(metaRow);
  rootSection.append(top);

  // Two fixed rows, so the toolbar's height does not change with the mode or
  // the locale: modes and toggles on the first, replay controls on the second.
  const toolbar = el("div", { class: "graph-toolbar" });
  const modesRow = el("div", { class: "graph-toolbar-row graph-toolbar-modes" });
  const controlsRow = el("div", { class: "graph-toolbar-row graph-toolbar-controls" });
  toolbar.append(modesRow, controlsRow);
  const modes = el("div", { class: "segmented", attrs: { role: "group", "aria-label": t("tabs.graph") } });
  for (const mode of ["nest", "mentions"] as const) {
    const button = kitButton(t(mode === "nest" ? "graph.nest" : "graph.mentions"), {
      variant: "ghost",
      size: "sm",
      class: `segment${graphMode === mode ? " is-active" : ""}`,
      dataset: { graphAction: "graph-mode", mode },
      pressed: graphMode === mode,
    });
    modes.append(button);
  }
  modesRow.append(modes);

  // The kit owns its own `checked` state: calling `onChange` tells us, not it.
  // Without `update()` the switch keeps painting the old value, so the second
  // click sends the same value again and the two states drift apart. Each
  // handle is kept so the switch is told what the new value is.
  const hideLabel = el("div", { class: "switch", id: "graph-hide-inactive" });
  hideInactiveHandle = mountSwitch(hideLabel, {
    label: t("graph.hideInactive"),
    checked: hideInactive,
    onChange: (next) => {
      hideInactive = next;
      hideInactiveHandle?.update({ checked: next });
      graphFitPending = true;
      saveGraphPrefs();
      paintGraph();
    },
  });
  const allLabel = el("div", { class: "switch", id: "graph-expand-all" });
  // With no `@all` post there is nothing to expand, and an enabled switch that
  // does nothing reads as a broken control. It stays visible, disabled, with
  // the reason in its title, so the feature is still discoverable.
  const hasBroadcasts = (snapshot?.board ?? []).some((post) => post.mentions.includes("all"));
  expandAllHandle = mountSwitch(allLabel, {
    label: t("graph.expandAll"),
    checked: expandAll,
    disabled: !hasBroadcasts,
    onChange: (next) => {
      expandAll = next;
      expandAllHandle?.update({ checked: next });
      graphFitPending = true;
      saveGraphPrefs();
      paintGraph();
    },
  });
  // The kit's button is the element the pointer reaches; the mount is only a
  // container, so a title set there is never shown.
  const allButton = allLabel.querySelector<HTMLElement>(".oc-sdk-check");
  if (allButton) allButton.title = hasBroadcasts ? t("graph.expandAllHint") : t("graph.expandAllEmpty");

  if (graphMode === "mentions") {
    // Their own row: glued to the segmented control they read as a third tab.
    const togglesRow = el("div", { class: "graph-toolbar-toggles" });
    togglesRow.append(hideLabel, allLabel);
    // Between the modes and the replay row. Appending would put it last,
    // below the export button.
    toolbar.insertBefore(togglesRow, controlsRow);
  }

  controlsRow.append(el("div", { class: "graph-spacer" }));

  // The panel runs in a sandboxed iframe without `allow="fullscreen"`, so the
  // browser refuses requestFullscreen(). What the user wants is a bigger
  // graph, so this grows the stage to the whole panel instead.
  const fsButton = kitButton(t(graphFocused ? "graph.focusExit" : "graph.focus"), {
    variant: "secondary",
    size: "sm",
    class: "graph-focus",
    dataset: { graphAction: "graph-focus" },
    pressed: graphFocused,
  });
  controlsRow.append(fsButton);
  // The label carries the text; children carry only the icon. Giving both a
  // text node printed the caption twice.
  const exportButton = kitButton(t("graph.export"), {
    variant: "secondary",
    size: "sm",
    class: "graph-export",
    dataset: { graphAction: "export-gif" },
    title: snapshot?.board.length ? t("graph.export") : t("graph.noPosts"),
    children: [graphIcon("download", 14)],
  });
  exportButton.disabled = state.board.length === 0 || graphExportBusy;
  if (graphExportBusy) {
    const label = exportButton.querySelector("span");
    if (label) label.textContent = t("graph.exporting", { p: graphExportProgress });
  }
  controlsRow.append(exportButton);
  rootSection.append(toolbar);

  document.body.classList.toggle("graph-focused", graphFocused);
  const stage = el("div", { id: "graph-stage", class: "graph-stage", attrs: { role: "application", "aria-label": t("tabs.graph"), tabindex: "0" } });
  // The nest is a place, not a diagram: a sand floor, a light from above and
  // chamber walls under the ants. It is a background layer so pan/zoom and the
  // GIF exporter keep working on the world above it.
  const habitat = el("div", { id: "graph-habitat", class: "graph-habitat", attrs: { "aria-hidden": "true" } });
  habitat.append(
    el("div", { class: "habitat-glow" }),
    el("div", { class: "habitat-floor" }),
  );
  const world = el("div", { id: "graph-world", class: "graph-world" });
  const edges = document.createElementNS("http://www.w3.org/2000/svg", "svg") as SVGSVGElement;
  edges.setAttribute("id", "graph-edges");
  edges.setAttribute("class", "graph-edges");
  edges.setAttribute("aria-hidden", "true");
  const nodes = el("div", { id: "graph-nodes", class: "graph-nodes" });
  world.append(edges, nodes);
  const empty = el("div", { id: "graph-empty", class: "graph-empty", hidden: state.board.length > 0 });
  empty.append(antMark(34, "empty-mark small"), el("p", { textContent: t("graph.noPosts") }));
  const detail = el("div", { id: "graph-detail", class: "graph-detail", hidden: true });
  stage.append(habitat, world, empty, detail);
  rootSection.append(stage);

  const legend = el("div", { id: "graph-legend", class: "graph-legend" });
  rootSection.append(legend);
  view.append(rootSection);

  // Refit on a width change, and only on a width change.
  //
  // Fitting writes `world.style.transform`, which changes what the stage
  // contains; observing the stage's *size* therefore re-enters this callback.
  // An earlier version refitted on every entry and closed that loop: a pinned
  // core and a heap that grew until the frame died. Comparing the width this
  // fit was computed for against the observed width breaks it: the transform
  // changes the scroll extent, never the stage's client width, so a refit
  // cannot schedule another one.
  //
  // Width is also the only axis that matters here: the fit scales by width and
  // lets the height run, which is why a taller window needs no recompute.
  const observer = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width ?? stage.clientWidth;
    if (graphFitPending) return;
    if (Math.abs(width - graphFitWidth) < 4) {
      // Same width: the fit is still valid, so only the pan is reapplied.
      applyGraphTransform();
      return;
    }
    fitGraphStage();
  });
  observer.observe(stage);
  graphResizeObserver = observer;
  if (graphWorldWidth > 0 && !graphFitPending) applyGraphTransform();
  else graphFitPending = true;
  requestAnimationFrame(() => {
    if (tab === "graph" && graphFitPending) fitGraphStage();
  });
  paintGraph();
}

function paintGraph(): void {
  const state = snapshot;
  const stage = root.querySelector<HTMLElement>("#graph-stage");
  const world = root.querySelector<HTMLElement>("#graph-world");
  const edgesLayer = root.querySelector<SVGSVGElement>("#graph-edges");
  const nodesLayer = root.querySelector<HTMLElement>("#graph-nodes");
  const meta = root.querySelector<HTMLElement>("#replay-meta");
  const slider = root.querySelector<HTMLInputElement>("#replay-slider");
  if (!state || !stage || !world || !edgesLayer || !nodesLayer) return;

  const max = state.board.length;
  if (replayCount !== null && replayCount > max) replayCount = max;
  const count = replayCount ?? max;
  const posts = visiblePosts(state, replayCount);
  const span = formatSpan(timelineSpan(posts).ms);
  const availableWidth = stage.clientWidth || graphLayoutWidth || 940;
  graphLayoutWidth = availableWidth;
  const model = buildGraph(state, posts, graphMode, {
    hideInactive,
    expandAll,
    otherLabel: t("graph.other"),
    availableWidth,
  });

  graphWorldWidth = model.width;
  graphWorldHeight = model.height;
  world.style.width = `${model.width}px`;
  world.style.height = `${model.height}px`;
  edgesLayer.setAttribute("viewBox", `0 0 ${model.width} ${model.height}`);
  edgesLayer.setAttribute("width", String(model.width));
  edgesLayer.setAttribute("height", String(model.height));
  edgesLayer.textContent = "";
  nodesLayer.textContent = "";

  if (model.mode === "nest") {
    // Tunnels, not links: a soft curved path with a dark core and a lit edge,
    // so the colony reads as dug passages between chambers.
    for (const edge of model.edges) {
      const target = model.threads.find((thread) => thread.id === edge.to);
      if (!target) continue;
      // End the tunnel at each chamber's mouth, not at its bounding box: a
      // tunnel that stops in empty space reads as a stray line.
      const inset = (thread: { r: number }) => thread.r * 0.62;
      const dx = target.x - model.queen.x;
      const dy = target.y - model.queen.y;
      const len = Math.hypot(dx, dy) || 1;
      const x1 = model.queen.x + (dx / len) * inset(model.queen);
      const y1 = model.queen.y + (dy / len) * inset(model.queen);
      const x2 = target.x - (dx / len) * inset(target);
      const y2 = target.y - (dy / len) * inset(target);
      const bend = 0.16;
      const mx = (x1 + x2) / 2 + (y2 - y1) * bend;
      const my = (y1 + y2) / 2 - (x2 - x1) * bend;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`);
      path.setAttribute("class", `graph-edge edge-${edge.kind}`);
      // A tunnel exists only if someone can walk it, so the ants that are
      // travelling get a real path to follow: the same curve, as an offset-path.
      path.setAttribute("id", `tunnel-${edge.to}`);
      edgesLayer.append(path);
      const lit = document.createElementNS("http://www.w3.org/2000/svg", "path");
      lit.setAttribute("d", `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`);
      lit.setAttribute("class", `graph-tunnel-lit edge-${edge.kind}`);
      edgesLayer.append(lit);
      // Traffic: an active chamber keeps an ant walking its tunnel. The passage
      // is real, so someone uses it.
      if (target.status === "active" || edge.kind === "sent") {
        const walker = el("span", {
          class: "tunnel-walker",
          attrs: { "aria-hidden": "true" },
        });
        walker.style.offsetPath = `path("M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}")`;
        walker.style.animationDelay = `${(target.x % 7) / 7}s`;
        nodesLayer.append(walker);
      }
    }
    for (const thread of model.threads) nodesLayer.append(nestNode(thread));
    nodesLayer.append(nestQueenNode(model));
    root.querySelector<HTMLElement>("#graph-legend")?.replaceChildren(
      legendItem("edge-done", t("graph.legendDone")),
      legendItem("edge-sent", t("graph.legendSent")),
      legendItem("edge-waiting", t("graph.legendWaiting")),
    );
  } else {
    for (const edge of model.edges) {
      const from = model.nodes.find((node) => node.id === edge.from);
      const to = model.nodes.find((node) => node.id === edge.to);
      if (!from || !to) continue;
      edgesLayer.append(mentionEdgeSvg(from, to, edge));
    }
    for (const node of model.nodes) nodesLayer.append(mentionNode(node));
    root.querySelector<HTMLElement>("#graph-legend")?.replaceChildren(
      legendDot("status-working", t("graph.legendActive")),
      legendDot("status-waiting", t("graph.legendWaiting")),
      legendDot("status-retired", t("graph.legendRetired")),
    );
  }

  if (meta) meta.textContent = t("graph.meta", { posts: posts.length, span: span || "0m" });
  if (slider) {
    slider.max = String(Math.max(1, max));
    slider.value = String(Math.min(count, Math.max(1, max)));
    slider.disabled = max === 0;
  }
  const play = root.querySelector<HTMLButtonElement>("#replay-toggle");
  if (play) {
    play.replaceChildren(graphIcon(replayPlaying ? "pause" : "play"));
    play.setAttribute("aria-label", replayPlaying ? t("graph.replayPause") : t("graph.replayPlay"));
    play.title = replayPlaying ? t("graph.replayPause") : t("graph.replayPlay");
    play.disabled = max === 0;
  }
  const live = root.querySelector<HTMLButtonElement>("#replay-live");
  if (live) live.classList.toggle("is-live", isLive());
  const empty = root.querySelector<HTMLElement>("#graph-empty");
  if (empty) empty.hidden = posts.length > 0;
  paintGraphDetail();
  if (graphFitPending) requestAnimationFrame(() => fitGraphStage());
  else applyGraphTransform();
  updateGraphExportButton();
}

function updateGraphExportButton(): void {
  const button = root.querySelector<HTMLButtonElement>(".graph-export");
  if (!button) return;
  button.disabled = graphExportBusy || (snapshot?.board.length ?? 0) === 0;
  const label = button.querySelector("span");
  if (label) label.textContent = graphExportBusy ? t("graph.exporting", { p: graphExportProgress }) : t("graph.export");
}

function nestNode(thread: NestThread): HTMLElement {
  // A group hex names the deliverable; a per-agent hex names the member. The
  // sub-line is always the progress, so both read the same at a glance.
  const title = thread.group ? thread.title : thread.member ? `@${thread.member.name}` : t("graph.other");
  const progress = thread.group
    ? thread.total > 0
      ? t("graph.groupProgress", { done: thread.done, total: thread.total })
      : statusLabelForGraph(thread.status)
    : thread.task
      ? thread.task.id.replace("TASK-", "")
      : t("graph.postsCount", { n: thread.postCount });
  const retired = thread.group
    ? (thread.members ?? []).every((member) => member.status === "retired")
    : thread.member?.status === "retired";
  const button = kitButton("", {
    variant: "ghost",
    class: `nest-node${retired ? " is-retired" : ""}${thread.group ? " is-group" : ""}${thread.r < 78 ? " is-small" : ""}`,
    dataset: { graphNode: `nest:${thread.id}`, status: thread.status },
    ariaLabel: `${title}, ${statusLabelForGraph(thread.status)}, ${progress}`,
    title: thread.group ? [thread.title, thread.goal].filter(Boolean).join(" · ") : thread.description || title,
  });
  button.style.left = `${thread.x - thread.width / 2}px`;
  button.style.top = `${thread.y - thread.height / 2}px`;
  button.style.width = `${thread.width}px`;
  button.style.height = `${thread.height}px`;
  // The ant is the subject, not a badge inside a hexagon: the chamber is a
  // hollow in the sand, the sprite sits large on it, and the label hangs below
  // where it cannot cover the ant.
  // First sighting of a chamber means an ant just finished digging it.
  const dig = !dugChambers.has(thread.id);
  if (dig) dugChambers.add(thread.id);
  const body = el("span", { class: "nest-body" });
  if (thread.group) {
    const faces = el("span", { class: "nest-faces" });
    for (const member of (thread.members ?? []).slice(0, 3)) faces.append(memberSprite(member, "lg"));
    body.append(faces);
  } else {
    body.append(thread.member ? memberSprite(thread.member, "lg") : el("span", { class: "nest-mark" }, antMark(34)));
  }
  if (!thread.group && (thread.member?.status === "waiting" || thread.member?.status === "stopped")) {
    body.append(el("span", { class: "nest-zzz", textContent: "Zzz" }));
  }
  const label = el("span", { class: "nest-label" });
  label.append(
    el("span", { class: "nest-title", textContent: title, title: thread.task?.title ?? thread.description }),
    el("span", { class: "nest-progress", textContent: progress }),
  );
  button.append(el("span", { class: "nest-hex", attrs: { "aria-hidden": "true" } }));
  if (dig) button.append(el("span", { class: "nest-dig", attrs: { "aria-hidden": "true" } }));
  button.append(body, label);
  return button;
}

function nestQueenNode(model: NestModel): HTMLElement {
  const progress = model.queen.total > 0 ? `${model.queen.done}/${model.queen.total}` : t("graph.postsCount", { n: model.queen.postCount });
  const button = kitButton("", {
    variant: "ghost",
    class: "nest-node queen",
    dataset: { graphNode: "nest:queen", status: model.queen.status },
    ariaLabel: `${t("graph.coordinator")}, ${progress}`,
    title: snapshot?.plan.goal ?? t("graph.coordinator"),
  });
  button.style.left = `${model.queen.x - model.queen.width / 2}px`;
  button.style.top = `${model.queen.y - model.queen.height / 2}px`;
  button.style.width = `${model.queen.width}px`;
  button.style.height = `${model.queen.height}px`;
  // Same shape as a worker chamber: hollow, the queen on it, label below.
  const body = el("span", { class: "nest-body" }, queenSprite("lg"));
  const label = el("span", { class: "nest-label" });
  label.append(
    el("span", { class: "nest-title", textContent: t("graph.coordinator") }),
    el("span", { class: "nest-progress", textContent: progress }),
  );
  button.append(el("span", { class: "nest-hex", attrs: { "aria-hidden": "true" } }));
  button.append(body, label);
  return button;
}

function mentionNode(node: MentionNode): HTMLElement {
  const retired = node.status === "retired" || node.status === "stopped";
  const button = kitButton("", {
    // Not `ghost`: the kit's ghost variant forces a transparent background and
    // outranks the mention pill's own rules, leaving a bare box. A mention is a
    // card, so it is mounted as one and the pill styling applies.
    variant: "secondary",
    class: `mention-node${node.role === "queen" ? " is-queen" : ""}${node.active ? " is-active" : ""}${retired ? " is-retired" : ""}${node.synthetic ? " is-all" : ""}`,
    dataset: { graphNode: `mention:${node.id}`, status: node.status },
    ariaLabel: `${node.label}, ${statusLabelForGraph(node.status)}, ${t("graph.postsCount", { n: node.postCount })}`,
    title: node.member?.task ?? node.label,
  });
  button.style.left = `${node.x}px`;
  button.style.top = `${node.y}px`;
  button.style.width = `${node.width}px`;
  button.style.height = `${node.height}px`;
  const sprite =
    node.role === "queen"
      ? queenSprite("xs")
      : node.synthetic
        ? el("span", { class: "mention-all-mark", textContent: "@" })
        : node.member
          ? memberSprite(node.member, "xs")
          : antMark(20);
  button.append(
    sprite,
    el("span", { class: "mention-label", textContent: node.role === "queen" ? t("graph.coordinator") : node.label }),
    el("span", { class: "mention-dot", dataset: { tone: node.active ? "success" : retired ? "muted" : node.status === "waiting" ? "warning" : "info" } }),
  );
  return button;
}

function statusLabelForGraph(status: string): string {
  if (status === "queen") return t("graph.coordinator");
  if (status === "working" || status === "starting") return t("member.status.working");
  if (status in { waiting: 1, stopped: 1, retired: 1, failed: 1 }) return t(`member.status.${status}`);
  if (status === "done") return t("plan.status.done");
  if (status === "blocked") return t("plan.status.blocked");
  if (status === "active") return t("graph.legendActive");
  return t("plan.status.todo");
}

/**
 * A legend entry, drawn the way the native pane draws it: a real line with an
 * arrowhead, so the swatch and the edge in the graph are the same shape.
 */
function legendItem(className: string, label: string): HTMLElement {
  const item = el("span", { class: "legend-item" });
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "8");
  svg.setAttribute("viewBox", "0 0 24 8");
  svg.setAttribute("aria-hidden", "true");
  const shaft = document.createElementNS(ns, "path");
  shaft.setAttribute("d", "M1 4h18");
  shaft.setAttribute("class", `lg-shaft ${className}`);
  const head = document.createElementNS(ns, "path");
  head.setAttribute("d", "M17 1l5 3-5 3z");
  head.setAttribute("class", "lg-head");
  svg.append(shaft, head);
  item.append(svg, el("span", { textContent: label }));
  return item;
}

function legendDot(className: string, label: string): HTMLElement {
  const item = el("span", { class: "legend-item" });
  item.append(el("span", { class: `legend-dot ${className}`, attrs: { "aria-hidden": "true" } }), el("span", { textContent: label }));
  return item;
}

function mentionCurve(from: MentionNode, to: MentionNode): { p0: { x: number; y: number }; p1: { x: number; y: number }; p2: { x: number; y: number }; p3: { x: number; y: number } } {
  const sameRow = Math.abs(from.y - to.y) < 12;
  if (sameRow) {
    const left = from.x < to.x;
    const p0 = { x: left ? from.x + from.width : from.x, y: from.y + from.height / 2 };
    const p3 = { x: left ? to.x : to.x + to.width, y: to.y + to.height / 2 };
    const mid = (p0.x + p3.x) / 2;
    return { p0, p1: { x: mid, y: p0.y + 40 }, p2: { x: mid, y: p3.y + 40 }, p3 };
  }
  const targetX = to.x + to.width / 2;
  const fromCenter = from.x + from.width / 2;
  const fan = from.role === "queen";
  const p0 = {
    x: fan ? Math.max(from.x + 22, Math.min(from.x + from.width - 22, fromCenter + (targetX - fromCenter) * 0.34)) : fromCenter,
    y: from.y + from.height,
  };
  const p3 = { x: targetX, y: to.y };
  const lift = Math.max(22, Math.abs(p3.y - p0.y) * 0.38);
  return { p0, p1: { x: p0.x, y: p0.y + lift }, p2: { x: p3.x, y: p3.y - lift }, p3 };
}

function mentionEdgeSvg(from: MentionNode, to: MentionNode, edge: MentionEdge): SVGGElement {
  const ns = "http://www.w3.org/2000/svg";
  const group = document.createElementNS(ns, "g");
  const { p0, p1, p2, p3 } = mentionCurve(from, to);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", `M${p0.x},${p0.y} C${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`);
  path.setAttribute("class", `graph-edge mention-edge${edge.recent ? " is-recent" : ""}${edge.viaAll ? " is-all" : ""}`);
  path.setAttribute("stroke-width", String(Math.min(2.2, 0.9 + edge.weight * 0.25)));
  group.append(path);

  const angle = Math.atan2(p3.y - p2.y, p3.x - p2.x);
  const arrow = document.createElementNS(ns, "path");
  const ax = p3.x - Math.cos(angle - 0.42) * 9;
  const ay = p3.y - Math.sin(angle - 0.42) * 9;
  const bx = p3.x - Math.cos(angle + 0.42) * 9;
  const by = p3.y - Math.sin(angle + 0.42) * 9;
  arrow.setAttribute("d", `M${p3.x},${p3.y} L${ax},${ay} L${bx},${by} Z`);
  arrow.setAttribute("class", `mention-arrow${edge.recent ? " is-recent" : ""}`);
  group.append(arrow);

  if (edge.weight > 1) {
    const tmid = 0.5;
    const mt = 1 - tmid;
    const mx = mt * mt * mt * p0.x + 3 * mt * mt * tmid * p1.x + 3 * mt * tmid * tmid * p2.x + tmid * tmid * tmid * p3.x;
    const my = mt * mt * mt * p0.y + 3 * mt * mt * tmid * p1.y + 3 * mt * tmid * tmid * p2.y + tmid * tmid * tmid * p3.y;
    const text = document.createElementNS(ns, "text");
    text.setAttribute("x", String(mx));
    text.setAttribute("y", String(my));
    text.setAttribute("class", "mention-weight");
    text.textContent = String(edge.weight);
    group.append(text);
  }
  return group;
}

function paintGraphDetail(): void {
  const box = root.querySelector<HTMLElement>("#graph-detail");
  if (!box) return;
  const state = snapshot;
  const model = state && graphDetail ? buildGraph(state, visiblePosts(state, replayCount), graphMode, { hideInactive, expandAll, otherLabel: t("graph.other") }) : null;
  let body: HTMLElement | null = null;
  if (model && graphDetail) {
    if (model.mode === "nest") {
      const thread = graphDetail === "nest:queen" ? null : model.threads.find((item) => `nest:${item.id}` === graphDetail);
      if (thread) body = nestDetail(thread);
      else if (graphDetail === "nest:queen") body = queenDetail(model);
    } else {
      const node = model.nodes.find((item) => `mention:${item.id}` === graphDetail);
      if (node) body = mentionDetail(node);
    }
  }
  box.textContent = "";
  box.hidden = !body;
  if (!body) {
    graphDetail = null;
    return;
  }
  box.append(body);
}

function detailHead(title: string, subtitle: string): HTMLElement {
  const head = el("div", { class: "graph-detail-head" });
  const copy = el("div", { class: "graph-detail-copy" }, el("strong", { textContent: title }), el("span", { textContent: subtitle }));
  const close = graphButton("graph-close-detail", graphIcon("close", 14), t("graph.detailClose"), "tiny");
  head.append(copy, close);
  return head;
}

function openButton(sessionID: string | undefined, label = t("graph.detailOpen")): HTMLElement | null {
  if (!sessionID) return null;
  return kitButton(label, { variant: "secondary", size: "sm", dataset: { action: "open", session: sessionID } });
}

function nestDetail(thread: NestThread): HTMLElement {
  const card = el("article", { class: "graph-detail-card" });
  const status = thread.total > 0 ? `${thread.done}/${thread.total}` : t("graph.postsCount", { n: thread.postCount });
  const title = thread.group ? thread.title : thread.total === 1 ? thread.title : thread.member ? `@${thread.member.name}` : t("graph.other");
  card.append(detailHead(title, `${statusLabelForGraph(thread.status)} · ${status}`));
  if (thread.goal) card.append(el("p", { class: "graph-detail-text", textContent: thread.goal }));
  if (thread.description && thread.description !== thread.goal) card.append(el("p", { class: "graph-detail-text", textContent: thread.description }));
  if (thread.group) {
    // Members of the group, each with its own session, so the group hex opens
    // the people behind it instead of hiding them.
    const list = el("ul", { class: "graph-detail-members" });
    for (const member of thread.members ?? []) {
      const item = el("li");
      item.append(memberSprite(member, "sm"), el("span", { class: "graph-detail-member", textContent: `@${member.name}` }), el("span", { class: "muted", textContent: statusLabel(member) }));
      const open = openButton(member.sessionID);
      if (open) item.append(open);
      list.append(item);
    }
    if (list.childElementCount > 0) card.append(list);
    return card;
  }
  if (thread.steps.length > 0) {
    const list = el("ul", { class: "graph-detail-steps" });
    for (const step of thread.steps.slice(0, 6)) {
      const item = el("li", { class: `is-${step.status}` });
      item.append(svgIcon(step.status), el("span", { textContent: step.title }));
      list.append(item);
    }
    card.append(list);
  }
  const actions = el("div", { class: "graph-detail-actions" });
  const open = openButton(thread.member?.sessionID);
  if (open) actions.append(open);
  if (actions.childElementCount > 0) card.append(actions);
  return card;
}

function queenDetail(model: NestModel): HTMLElement {
  const card = el("article", { class: "graph-detail-card" });
  const progress = model.queen.total > 0 ? `${model.queen.done}/${model.queen.total}` : t("graph.postsCount", { n: model.queen.postCount });
  card.append(detailHead(t("graph.coordinator"), `${t("graph.legendActive")} · ${progress}`));
  if (snapshot?.plan.goal) card.append(el("p", { class: "graph-detail-text", textContent: snapshot.plan.goal }));
  const actions = el("div", { class: "graph-detail-actions" });
  const open = openButton(snapshot?.queen?.sessionID, t("actions.openQueen"));
  if (open) actions.append(open);
  if (actions.childElementCount > 0) card.append(actions);
  return card;
}

function mentionDetail(node: MentionNode): HTMLElement {
  const card = el("article", { class: "graph-detail-card" });
  card.append(
    detailHead(
      node.role === "queen" ? t("graph.coordinator") : node.synthetic ? "@all" : node.label,
      `${statusLabelForGraph(node.status)} · ${t("graph.detailPosts", { n: node.postCount })} · ${t("graph.detailMentions", { n: node.mentionCount })}`,
    ),
  );
  if (node.member?.model) card.append(el("p", { class: "graph-detail-meta", textContent: node.member.model }));
  if (node.lastPost) {
    card.append(el("p", { class: "graph-detail-label", textContent: t("graph.detailLast") }));
    card.append(el("p", { class: "graph-detail-text", textContent: displayPostText(node.lastPost, t) }));
  }
  const actions = el("div", { class: "graph-detail-actions" });
  const open = openButton(node.member?.sessionID);
  if (open) actions.append(open);
  if (actions.childElementCount > 0) card.append(actions);
  return card;
}

/**
 * The GIF preview, as the native pane shows it: a modal with the animation,
 * its size, and the way out. Exporting used to end in a toast, so the user had
 * to go looking for the file to know whether it worked.
 */
let gifModalUrl: string | null = null;

function closeGifModal(): void {
  const modal = root.querySelector<HTMLElement>("#gif-modal");
  if (modal) modal.remove();
  if (gifModalUrl) {
    URL.revokeObjectURL(gifModalUrl);
    gifModalUrl = null;
  }
}

function openGifModal(options: { name: string; bytes: number; base64: string; mime: string }): void {
  closeGifModal();
  const blob = new Blob([Uint8Array.from(atob(options.base64), (c) => c.charCodeAt(0))], { type: options.mime });
  gifModalUrl = URL.createObjectURL(blob);

  const modal = el("div", {
    id: "gif-modal",
    class: "gif-modal",
    attrs: { role: "dialog", "aria-modal": "true", "aria-label": t("graph.export") },
  });
  const card = el("div", { class: "gif-modal-card" });

  const head = el("div", { class: "gif-modal-head" });
  const titles = el("div", { class: "gif-modal-titles" });
  titles.append(
    el("div", { class: "gif-modal-title", textContent: options.name }),
    el("div", { class: "gif-modal-meta", textContent: t("graph.gifSize", { n: Math.round(options.bytes / 1024) }) }),
  );
  head.append(
    titles,
    kitButton("×", { variant: "ghost", size: "sm", ariaLabel: t("actions.close"), dataset: { action: "gif-close" } }),
  );

  const body = el("div", { class: "gif-modal-body" });
  body.append(el("img", { class: "gif-modal-img", attrs: { src: gifModalUrl, alt: t("graph.export") } }));

  const foot = el("div", { class: "gif-modal-foot" });
  foot.append(
    el("span", { class: "gif-modal-hint", textContent: t("graph.gifHint") }),
    el("span", { class: "spacer" }),
    el("a", { class: "gif-modal-open", attrs: { href: gifModalUrl, target: "_blank", rel: "noopener" }, textContent: t("graph.gifOpen") }),
  );

  card.append(head, body, foot);
  modal.append(card);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeGifModal();
  });
  root.append(modal);
}

async function exportGraph(): Promise<void> {
  if (graphExportBusy || !snapshot) return;
  if (snapshot.board.length === 0) {
    toast("info", t("graph.noPosts"));
    return;
  }
  stopReplay();
  graphExportBusy = true;
  graphExportProgress = 0;
  updateGraphExportButton();
  try {
    const state = snapshot;
    const result = await exportGraphGif({
      mode: graphMode,
      state,
      pacing,
      speed,
      hideInactive,
      expandAll,
      labels: {
        nest: t("graph.nest"),
        mentions: t("graph.mentions"),
        coordinator: t("graph.coordinator"),
        other: t("graph.other"),
        posts: t("graph.posts"),
        done: t("graph.legendDone"),
        sent: t("graph.legendSent"),
        waiting: t("graph.legendWaiting"),
        active: t("graph.legendActive"),
        retired: t("graph.legendRetired"),
        export: t("graph.export"),
      },
      onProgress: (progress) => {
        graphExportProgress = progress;
        updateGraphExportButton();
      },
    });
    const saved = await uploadGraphGif({
      request: (path, body) => rpc<{ ok?: boolean; result?: unknown; error?: string }>("POST", path, { body }),
      directory: state.projectDir || directory || "",
      bytes: result.bytes,
      mode: graphMode,
      onProgress: (progress) => {
        graphExportProgress = progress;
        updateGraphExportButton();
      },
    });
    // The preview is the receipt: the file exists and this is what it looks
    // like. The toast alone left the user hunting for it.
    let base64 = "";
    try {
      let binary = "";
      for (let index = 0; index < result.bytes.length; index += 1) {
        binary += String.fromCharCode(result.bytes[index]);
      }
      base64 = btoa(binary);
    } catch {
      base64 = "";
    }
    if (base64) {
      openGifModal({ name: saved.name, bytes: result.bytes.length, base64, mime: "image/gif" });
    } else {
      toast("success", t("graph.exportSaved", { name: saved.name }));
    }
  } catch (error) {
    toast("error", friendlyError(error));
  } finally {
    graphExportBusy = false;
    graphExportProgress = 0;
    updateGraphExportButton();
  }
}

function filterBoardRows(): void {
  const query = boardQuery.trim().toLowerCase();
  let shown = 0;
  for (const row of root.querySelectorAll<HTMLElement>("#view .post[data-search]")) {
    const match = !query || (row.dataset.search ?? "").includes(query);
    row.hidden = !match;
    if (match) shown += 1;
  }
  const empty = root.querySelector<HTMLElement>("#board-no-results");
  if (empty) empty.hidden = shown > 0 || !query;
}

function filterMembers(): void {
  const query = membersQuery.trim().toLowerCase();
  let shown = 0;
  for (const row of root.querySelectorAll<HTMLElement>("#view .member[data-search]")) {
    const match = !query || (row.dataset.search ?? "").includes(query);
    row.hidden = !match;
    if (match) shown += 1;
  }
  const empty = root.querySelector<HTMLElement>("#members-no-results");
  if (empty) empty.hidden = shown > 0 || !query;
}

/**
 * The composer is built once and then only re-labelled. Rebuilding it on
 * every render destroyed and re-mounted a select, a text field and a button,
 * and each kit mount installs its own listeners and observers. Replacing that
 * DOM on every poll is what turned the panel into a CPU loop.
 */
let composerBuilt = false;
let composerSelect: HTMLElement | null = null;
let composerSelectHandle: SelectHandle | null = null;
let composerField: HTMLTextAreaElement | null = null;
let composerSignature = "";

function composerOptions(): Array<{ id: string; label: string }> {
  const members = Object.values(snapshot?.members ?? {}).filter((m) => m.status !== "retired");
  return [
    { id: "board", label: t("composer.target.board") },
    { id: "queen", label: t("composer.target.queen") },
    ...members.map((member) => ({ id: member.name, label: `@${member.name}` })),
  ];
}

function renderComposer(): void {
  const composer = root.querySelector<HTMLElement>("#composer");
  if (!composer) return;
  // A closed colony takes no messages: the composer would offer a write that
  // wakes nobody and only confuses.
  composer.hidden = !snapshot || snapshot.status === "done";
  if (!snapshot || snapshot.status === "done") return;

  if (!composerBuilt) buildComposer(composer);

  // The recipient list changes only when the roster does.
  const options = composerOptions();
  const signature = options.map((o) => o.id).join("|");
  if (composerSelect && !composerSelectHandle) {
    composerSignature = signature;
    composerSelectHandle = mountSelect(composerSelect, {
      value: composerTarget,
      options,
      label: t("composer.to"),
      placeholder: t("composer.to"),
      onChange: (next) => {
        composerTarget = next;
        // The kit reports the choice and keeps painting the mounted value;
        // without telling it, the next render put the old recipient back and a
        // message went somewhere the user had already changed.
        composerSelectHandle?.update({ value: composerTarget });
      },
    });
  } else if (signature !== composerSignature && composerSelectHandle) {
    composerSignature = signature;
    composerSelectHandle.update({ options, value: composerTarget });
  }

  // Two ways to reply, and only the card unblocks the worker. The composer says
  // so rather than let a user believe a post answered a question it did not.
  paintComposerNotice(composer);

  if (composerField && composerField.value !== composerDraft && document.activeElement !== composerField) {
    composerField.value = composerDraft;
  }
  if (focusComposer && composerField) {
    focusComposer = false;
    composerField.focus();
    composerField.selectionStart = composerField.value.length;
    composerField.selectionEnd = composerField.value.length;
  }
}

/**
 * The line that says why a post will not answer the waiting worker.
 *
 * A question is answered in its card, which calls the host's answerForm. A board
 * post is prose the worker may never read, so a user who types here and expects
 * the worker to move on is waiting for something that will not happen.
 */
function paintComposerNotice(composer: HTMLElement): void {
  let notice = composer.querySelector<HTMLElement>("#composer-notice");
  const asking = pendingQuestions[0] ?? null;
  if (!asking) {
    notice?.remove();
    return;
  }
  if (!notice) {
    notice = el("p", { id: "composer-notice", class: "composer-notice", role: "status" });
    composer.prepend(notice);
  }
  notice.textContent = t("composer.questionWaiting", { name: asking.sessionId ? fromUserName(asking.sessionId) : "" });
}

/** Who is behind a session id, for a line a person reads. The queen asks too. */
function fromUserName(sessionID: string): string {
  if (snapshot?.queen?.sessionID === sessionID) return t("composer.theQueen");
  const member = Object.values(snapshot?.members ?? {}).find((m) => m.sessionID === sessionID);
  return member ? `@${member.name}` : t("composer.aWorker");
}

function buildComposer(composer: HTMLElement): void {
  composerBuilt = true;
  composer.textContent = "";

  composerSelect = el("div", { id: "composer-target", class: "composer-target" });
  const fieldWrap = el("div", { id: "composer-text", class: "composer-text" });
  const draft = mountTextField(fieldWrap, {
    value: composerDraft,
    placeholder: t("composer.placeholder"),
    label: t("composer.label"),
    multiline: true,
    rows: 1,
    onChange: (next) => {
      composerDraft = next;
      // The kit field shows typed text immediately, but its props keep the old
      // value until told; a later update would restore it and the caret with it.
      draft.update({ value: next });
    },
  });
  composerField = fieldWrap.querySelector("textarea");
  const field = composerField;
  if (field) {
    // Grow to fit the draft, without a repaint loop: writing the height only
    // re-runs when the content actually changes.
    const grow = (): void => {
      const wanted = `${Math.min(Math.max(field.scrollHeight, 38), 160)}px`;
      if (field.style.height !== wanted) field.style.height = wanted;
    };
    field.addEventListener("input", grow);
    requestAnimationFrame(grow);
  }
  const send = kitButton(t("actions.send"), {
    dataset: { action: "send" },
    title: t("composer.sendHint"),
  });
  composer.append(composerSelect, fieldWrap, send);
}

/**
 * Tell the service which session the user is reading, so a question asked
 * elsewhere can be relayed here instead of waiting unseen.
 */
let reportedSession: string | null = null;
function reportActiveSession(sessionID: string | null | undefined): void {
  // Every call makes the service emit, which is a repaint. Posting the same
  // session again on every ready is pure churn.
  const next = sessionID ?? "";
  if (next === reportedSession) return;
  reportedSession = next;
  // The project goes with it: the service answers several projects and keys
  // the reader's session by project.
  if (!directory) return;
  void rpc("POST", "/active", { body: { sessionId: next, directory } }).catch(() => undefined);
}

// Not every host build exposes session tracking: asking must not break the panel.
if (typeof host.onSession === "function") {
  host.onSession((session) => {
    reportActiveSession(session?.id);
  });
}

host.onReady((rawCtx) => {
  // The host may send a partial theme — missing tokens or undefined values.
  // Either left the surfaces empty. Sanitize first, then paint.
  const ctx = withSafeTheme(rawCtx);
  applyHostReady(ctx, document.documentElement);
  // The host says whether the pointer is a finger; the SDK asks for 44px hit
  // targets when it is. Measured on a 390px viewport before this: 13 of 14
  // controls were under 44. The class is set once and the CSS does the rest, so
  // a resize does not need another render.
  const coarse = rawCtx.device?.pointer === "coarse";
  document.documentElement.classList.toggle("colony-touch", coarse);
  // A phone reports the space the keyboard covers and the notch. The panel is a
  // column with a scrolling body and the composer at its foot, so without these
  // the composer sat under the keyboard and the last row under the home
  // indicator. They are lengths, so they go on as CSS variables the sheet uses.
  const device = rawCtx.device;
  // `root` in this file is the panel's own node; the page is `documentElement`.
  const page = document.documentElement;
  page.style.setProperty("--colony-keyboard", `${Math.max(0, device?.keyboard ?? 0)}px`);
  page.style.setProperty("--colony-inset-top", `${Math.max(0, device?.insets?.top ?? 0)}px`);
  page.style.setProperty("--colony-inset-right", `${Math.max(0, device?.insets?.right ?? 0)}px`);
  page.style.setProperty("--colony-inset-bottom", `${Math.max(0, device?.insets?.bottom ?? 0)}px`);
  page.style.setProperty("--colony-inset-left", `${Math.max(0, device?.insets?.left ?? 0)}px`);
  setLocale(ctx.locale);
  // The host's popover child frame: render the hint and stop. This same entry
  // backs both the panel and its popovers.
  if (ctx.popover) {
    const data = ctx.popover.data as { text?: string } | null;
    const shell = el("div", { class: "popover-hint" });
    mountText(shell, { text: data?.text ?? "" });
    root.textContent = "";
    root.append(shell);
    return;
  }
  directory = ctx.directory;
  reportActiveSession(ctx.session?.id);
  startingSince = 0;
  if (!mounted) {
    mounted = true;
    loadGraphPrefs();
    shell();
    render();
    // The first paint happens before fonts and layout settle, so the measures
    // it used are wrong. The repaint guard then keeps the wrong layout alive.
    // Repaint once, deliberately, when the panel can measure itself.
    const settle = (): void => {
      requestAnimationFrame(() => render());
      setTimeout(() => render(), 220);
    };
    if (document.fonts?.ready) document.fonts.ready.then(settle).catch(settle);
    else settle();
    // The body is empty while the first answer is on its way. Only a start
    // that outlives the threshold repaints with a message.
    armSlowStart();
    void refresh();
    void ensureCatalog();
    // A slow heartbeat. Polling every three seconds repainted the whole panel
    // and, when the host did not answer, retried forever: that is a CPU loop.
    schedulePoll();
  } else {
    render();
    void refresh();
  }
});

host.onDirectory((next) => {
  directory = next;
  startingSince = 0;
  // Focus is a view of one colony's graph. Carrying it into another project
  // left `body.graph-focused` on, which hides the header, the tabs and the
  // composer: the new project showed a blank panel with no way back.
  if (graphFocused) {
    graphFocused = false;
    document.body.classList.remove("graph-focused");
  }
  // Same reason: a replay from the previous colony means nothing here.
  replayCount = null;
  if (replayPlaying) stopReplay();
  void refresh();
});

/**
 * A colony changed. The event carries the numbers that say whether it is news,
 * not the colony itself: a full state was 60 KB against the host's 64 KB event
 * cap, and 66 KB with a long board, where the emit is refused.
 *
 * `seq` is compared before reading. The service emits on every change, the
 * panel's own read can cause one, and refreshing on a seq already on screen is
 * how the loop that this comment used to warn about would start.
 */
host.onServiceEvent((event) => {
  if (event.topic !== "colony") return;
  const signal = event.data as { signal?: { id?: string; seq?: number } } | null;
  const seq = signal?.signal?.seq;
  if (typeof seq === "number" && snapshot?.seq === seq) return;
  startingSince = 0;
  void refresh();
});

root.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  if (target.closest("#btn-queen") && snapshot?.queen) {
    void host.openSession(snapshot.queen.sessionID).catch(() => {
      toast("error", t("error.sessionGone"));
    });
  }
});
