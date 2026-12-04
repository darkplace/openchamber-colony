import { GUEST_CLIPBOARD_TEXT_MAX, GUEST_TOAST_MAX } from "@openchamber/sdk";
import type { ColonySnapshot, Member, Post } from "../shared/types.ts";

// Re-exported so the panel reads the same limits through the preview as it
// does in the host. The preview script rewrites the panel's own import of
// `@openchamber/sdk` to this file, which is why they pass through here.
export { GUEST_CLIPBOARD_TEXT_MAX, GUEST_TOAST_MAX };

const SHOT_B64 =
  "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";

/** Questions answered during this page's life, so answering one is visible. */
const answered = new Set<string>();

function member(
  name: string,
  status: Member["status"],
  role: Member["role"] = "worker",
  color?: string,
  createdAt = minutesAgo(50),
): Member {
  // The default used to be 1000, which is 1970: the roster row read "20,792
  // days ago" in every screenshot taken from this fixture.
  return { name, role, sessionID: `ses_${name}`, agent: "colony-worker", status, color, createdAt, updatedAt: createdAt + 1000, model: "deepseek-v4.1-flash" };
}

/**
 * A board that reads like a real run, not like lorem ipsum.
 *
 * The screenshots in the README come from this fixture, and they used to say
 * "Post 1", "Post 2" and "1,115 days ago": a placeholder and a date from 2023,
 * in the first thing a stranger sees. Times are now relative to the moment the
 * preview is opened, so the same fixture reads "a minute ago" a year from now.
 */
const board: Post[] = [];
const BOARD_TEXTS = [
  "Read the plan. Two threads: the panel, then the graph. I will take the parser myself.",
  "Parser is out of the legacy module. Suite next.",
  "Suite green on the worktree; nothing else touched.",
  "Everyone: keep the board short. A post is a sentence, not a report.",
  "Panel tabs render at 380px. Sending the capture.",
  "Widths agree with the spec at 380 and 420.",
  "Checked the composer at the keyboard height. It stays above it.",
"Screenshot: .openchamber/screenshots/nest-dark.png | Graph, dark theme",
  "The nest draws the whole run. Replay works from the same data.",
  "Retiring old-worker; its task was already handed over.",
  "Closing the round: two deliverables in, nothing open.",
  "Screenshot: .openchamber/screenshots/nest-light.png | Same graph, light theme",
  "Docs say what the panel does, not what it hopes to do.",
  "One fix left: the tab strip keeps the active tab visible.",
  "Done. Opening 0.1.0 for review.",
  "Read the diff from the worktree, not from memory.",
  "Agreed. Nothing merged until the suite runs on the real host.",
  "Closing the colony. Thanks, all.",
];
const BOARD_AGE_MINUTES = [58, 54, 49, 44, 40, 36, 31, 27, 24, 19, 15, 12, 9, 6, 4, 3, 2, 1];

for (let index = 1; index <= 18; index += 1) {
  // A run of two or three by the same author, which is the shape a real board
  // takes and the one the continuation marker exists for.
  const rotation = ["parser", "parser", "verifier", "queen", "parser", "ui-polish", "ui-polish", "verifier"];
  const from = rotation[index % rotation.length];
  // One broadcast, so the Expand @all switch has something to act on in the
  // preview: without it the control is correctly disabled and untestable.
  const mentions = index === 4
    ? ["all"]
    : from === "queen" ? ["parser", "verifier", "ui-polish"] : ["queen", index % 2 ? "verifier" : "ui-polish"];
  const minutesAgo = BOARD_AGE_MINUTES[index - 1] ?? 1;
  board.push({
    seq: index,
    ts: Date.now() - minutesAgo * 60_000,
    from,
    kind: "post",
    text: BOARD_TEXTS[index - 1] ?? "",
    mentions,
  });
}

/**
 * The fixture speaks the language the page asked for, so a screenshot taken
 * with ?lang=en reads in English instead of mixing two languages in one card.
 * Read once at import: the preview is a development harness, not a product.
 */
const english = (() => {
  try {
    return (new URLSearchParams(location.search).get("lang") ?? "es").toLowerCase().startsWith("en");
  } catch {
    return false;
  }
})();

