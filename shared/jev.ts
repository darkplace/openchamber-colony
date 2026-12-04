/**
 * The Jev wire protocol.
 *
 * Jev is a System One model: it does not answer chat messages. A request is a
 * `state` plus a map of typed `questions`, and the answer is a map of typed
 * results. Sending it a `chat/completions` body — which this extension did
 * until 0.19.0 — is refused by the provider with
 * "is a decisions model and cannot be used with the chat/completions endpoint".
 *
 * Everything here is pure: no fetch, no storage, so the shapes can be tested
 * and reused by the service, the plugin and the decision tool.
 */

/** One typed question Jev may answer. */
export type JevQuestion =
  | { type: "noul"; instructions: string | string[]; criteria?: { true?: string; false?: string } }
  | { type: "choice"; instructions: string | string[]; criteria: Record<string, string> }
  | { type: "score"; instructions: string | string[]; criteria: string[] };

/** A typed answer: a probability, a label, or a ladder position. */
export type JevAnswer =
  | { type?: "noul"; noul: number }
  | { type?: "choice"; choice: string; confidence?: number }
  | { type?: "score"; score: number };

export type JevRequest = {
  state: Record<string, unknown>;
  questions: Record<string, JevQuestion>;
  model?: string;
};

export type JevResponse = {
  model?: string;
  answers?: Record<string, JevAnswer>;
};

/** The three endpoint shapes that serve System One, and the model each needs. */
export type JevProvider = {
  /** Base URL, without a trailing slash. */
  url: string;
  /** Which path under the base answers System One. */
  path: string;
  /** Model id this provider accepts. */
  model: string;
  /** Header the credential travels in, when there is one. */
  auth: "bearer" | "none";
  /** Extra headers the provider asks for. */
  headers?: Record<string, string>;
};

/**
 * The sources a user can pick, in the order the settings page lists them.
 *
 * `opencode` is the default: it borrows the key OpenChamber itself uses, so a
 * user who already runs OpenRouter through OpenCode needs to configure nothing.
 */
export type JevSourceId =
  | "off"
  | "opencode"
  | "openrouter"
  | "vercel"
  | "typesafe"
  | "openrouter-decision"
  | "custom";

/** A resolved source, named by its id. Nothing else is read from it. */
export type JevSource = {
  id: JevSourceId;
};

/**
 * OpenRouter serves System One on `/api/v1/systemone` and the versioned model
 * answers there. `jev-latest` is an alias OpenRouter maps to the newest Jev.
 */
const OPENROUTER: JevProvider = {
  url: "https://openrouter.ai/api",
  path: "/v1/systemone",
  model: "jev-latest",
  auth: "bearer",
};

/** Vercel AI Gateway serves the same API under its own base. */
const VERCEL: JevProvider = {
  url: "https://ai-gateway.vercel.sh/typesafe/v1",
  path: "/systemone",
  model: "typesafe-ai/jev",
  auth: "bearer",
};

/** TypeSafe's own API, with the user's key and quota. */
const TYPESAFE: JevProvider = {
  url: "https://api.typesafe.ai/v1",
  path: "/systemone",
  model: "jev-latest",
  auth: "bearer",
};

/** Join a provider base and its System One path, tolerating either being empty. */
export function jevEndpoint(provider: JevProvider): string {
  const base = provider.url.replace(/\/+$/, "");
  const path = provider.path.startsWith("/") ? provider.path : `/${provider.path}`;
  return `${base}${path}`;
}

/**
 * The base URL a user pasted, as a System One endpoint.
 *
 * Accepts the full `.../systemone` URL, an OpenAI-style base ending in `/v1`,
 * or an API root the way TypeSafe's SDKs take `baseURL`. Anything else is a
 * URL that will silently 404, so it is rejected instead of stored.
 */
