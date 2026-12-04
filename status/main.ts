import { connectHost } from "@openchamber/sdk";
import { applyHostReady, mountBadge, type BadgeHandle } from "@openchamber/sdk/ui";
import type { ColonySnapshot, Member } from "../shared/types.ts";
import { makeTranslator, type Translator } from "../shared/i18n.ts";
import { displayPostText } from "../shared/postText.ts";
import { withSafeTheme } from "../shared/theme-fallback.ts";
import { antMark, memberSprite, queenSprite } from "../shared/sprites.ts";

const host = connectHost();
const root = document.querySelector<HTMLDivElement>("#root") as HTMLDivElement;
if (!root) throw new Error("Missing #root");

let mounted = false;
let locale = "en";
let t: Translator = makeTranslator(locale);
let directory: string | null = null;
let snapshot: ColonySnapshot | null = null;
let phase: "loading" | "starting" | "ready" | "error" = "loading";
let errorText = "";
let refreshing = false;
let startingSince = 0;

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

function workerSprite(member: Member): HTMLElement {
  const well = memberSprite(member);
  well.title = `@${member.name}`;
  return well;
}

function setLocale(next: string | null | undefined): void {
  locale = String(next || "en").trim() || "en";
  t = makeTranslator(locale);
  document.documentElement.lang = locale.split("-")[0] || "en";
  document.documentElement.dataset.locale = locale;
}

function fromLabel(from: string): string {
  if (from === "queen") return t("post.from.queen");
  if (from === "panel") return t("post.from.you");
  if (from === "system") return t("post.from.system");
  return `@${from}`;
}

function friendlyError(error: unknown): string {
  const code = (error as { code?: string } | null)?.code;
  if (code === "HOST_TIMEOUT") return t("error.hostTimeout");
  if (code === "NO_SERVICE") return t("error.noService");
  if (code === "NOT_GRANTED") return t("error.notGranted");
  if (code === "HOST_UNAVAILABLE") return t("error.hostUnavailable");
  if (code === "SERVICE_FAILED" || code === "REQUEST_FAILED") return t("error.serviceFailed");
  return t("error.generic", { message: String((error as Error)?.message ?? error ?? "") });
}

async function rpc<T>(path: string, query?: Record<string, string>): Promise<T> {
  // Same guard as the panel: this must always settle, or the card freezes.
  const call = host.serviceRequest({ method: "GET", path, ...(query ? { query } : {}) });
  const response = await Promise.race([
    call,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(Object.assign(new Error("service request timed out"), { code: "HOST_TIMEOUT" })), 12_000),
    ),
  ]);
  return (typeof response.body === "string" ? JSON.parse(response.body) : response.body) as T;
}

// Same cold-start rule as the panel: fast until a snapshot arrives, then slow.
let emptyPolls = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePoll(): void {
  if (pollTimer) clearTimeout(pollTimer);
  const delay = snapshot ? 60_000 : Math.min(2_000 * 2 ** Math.min(emptyPolls, 3), 15_000);
  pollTimer = setTimeout(() => {
    pollTimer = null;
    void refresh();
  }, delay);
}

async function refresh(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    const data = await rpc<{ status: string; state?: ColonySnapshot | null }>("/state", directory ? { directory } : undefined);
    if (data.status === "starting" || !data.state) {
      // Never park on "starting": a card that keeps saying "Iniciando" while
      // the poll is slow (or absent) is indistinguishable from a broken card,
      // and hiding then showing the section used to leave it empty.
      phase = "ready";
      snapshot = null;
      render();
      return;
    }
    startingSince = 0;
    snapshot = data.state.id ? data.state : null;
    phase = "ready";
    errorText = "";
    render();
  } catch (error) {
    phase = "error";
    errorText =
      friendlyError(error);
    render();
  } finally {
    refreshing = false;
    emptyPolls = snapshot ? 0 : emptyPolls + 1;
    schedulePoll();
  }
}

/** The frame is sized by us: measure the card and ask for that height. */
function fitHeight(): void {
  const row = root.querySelector<HTMLElement>(".status-row");
  if (!row) return;
  // The card is one row plus its padding; scrollHeight is the honest measure.
  const wanted = Math.ceil(row.getBoundingClientRect().height);
  const height = Math.max(56, Math.min(480, wanted));
  if (height === lastHeight) return;
  lastHeight = height;
  void host.setHeight(height).catch(() => undefined);
}

let lastHeight = 0;

/**
 * One figure, not three. The card shares the row with the action button, so it
 * has ~200 px: "1 activos · 0 en espera · 1 posts" truncates, and a truncated
 * counter is worse than a single honest one.
 */