/**
 * Every timestamp in the fixture is relative to this moment. Fixed epochs made
 * the README screenshots say "1,115 days ago" and "20,792 days ago": a date in
 * 2023, in the first thing a stranger sees about the project.
 */
const NOW = Date.now();
const minutesAgo = (n: number): number => NOW - n * 60_000;

const state: ColonySnapshot = {
  version: 2,
  id: "colony-preview",
  projectID: "preview",
  projectDir: "/tmp/colony-preview/project",
  title: "Colony",
  createdAt: minutesAgo(62),
  updatedAt: minutesAgo(1),
  status: "active",
  queen: { sessionID: "ses_queen", title: "Colony Queen" },
  members: {
    parser: member("parser", "working", "worker", "#e0a84f"),
    verifier: member("verifier", "working", "verifier", "#7bc96f"),
    "ui-polish": member("ui-polish", "working", "worker", "#9b7bd4"),
    docs: member("docs", "waiting", "worker", "#e0a84f"),
    // In no plan thread on purpose: a worker the queen spawned for its own
    // task. It must still be drawn, or the roster says 5 and the graph shows 4.
    scorut: member("scorut", "waiting", "worker", "#7bc96f"),
    // With a pre-retire record, so the row shows "Undo retire": the one action
    // a retired member keeps, and it cannot be looked at otherwise.
    retired: {
      ...member("old-worker", "retired", "worker", "#e0a84f", minutesAgo(70)),
      retiredAt: minutesAgo(20),
      beforeRetire: { status: "waiting", at: minutesAgo(21) },
    },
  },
  board,
  plan: {
    // The fixture follows the panel's language, so a screenshot taken with
    // ?lang=en reads in English instead of mixing two languages in one card.
    goal: english
      ? "Close the panel rebrand and the graph without breaking what works"
      : "Cerrar el rebranding y el grafo del panel sin romper nada de lo que ya funciona",
    title: english ? "Rebrand and graph" : "Cerrar rebranding y grafo",
    line: english ? "Deliverables first, screenshots last." : "Entregables primero, capturas al final.",
    threads: [
      { id: "t-panel", title: english ? "Panel and graph" : "Panel y grafo", goal: english ? "The panel reads as deliverables." : "El panel lee como entregables.", tasks: ["ui-polish", "parser"] },
      { id: "t-verify", title: english ? "Verification" : "Verificación", goal: english ? "Everything tested on the real host." : "Todo probado en el host real.", tasks: ["verifier"] },
      { id: "t-docs", title: english ? "Documentation" : "Documentación", goal: english ? "The docs say what it does." : "Los docs cuentan lo que hace.", tasks: ["docs"] },
    ],
    steps: [
      { id: "a", title: "Parser", status: "done", owner: "parser" },
      { id: "b", title: "Tests", status: "done", owner: "verifier" },
      { id: "c", title: "Panel", status: "doing", owner: "ui-polish" },
      { id: "d", title: "Docs", status: "todo", owner: "docs" },
      { id: "e", title: "Publicar", status: "todo", owner: "queen" },
    ],
  },
  tasks: [
    {
      id: "TASK-sc0ru7",
      title: english ? "Investigate the load failure" : "Investigar el fallo de carga",
      description: english ? "Work outside every thread of the plan." : "Trabajo fuera de todo hilo del plan.",
      status: "review",
      owner: "scorut",
      createdBy: "queen",
      createdAt: minutesAgo(50),
      updatedAt: minutesAgo(44),
    },
    {
      id: "TASK-a1b2c3",
      title: english ? "Close the panel and the graph" : "Cerrar el panel y el grafo",
      description: english ? "Close the panel and the graph" : "Cerrar el panel y el grafo",
      status: "review",
      owner: "ui-polish",
      createdBy: "queen",
      createdAt: minutesAgo(50),
      updatedAt: minutesAgo(31),
      reportedAt: minutesAgo(31),
      report: { outcome: "completed", summary: english ? "Panel and graph closed; composer and tabs verified." : "Panel y grafo cerrados; composer y tabs verificados.", files: ["panel/main.ts", "panel/styles.css"], tests: [{ name: "tsc", result: "passed" }, { name: "bun test", result: "passed" }], at: minutesAgo(31) },
    },
    {
      id: "TASK-d4e5f6",
      title: "Parser",
      description: "Parser",
      status: "done",
      owner: "parser",
      createdBy: "queen",
      createdAt: minutesAgo(50),
      updatedAt: minutesAgo(36),
      reviewedAt: minutesAgo(36),
    },
  ],
  seq: board.length,
  counts: { members: 5, active: 4, waiting: 1, retired: 1, posts: board.length },
  models: {
    queen: { providerID: "anthropic", modelID: "claude-sonnet" },
    worker: { providerID: "deepseek", modelID: "deepseek-v4.1-flash", variant: "low" },
    rotation: [],
  },
};

