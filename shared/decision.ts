/**
 * A decision model for the colony: Jev, over its System One protocol.
 *
 * What changed in 0.19.0 and why: this file used to POST a `chat/completions`
 * body with `model: "jev-latest"`. Jev is a decisions model, and every provider
 * that serves it refuses that request — OpenRouter answers
 * "is a decisions model and cannot be used with the chat/completions endpoint".
 * The model therefore never worked, with any key. It now speaks System One:
 * a `state` plus typed `questions`, answered with typed results.
 *
 * The model never decides anything. It scores a doubtful report and explains,
 * so the queen can accept, rework, or ask the user.
 */
import {
  JEV_PROBE_REQUEST,
  decisionRequest,
  jevEndpoint,
  readDecision,
  type JevDecision,
  type JevProvider,
  type JevResponse,
  type JevSource,
  type JevSourceId,
} from "./jev.ts";
import { resolveOpenChamber } from "./openchamber-jev.ts";

/**
 * One switch, and nothing else.
 *
 * Where Jev actually goes is OpenChamber's decision, read from its own
 * configuration. Storing a second, independent choice here is how the panel and
 * the host ended up able to disagree.
 */
export type DecisionSettings = {
  enabled: boolean;
};

export type Resolved = {
  source: JevSource;
  provider: JevProvider;
  /** Null when the source needs no credential (none today) or none was found. */
  key: string | null;
  /** False when the source needs a credential and none exists. */
  usable: boolean;
  /** Where the credential came from, for the settings page. Never the value. */
  keyFrom: "opencode" | "saved" | "env" | "none";
};

const TIMEOUT_MS = 20_000;

/**
 * The stored switch, tolerant of what older versions wrote.
 *
 * A file from 0.19.0 holds a `source`; any source other than "off" means the
 * user had the advisor on, which is the only fact this version still needs.
 */
export function readSettings(raw: Record<string, string> | null | undefined): DecisionSettings {
  if (typeof raw?.enabled === "string") return { enabled: raw.enabled === "true" };
  if (raw && "enabled" in raw) return { enabled: Boolean((raw as { enabled?: unknown }).enabled) };
  const legacy = String(raw?.source ?? "").trim();
  // A stored 0.19.0 choice is honoured exactly: "off" stays off.
  if (legacy) return { enabled: legacy !== "off" };
  // Nothing stored yet: the advisor is ON, because a feature nobody finds is
  // worth less than one that works out of the box. It cannot spend anything by
  // being on — `resolve` needs a usable Jev source first, and it answers with a
  // reason instead of a request when there is none.
  return { enabled: true };
}

/**
 * Turn a stored choice into everything a call needs, or say why it cannot run.
 *
 * Every failure here is a sentence the settings page can show, not a thrown
 * error: a decision model that is not configured must never stop a colony.
 */
/**
 * `keys` is injectable so the resolution logic can be tested without reading the
 * machine's real credential store. Production callers never pass it.
 */
export function resolve(
  settings: DecisionSettings,
  deps: { resolveOpenChamber?: typeof resolveOpenChamber } = {},
): Resolved | { error: string } {
  if (!settings.enabled) return { error: "The decision model is off." };
  // One switch means one place to look: OpenChamber's own routing, the same one
  // its Models page and Auto use.
  const target = (deps.resolveOpenChamber ?? resolveOpenChamber)();
  if (!target.provider) return { error: target.reason ?? "OpenChamber has no usable Jev source." };

  // Only the id is read (the service reports it as `via`). The label and the
  // description used to feed a source picker that no longer exists.
  const source: JevSource = {
    id: (target.source ?? "custom") as JevSourceId,
  };
  return {
    source,
    provider: target.provider,
    key: target.key,
    usable: true,
    keyFrom: target.key ? (target.source === "typesafe" || target.source === "custom" ? "saved" : "opencode") : "none",
  };
}

function headersFor(resolved: Resolved): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json", ...(resolved.provider.headers ?? {}) };
  if (resolved.key && resolved.provider.auth === "bearer") headers.authorization = `Bearer ${resolved.key}`;
  return headers;
}

/**
 * One System One call. Never throws: a decision model that is down must not stop
 * a colony, so the caller gets a reason and carries on without advice.
 */
export async function askJev(
  resolved: Resolved,
  body: { state: Record<string, unknown>; questions: Record<string, unknown> },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; answers: Record<string, never>; model?: string } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(jevEndpoint(resolved.provider), {
      method: "POST",
      headers: headersFor(resolved),
      body: JSON.stringify({ ...body, model: resolved.provider.model }),
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) {
      // The provider's line names the model and status, never the prompt.
      const detail = text.slice(0, 200).replace(/\s+/g, " ");
      return { ok: false, error: `HTTP ${response.status}${detail ? `: ${detail}` : ""}` };
    }
    let parsed: JevResponse;
    try {
      parsed = JSON.parse(text) as JevResponse;
    } catch {
      return { ok: false, error: "The answer was not JSON." };
    }
    if (!parsed || typeof parsed !== "object" || !parsed.answers) {
      return { ok: false, error: "The answer had no answers." };
    }
    return { ok: true, answers: parsed.answers as Record<string, never>, model: parsed.model };
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "AbortError") return { ok: false, error: `Timed out after ${TIMEOUT_MS / 1000}s.` };
    return { ok: false, error: (error as Error)?.message?.slice(0, 200) ?? "The request failed." };
  } finally {
    clearTimeout(timer);
  }
}

/** A source is usable when one certain question comes back answered. */
export async function probe(resolved: Resolved, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; model?: string; error?: string }> {
  const result = await askJev(resolved, JEV_PROBE_REQUEST, fetchImpl);
  if (!result.ok) return { ok: false, error: result.error };
  const ready = (result.answers as Record<string, { noul?: number }>)?.ready;
  if (typeof ready?.noul !== "number") return { ok: false, error: "The answer did not include the probe question." };
  return { ok: true, model: result.model };
}

export type ScoredReport = {
  decision: JevDecision;
  model?: string;
};

/** Score one worker report against its task. */
export async function scoreReport(
  resolved: Resolved,
  input: { task: string; summary: string; files: string[]; tests: string[] },
  fetchImpl: typeof fetch = fetch,
): Promise<ScoredReport | { error: string }> {
  const result = await askJev(resolved, decisionRequest(input), fetchImpl);
  if (!result.ok) return { error: result.error };
  return { decision: readDecision(result.answers as never), model: result.model };
}