function metricLine(snapshot: ColonySnapshot): string {
  // The button is gone, so there is room for the two numbers a reader looks
  // for: who is working, and how much has been said.
  const posts = t("counts.posts", { n: snapshot.counts.posts });
  return `${t("counts.active", { n: snapshot.counts.active })} · ${posts}`;
}

/**
 * The card is built once and then only re-labelled. Rebuilding it on every
 * poll used to mount a fresh popover anchor per render, and every anchor
 * installs a MutationObserver on the whole document: replacing the DOM then
 * re-triggered every live observer, pinning the renderer at full CPU and
 * growing its heap by gigabytes.
 */
let ready = false;
let cardBuilt = false;
let cardTitle: HTMLElement | null = null;
let cardTag: HTMLElement | null = null;
let cardTagMount: HTMLElement | null = null;
let badgeHandle: BadgeHandle | null = null;

function render(): void {
  // Before the host's ready the theme is not applied and the card lays out
  // wrong (overlapping text). There is nothing to show yet either.
  if (!ready) return;
  if (!cardBuilt) buildCard();
  // The anchor's hint text is fixed at the title node, so it is attached once
  // in buildCard. Only the text changes here.
  const last = snapshot?.board.at(-1);
  // "Live" answers one question: is anyone working. The roster already knows,
  // from the session's own activity. Requiring a post in the last ten minutes
  // made a worker that runs for twenty minutes without posting read as "Idle",
  // which is the same kind of lie as a member row saying working after its task
  // closed.
  const live = Boolean(snapshot && snapshot.counts.active > 0);

  if (snapshot) {
    const detail = last
      ? t("statusSection.lastPost", { seq: last.seq, from: fromLabel(last.from), text: displayPostText(last, t) })
      : "";
    if (cardTitle) cardTitle.textContent = metricLine(snapshot);
    if (cardTitle) cardTitle.title = detail;
  } else if (phase === "error") {
    if (cardTitle) cardTitle.textContent = t("statusSection.title.error");
  } else {
    const starting = phase === "starting" || phase === "loading";
    if (cardTitle) cardTitle.textContent = starting ? t("statusSection.starting") : t("statusSection.empty");
  }

  if (cardTag && snapshot?.plan.goal) cardTag.title = snapshot.plan.goal;
  // mountBadge appends a node on every call. Calling it per render stacked
  // badges on top of each other, which is the overlapping text in the card.
  const label = live ? t("statusSection.live") : t("statusSection.idle");
  const tone = live ? "success" : "neutral";
  if (!badgeHandle && cardTagMount) {
    badgeHandle = mountBadge(cardTagMount, { label, tone });
  } else if (badgeHandle) {
    badgeHandle.update({ label, tone });
  }
}

function buildCard(): void {
  cardBuilt = true;
  root.textContent = "";
  const row = el("div", { class: "status-row", attrs: { role: "status" } });
  const copy = el("div", { class: "copy" });
  cardTitle = el("div", { class: "title" });
  cardTag = el("div", { class: "tag", id: "status-tag" });
  cardTagMount = cardTag;
  const titleLine = el("div", { class: "title-line" });
  titleLine.append(cardTitle, cardTag);
  copy.append(titleLine);
  const crew = el("div", { class: "crew" });

  // No "Abrir" button: the right-hand panel is already the way in, and the
  // row's whole width belongs to the colony's own numbers.
  row.append(
    snapshot?.queen ? queenSprite() : antMark(36),
    copy,
    crew,
  );
  root.append(row);
}

host.onReady((rawCtx) => {
  // Same guard as the panel: a partial theme must not leave the card empty.
  const ctx = withSafeTheme(rawCtx);
  applyHostReady(ctx, document.documentElement);
  setLocale(ctx.locale);
  ready = true;
  directory = ctx.directory;
  startingSince = 0;
  if (!mounted) {
    mounted = true;
    render();
    fitHeight();
    void refresh();
    schedulePoll();
  } else {
    render();
    void refresh();
  }
});

host.onDirectory((next) => {
  directory = next;
  startingSince = 0;
  void refresh();
});

// The event is a signal, not a state: read the colony the same way a poll does,
// unless the seq it names is already on screen.
host.onServiceEvent((event) => {
  if (event.topic !== "colony") return;
  const signal = event.data as { signal?: { seq?: number } } | null;
  const seq = signal?.signal?.seq;
  if (typeof seq === "number" && snapshot?.seq === seq) return;
  startingSince = 0;
  void refresh();
});