type Listener = (ctx: unknown) => void;
const readyListeners: Listener[] = [];

const host = {
  /** The status section reports its height to the host. */
  async setHeight() {},
  async compose() {},
  // Popovers render in a host child frame; the preview only keeps the contract.
  async openPopover() {},
  async closePopover() {},
  async setPopoverAnchorActive() {},
  onPopoverClosed() {
    return () => {};
  },
  async writeClipboard() {},
  async openSurface() {},
  async request() { return { status: 200, body: "{}" }; },
  async serviceStatus() { return { running: true }; },
  onSession(listener: Listener) {
    // The preview pretends the user is reading the queen's own session.
    setTimeout(() => listener({ id: "ses_queen", title: "Colony Queen", busy: false }), 0);
    return () => {};
  },
  onReady(listener: Listener) {
    readyListeners.push(listener);
    // A real HostTheme, so the preview exercises the same theme machinery the
    // app does instead of a stub that cannot fail the way the real one can.
    const dark = new URLSearchParams(location.search).get("theme") !== "light";
    const tokens = dark
      ? {
          background: "#101014", elevated: "#1a1a21", foreground: "#ececf1", muted: "#9a9aa5", subtle: "#22222b",
          border: "#2a2a33", hover: "#22222b", selection: "#2b2b36", focus: "#f0c75e", primary: "#8e6bd6",
          mutedSurface: "#17171d", elevatedForeground: "#ececf1", active: "#2b2b36", selectionForeground: "#ffffff",
          primaryForeground: "#ffffff", primaryText: "#cbb8f2", successText: "#48b96f", warningText: "#d9a441",
          errorText: "#e05c5c", infoText: "#5aa9e6", success: "#48b96f", warning: "#d9a441", error: "#e05c5c",
          info: "#5aa9e6", radius: 9,
        }
      : {
          background: "#ffffff", elevated: "#f6f6f8", foreground: "#1c1c22", muted: "#61616b", subtle: "#ececf0",
          border: "#dcdce2", hover: "#ececf0", selection: "#e4e4ee", focus: "#8a6400", primary: "#5b3fb8",
          mutedSurface: "#f2f2f5", elevatedForeground: "#1c1c22", active: "#dcdce2", selectionForeground: "#1c1c22",
          primaryForeground: "#ffffff", primaryText: "#4b2fa9", successText: "#1d6b3c", warningText: "#7a5200",
          errorText: "#a32525", infoText: "#17558f", success: "#1d6b3c", warning: "#7a5200", error: "#a32525",
          info: "#17558f", radius: 9,
        };
    setTimeout(() => listener({
      locale: new URLSearchParams(location.search).get("lang") ?? "es",
      directory: state.projectDir,
      session: { id: "ses_queen" },
      surface: "panel",
      theme: { mode: dark ? "dark" : "light", tokens },
      connection: { connected: true, account: "preview" },
      settings: {},
      item: null,
      // `?touch=1` is a phone held in a hand: the host reports a coarse
      // pointer, which is what the panel's 44px rule keys on.
      ...(new URLSearchParams(location.search).get("touch") === "1"
        ? {
            device: {
              formFactor: "phone",
              pointer: "coarse",
              // `&keyboard=400&notch=44` reproduce a phone with the keyboard
              // open and a notch, so the reserved space can be measured.
              insets: {
                top: Number(new URLSearchParams(location.search).get("notch") ?? 0),
                right: 0,
                bottom: Number(new URLSearchParams(location.search).get("home") ?? 0),
                left: 0,
              },
              keyboard: Number(new URLSearchParams(location.search).get("keyboard") ?? 0),
            },
          }
        : {}),
    }), 0);
  },
  onDirectory() {},
  onServiceEvent(listener: Listener) {
    // ?events=1 pushes the same state every 10s, the cadence of the real poll,
    // so the repaint guard can be tested against what the user sees.
    if (new URLSearchParams(location.search).get("events") === "1") {
      // The real service sends the numbers that say something moved, not the
      // colony: a full state is over the host's event cap.
      const signal = (seq: number) => ({ seq, id: state.id, active: state.counts.active, posts: state.counts.posts });
      // `&events=repeat` announces the seq already on screen, which must not
      // cause a read; anything else announces a new one, which must.
      const repeat = new URLSearchParams(location.search).get("events") === "repeat";
      const timer = setInterval(() => listener({ topic: "colony", data: { signal: signal(repeat ? state.seq : state.seq + 1) } } as never), 10_000);
      setTimeout(() => listener({ topic: "colony", data: { signal: signal(state.seq) } } as never), 300);
      if (!repeat) setTimeout(() => listener({ topic: "colony", data: { signal: signal(state.seq + 1) } } as never), 1_200);
      return () => clearInterval(timer);
    }
    return () => {};
  },
  async serviceRequest(request: { method: string; path: string }) {
    // A record of what the panel asked for, so a probe can tell "the panel never
    // called" from "the mock answered wrongly".
    (globalThis as { __mockPaths?: string[] }).__mockPaths = [
      ...((globalThis as { __mockPaths?: string[] }).__mockPaths ?? []),
      `${request.method} ${request.path}`,
    ];
    if (request.path === "/state") {
      (globalThis as { __stateReads?: number }).__stateReads = ((globalThis as { __stateReads?: number }).__stateReads ?? 0) + 1;
    }
    if (request.path === "/state") {
      // ?nostate=1 is what a project with no chat yet looks like: the plugin
      // has not started, so the service answers NO_BRIDGE forever.
      // `&fail=1` is the state nobody has looked at. A refused request, not an
      // empty answer: only a throw reaches the panel's error branch, because
      // NO_BRIDGE is read as "still starting".
      // `&slow=<ms>` is the cold start the host really has: the service is
      // spawned on the first request, so the panel shows its loading state for a
      // moment. Without it that state is never seen.
      const slow = Number(new URLSearchParams(location.search).get("slow") ?? 0);
      if (slow > 0) {
        await new Promise((resolve) => setTimeout(resolve, slow));
      }
      if (new URLSearchParams(location.search).get("fail") === "1") {
        throw Object.assign(new Error("The colony service is not running."), { code: "SERVICE_FAILED" });
      }
      if (new URLSearchParams(location.search).get("nostate") === "1") {
        return { status: 200, body: JSON.stringify({ status: "starting", state: null, code: "NO_BRIDGE" }) };
      }
      // `&plugin=off` is the case the host's own docs describe: the bridge is
      // registered but the OpenCode plugin never loaded. It is not a start in
      // progress, so the panel must not say "try again in a moment".
      if (new URLSearchParams(location.search).get("plugin") === "off") {
        return {
          status: 200,
          body: JSON.stringify({
            status: "starting",
            state: null,
            code: "PLUGIN_INACTIVE",
            health: { ok: true, active: false, tools: 0 },
          }),
        };
      }
      const empty = new URLSearchParams(location.search).get("empty") === "1";
      const payload = empty ? { ...state, id: "", queen: null, members: {}, board: [], tasks: [], counts: { members: 0, active: 0, waiting: 0, retired: 0, posts: 0 } } : state;
      return { status: 200, body: JSON.stringify({ status: "ok", state: payload }) };
    }
    if (request.path === "/shot") {
      // A generated PNG stands in for a real capture, so the timeline can be
      // reviewed without a live host.
      return {
        status: 200,
        body: JSON.stringify({ ok: true, type: "image/png", data: SHOT_B64 }),
      };
    }
    if (request.path === "/colonies") {
      return {
        status: 200,
        body: JSON.stringify({
          status: "ok",
          colonies: [
            { projectID: "other-1", directory: "/tmp/colony-preview/other", port: 1, headline: english ? "Port the auth module" : "Portar el módulo de auth", status: "active", updatedAt: 9, current: false, counts: { active: 2, waiting: 1, posts: 12, tasks: 4, open: 2 } },
            { projectID: "other-2", directory: "/tmp/colony-preview/sandbox", port: 2, headline: english ? "Close the rebrand" : "Cerrar el rebranding", status: "active", updatedAt: 8, current: false, counts: { active: 1, waiting: 0, posts: 5, tasks: 2, open: 1 } },
          ],
        }),
      };
    }
    if (request.path === "/active") {
      return { status: 200, body: JSON.stringify({ ok: true, active: "ses_queen" }) };
    }
    if (request.path === "/questions/answer") {
      // The real service drops a question once it is answered. A mock that keeps
      // returning it cannot show that the answer was sent, so a probe would read
      // "nothing happened" whatever the panel did.
      // The panel sends the body as JSON text, which is what the host does.
      answered.add(JSON.parse(String((request as { body?: unknown }).body ?? "{}")).formId ?? "");
      return { status: 200, body: JSON.stringify({ ok: true }) };
    }
    if (request.path === "/questions") {
      // A project with no colony has no worker to ask a question. The fixture
      // answered with one unconditionally, so the empty state read "no colony
      // yet" above "1 question waiting", which the product cannot produce.
      if (new URLSearchParams(location.search).get("empty") === "1"
        || new URLSearchParams(location.search).get("nostate") === "1") {
        return { status: 200, body: JSON.stringify({ status: "ok", questions: [] }) };
      }
      (globalThis as { __answered?: string[] }).__answered = [...answered];
      const remaining = [
            {
              sessionId: "ses_queen",
              formId: "frm_demo",
              title: "Questions",
              at: Date.now(),
              fields: [
                {
                  key: "q0", type: "string", required: true,
                  title: english ? "Staging URL" : "URL de staging",
                  description: english
                    ? "The worker asks for the URL and the repo does not carry it."
                    : "El worker pide la URL y el repo no la contiene.",
                  options: english
                    ? [
                        { value: "No staging: close the task", label: "No staging: close the task" },
                        { value: "I will give the URL in the next message", label: "I will give the URL in the next message" },
                      ]
                    : [
                        { value: "No existe staging: cierra la tarea", label: "No existe staging: cierra la tarea" },
                        { value: "Doy la URL en el siguiente mensaje", label: "Doy la URL en el siguiente mensaje" },
                      ],
                },
                { key: "q1", type: "string", required: false, title: english ? "Is a credential needed?" : "¿Hace falta credencial?", description: null, options: [] },
                // A conditional field, the way a real form has them: the host
                // does not ask it while the first answer says there is nothing.
                { key: "q2", type: "string", required: false, title: "¿Qué credencial?", description: null, options: [],
                  when: [{ key: "q1", op: "eq", value: "Sí, hace falta" }] },
              ],
            },
      ].filter((q) => !answered.has(q.formId));
      return { status: 200, body: JSON.stringify({ status: "ok", questions: remaining }) };
    }
    if (request.path === "/settings") {
      // Answer with what was asked, the way the service does: a mock that always
      // says "enabled" cannot show a switch that was just turned off, so the
      // visual check would pass whatever the panel did.
      const asked = (request as { body?: string }).body;
      let enabled = true;
      try {
        const parsed = JSON.parse(String(asked ?? "")) as { enabled?: boolean };
        if (typeof parsed.enabled === "boolean") enabled = parsed.enabled;
      } catch {
        // A bodyless call keeps the default.
      }
      // The real service answers { ok: true, ...status }: the panel treats a
      // missing `ok` as a failed save and puts the switch back, which is what a
      // mock without it made the preview do.
      return {
        status: 200,
        body: JSON.stringify({ ok: true, enabled, usable: true, configured: true, model: "jev-1.13", openchamberSource: "openrouter" }),
      };
    }
    if (request.path === "/decision" && String((request as { body?: unknown }).body ?? "").includes('"task"')) {
      // The advice call carries the task; the settings probe does not. They share
      // a path, so the body is what tells them apart. A verdict of accept with a
      // high score is what the bulk accept is conditioned on.
      return {
        status: 200,
        body: JSON.stringify({ ok: true, status: "ok", score: { score: 0.91, verdict: "accept", reasonKey: null } }),
      };
    }
    if (request.path === "/decision") {
      // The real shape: a live probe answers with the model and where the key
      // came from. A mock that only says "configured" cannot show the state
      // line the settings page now draws.
      return {
        status: 200,
        body: JSON.stringify({
          status: "ok",
          enabled: true,
          openchamberSource: "openrouter",
          via: "openrouter",
          configured: true,
          usable: true,
          keyFrom: "opencode",
          model: "typesafe/jev-1.14-20261014",
          url: "https://openrouter.ai/api",
          path: "/v1/systemone",
          error: null,
        }),
      };
    }
    if (request.path === "/language") {
      return { status: 200, body: JSON.stringify({ status: "ok", language: "es", ok: true }) };
    }
    if (request.path === "/catalog") {
      return {
        status: 200,
        body: JSON.stringify({
          ok: true,
          models: [
            { providerID: "opencode", id: "deepseek-v4.1-flash-free", name: "DeepSeek V4.1 Flash Free", enabled: true, variants: [{ id: "low" }, { id: "high" }] },
            { providerID: "opencode", id: "big-pickle", name: "Big Pickle", enabled: true, variants: [] },
            { providerID: "anthropic", id: "claude-sonnet", name: "Claude Sonnet", enabled: true, variants: [{ id: "medium" }] },
          ],
          saved: {
            queen: { providerID: "opencode", modelID: "big-pickle" },
            worker: { providerID: "opencode", modelID: "deepseek-v4.1-flash-free", variant: "low" },
            rotation: [],
          },
        }),
      };
    }
    // A command this fixture knows: a review moves its task out of review, so
    // what a bulk accept did can be seen instead of answered with the same state
    // forever. Every `/command` the panel sends lands here.
    try {
      const body = JSON.parse(String((request as { body?: unknown }).body ?? "{}")) as { op?: string; args?: { taskID?: string } };
      if (body.op === "review" && body.args?.taskID) {
        const task = state.tasks.find((item) => item.id === body.args?.taskID);
        if (task) task.status = "done";
      }
    } catch {
      // A body this fixture cannot read gets the plain answer.
    }
    return { status: 200, body: JSON.stringify({ ok: true, result: {} }) };
  },
  async openSession() {},
  toast() {},
};

