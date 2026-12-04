/**
 * Jev, resolved the way OpenChamber resolves it.
 *
 * The extension used to ask the user to pick a Jev provider a second time, with
 * its own list of six sources. That was wrong: OpenChamber already has that
 * choice (`classification.json`), the keys live where OpenChamber keeps them,
 * and a second control that can disagree with the first is a bug waiting to
 * happen. Now there is one switch:
 *
 *   off  → nothing is sent anywhere.
 *   on   → Jev goes wherever OpenChamber's own routing says it goes.
 *
 * `resolveOpenChamber` mirrors `server/lib/routing/classifier.js`:
 * `resolveClassifier` (the pick, what is usable, and the fallback order) and
 * `classifierEndpoint` (where a request goes). Reimplemented rather than
 * imported, because the extension cannot import from the host's source, but the
 * tables and the order are copied deliberately so the two agree.
 */
import fs from "node:fs";
import path from "node:path";
import { providerKey, readOpencodeCredentials, opencodeDataDir } from "./credentials.ts";
import { normalizeCustomEndpoint, type JevProvider } from "./jev.ts";

/** The sources OpenChamber offers. Same ids, so a stored pick is read as is. */
export const OPENCHAMBER_SOURCES = [
  "off",
  "zen-promo",
  "zen-key",
  "openrouter",
  "vercel",
  "typesafe",
  "custom",
] as const;

export type OpenChamberSource = (typeof OPENCHAMBER_SOURCES)[number];

/**
 * What OpenChamber tries when the picked source cannot be used right now.
 * Copied verbatim from `classifier.js`: a key OpenChamber set up beats one
 * borrowed from OpenCode.
 */
const FALLBACK_ORDER: OpenChamberSource[] = ["typesafe", "custom", "openrouter", "vercel", "zen-key"];

/** Zen's promotional model, free while the promotion lasts. */
const ZEN_JEV: JevProvider = {
  url: "https://opencode.ai/zen/v1",
  path: "/systemone",
  model: "jev-1.13-free",
  auth: "none",
  headers: { "x-opencode-client": "openchamber" },
};

const ZEN_JEV_PAID: JevProvider = { ...ZEN_JEV, model: "jev-1.13", auth: "bearer" };

const OPENROUTER_JEV: JevProvider = {
  url: "https://openrouter.ai/api",
  path: "/v1/systemone",
  model: "jev-latest",
  auth: "bearer",
};

const VERCEL_JEV: JevProvider = {
  url: "https://ai-gateway.vercel.sh/typesafe/v1",
  path: "/systemone",
  model: "typesafe-ai/jev",
  auth: "bearer",
};

const TYPESAFE_JEV: JevProvider = {
  url: "https://api.typesafe.ai/v1",
  path: "/systemone",
  model: "jev-latest",
  auth: "bearer",
};

/** OpenChamber's data directory: the same one its server reads. */
export function openchamberDataDir(): string {
  const configured = (process.env.OPENCHAMBER_DATA_DIR ?? "").trim();
  if (configured) return configured;
  return path.join(process.env.HOME ?? "", ".config", "openchamber");
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    const text = fs.readFileSync(file, "utf8").trim();
    if (!text) return null;
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function configuredSource(dir: string): OpenChamberSource | null {
  const raw = readJson(path.join(dir, "classification.json"));
  const source = typeof raw?.source === "string" ? raw.source.trim() : "";
  return (OPENCHAMBER_SOURCES as readonly string[]).includes(source) ? (source as OpenChamberSource) : null;
}

/** The TypeSafe key OpenChamber stores for itself, never in OpenCode. */
function typesafeKey(dir: string): string | null {
  for (const name of ["routing-auth.json", "classification-auth.json"]) {
    const raw = readJson(path.join(dir, name));
    const value = typeof raw?.token === "string" ? raw.token : typeof raw?.key === "string" ? raw.key : "";
    if (value.trim()) return value.trim();
  }
  return null;
}

/** The custom System One endpoint OpenChamber stores, key included when present. */
function customEndpoint(dir: string): JevProvider | null {
  const raw = readJson(path.join(dir, "classifier-endpoint.json"));
  if (!raw || typeof raw.url !== "string") return null;
  const base = normalizeCustomEndpoint(raw.url);
  if (!base) return null;
  const model = typeof raw.model === "string" && raw.model.trim() ? raw.model.trim() : base.model;
  return { ...base, model, auth: typeof raw.key === "string" && raw.key.trim() ? "bearer" : "none" };
}

export type ResolvedOpenChamber = {
  /** Where Jev goes on this machine, or null when OpenChamber has it off. */
  provider: JevProvider | null;
  /** The OpenChamber source that answered. */
  source: OpenChamberSource | null;
  /** The source OpenChamber has selected, even when another one answered. */
  selected: OpenChamberSource | null;
  key: string | null;
  /** Why there is no provider, in one line the settings page can show. */
  reason: string | null;
};

/**
 * Resolve Jev the way OpenChamber would.
 *
 * `zen-promo` is deliberately never a fallback, exactly as in OpenChamber: the
 * free model sees conversation excerpts, so only an explicit pick sends
 * anything there.
 */
export function resolveOpenChamber(): ResolvedOpenChamber {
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

  const usable: Record<OpenChamberSource, boolean> = {
    off: true,
    "zen-promo": true,
    "zen-key": Boolean(zenKey),
    openrouter: Boolean(openrouterKey),
    vercel: Boolean(vercelKey),
    typesafe: Boolean(ownTypesafe),
    custom: Boolean(custom),
  };

  const effective: OpenChamberSource | null = usable[selected]
    ? selected
    : FALLBACK_ORDER.find((source) => usable[source]) ?? null;

  if (!effective) {
    return {
      provider: null,
      source: null,
      selected,
      key: null,
      reason: `OpenChamber selected "${selected}", but none of its sources has a usable credential.`,
    };
  }

  if (effective === "typesafe") {
    return { provider: TYPESAFE_JEV, source: effective, selected, key: ownTypesafe, reason: null };
  }
  if (effective === "custom" && custom) {
    const raw = readJson(path.join(dir, "classifier-endpoint.json"));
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
  // zen-promo: no credential, and only ever reached because the user picked it.
  return { provider: ZEN_JEV, source: "zen-promo", selected, key: null, reason: null };
}