export function normalizeCustomEndpoint(input: string): JevProvider | null {
  let url: URL;
  try {
    url = new URL(String(input ?? "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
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

/**
 * The probe every source answers before it is used: one certain question. A
 * source that fails it is reported unusable, so the panel never shows a model
 * that would fail every real call.
 */
export const JEV_PROBE_REQUEST: JevRequest = {
  state: { probe: "connectivity check" },
  questions: {
    ready: {
      type: "noul",
      instructions: "Is this request arriving intact?",
    },
  },
};

/**
 * A worker report is judged whole: cutting it made the model answer
 * "part of the task is not addressed" about text it never saw.
 */
export const REPORT_LIMIT = 12_000;

/** The task text is context, not the thing judged, so it gets a smaller cap. */
export const TASK_LIMIT = 4_000;

/**
 * Cut `text` to `limit`, and say so when it was cut. A silent cut makes the
 * model judge text it never received and report it as missing work.
 */
function clip(text: string, limit: number, mark: string): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n\n[${mark}: se muestran los primeros ${limit} de ${text.length} caracteres]`;
}

/** The report as Jev should read it: whole, or cut with the cut declared. */
export function clipReport(text: string, limit = REPORT_LIMIT): string {
  return clip(text, limit, "informe truncado");
}

/** The task description as Jev should read it, with the same declared cut. */
export function clipTask(text: string, limit = TASK_LIMIT): string {
  return clip(text, limit, "tarea truncada");
}

/**
 * The decision question: does this report satisfy its task?
 *
 * `score` is a probability Jev returns directly, and `verdict` is a choice, so
 * the model never has to be trusted to format JSON.
 */
export function decisionRequest(input: {
  task: string;
  summary: string;
  files: string[];
  tests: string[];
}): JevRequest {
  return {
    state: {
      task: clipTask(input.task),
      report: clipReport(input.summary),
      files: input.files.slice(0, 20),
      tests: input.tests.slice(0, 10),
    },
    questions: {
      fit: {
        type: "noul",
        instructions:
          "The report claims to complete the task. How likely is it that the task is actually satisfied by what the report describes?",
        criteria: {
          true: "The report describes work that satisfies the task, with evidence a reviewer can check.",
          false: "The report is vague, incomplete, off-task, or claims work that the evidence does not support.",
        },
      },
      verdict: {
        type: "choice",
        instructions: "What should the coordinator do with this report?",
        criteria: {
          accept: "The work is complete and verified; accept it.",
          rework: "The work is incomplete or wrong; send it back with what is missing.",
          unsure: "There is not enough information to decide either way.",
        },
      },
      reason: {
        type: "choice",
        instructions: "Which single sentence best explains the verdict?",
        criteria: {
          complete: "The task is covered and the evidence is there.",
          unverified: "The work may be done, but nothing proves it.",
          missing: "Part of the task is not addressed.",
          failing: "A test or check failed.",
          unclear: "The report does not say enough to judge.",
        },
      },
    },
  };
}

/** A number that is a probability, or null. */
export function probability(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(1, Math.max(0, n));
}

/**
 * The three answer keys as one decision. Missing keys are not an error: a
 * model that answers the probability but not the label still gave a score, and
 * the caller decides what to do with a partial answer.
 */
export type JevDecision = {
  score: number | null;
  verdict: "accept" | "rework" | "unsure" | null;
  reasonKey: string | null;
};

export function readDecision(answers: Record<string, JevAnswer> | undefined): JevDecision {
  const fit = answers?.fit;
  const verdict = answers?.verdict;
  const reason = answers?.reason;
  const score = fit && "noul" in fit ? probability(fit.noul) : null;
  const label =
    verdict && "choice" in verdict && (verdict.choice === "accept" || verdict.choice === "rework" || verdict.choice === "unsure")
      ? verdict.choice
      : null;
  const reasonKey = reason && "choice" in reason && typeof reason.choice === "string" ? reason.choice : null;
  return { score, verdict: label, reasonKey };
}

/**
 * The advisor line the queen reads. It says what Jev thinks in the user's
 * language and never claims a certainty the model did not give.
 */
export function decisionSummary(decision: JevDecision, translated: { verdict: string; reason: string }): string {
  const pct = decision.score === null ? null : Math.round(decision.score * 100);
  const head = pct === null ? translated.verdict : `${translated.verdict} · ${pct}%`;
  return translated.reason ? `${head} — ${translated.reason}` : head;
}