// ?many=1 grows the roster to exercise the nest with a full colony.
if (new URLSearchParams(location.search).get("many") === "1") {
  for (let i = 1; i <= 11; i += 1) {
    state.members[`worker-${i}`] = member(`worker-${i}`, i % 4 === 0 ? "waiting" : "working", "worker", i % 3 === 0 ? "#7bc96f" : i % 3 === 1 ? "#e0a458" : "#9b7bd4", 1000 + i);
    state.tasks.push({
      id: `TASK-${1000 + i}`,
      title: `Pieza ${i}`,
      description: `Pieza ${i}`,
      status: i % 3 === 0 ? "review" : "doing",
      owner: `worker-${i}`,
      createdBy: "queen",
      createdAt: minutesAgo(50),
      updatedAt: 1_700_000_500_000,
    });
    state.plan.threads?.push({ id: `t${i}`, title: `Entregable ${i}`, goal: `Pieza ${i}`, tasks: [`worker-${i}`] });
  }
  state.counts = { members: 16, active: 12, waiting: 4, retired: 1, posts: 30 };
  // Reports in review, so the bulk accept has something the rule can cover.
  // Without a report a task is open work, not a decision.
  for (const task of state.tasks.filter((t) => t.status === "review").slice(0, 3)) {
    task.reportedAt = 1_700_000_900_000;
    task.report = {
      outcome: "completed",
      summary: `${task.title}: hecho y comprobado.`,
      files: ["panel/main.ts"],
      tests: [{ name: "bun test", result: "passed" }],
      at: 1_700_000_900_000,
    };
  }
}

export function connectHost(): typeof host {
  return host;
}
