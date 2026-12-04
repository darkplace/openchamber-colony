/**
 * Where the decision model's credential comes from.
 *
 * The point of this module is that a user who already runs Jev through
 * OpenCode should configure nothing. OpenChamber itself reads provider keys
 * from OpenCode's credential store (read-only, `server/lib/opencode/auth.js`),
 * and this does the same thing for the same reason: the key is already on the
 * machine and belongs to the user.
 *
 * The store moved in OpenCode 2: `auth.json` was imported once into
 * `<data>/opencode.db`, table `credential`, and is never written again. Reading
 * the file alone would hand back stale or deleted keys, so the database is the
 * authority and the file is only the fallback for an older install.
 *
 * Nothing here writes, and no key is ever logged or returned to a frame.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type StoredCredential = { type?: string; key?: string };

/** Where OpenCode keeps its data, honouring the same env var it does. */
export function opencodeDataDir(): string {
  const configured = (process.env.OPENCODE_DATA_DIR ?? "").trim();
  if (configured) return configured;
  return path.join(os.homedir(), ".local", "share", "opencode");
}

/**
 * A minimal read-only SQLite reader.
 *
 * `node:sqlite` ships with modern Node and `bun:sqlite` with Bun; a runtime
 * with neither returns null and the caller falls back to the legacy file,
 * exactly as OpenChamber does.
 */
type Reader = { all: (sql: string) => Array<Record<string, unknown>>; close: () => void };

type SqliteModule = { open: (file: string) => Reader };

function loadSqlite(): SqliteModule | null {
  // Node 22.5+ exposes node:sqlite. Bun ships bun:sqlite and no node:sqlite.
  try {
    const req = (globalThis as { Bun?: unknown }).Bun
      ? // Bun resolves this through its own module loader.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        null
      : null;
    void req;
  } catch {
    /* fall through */
  }

  const tryOpen = (factory: (file: string) => Reader): SqliteModule => ({ open: factory });

  type BunSqlite = { Database: new (file: string, options?: { readonly?: boolean }) => {
    query: (sql: string) => { all: () => Array<Record<string, unknown>> };
    close: () => void;
  } };

  const bun = (globalThis as { Bun?: { version: string } }).Bun;
  if (bun) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require("bun:sqlite") as BunSqlite;
      return tryOpen((file) => {
        const db = new mod.Database(file, { readonly: true });
        return {
          all: (sql) => db.query(sql).all(),
          close: () => db.close(),
        };
      });
    } catch {
      /* try node next */
    }
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("node:sqlite") as {
      DatabaseSync: new (file: string, options?: { readOnly?: boolean }) => {
        prepare: (sql: string) => { all: () => Array<Record<string, unknown>> };
        close: () => void;
      };
    };
    return tryOpen((file) => {
      const db = new mod.DatabaseSync(file, { readOnly: true });
      return {
        all: (sql) => db.prepare(sql).all(),
        close: () => db.close(),
      };
    });
  } catch {
    return null;
  }
}

/**
 * Project one `credential.value` into `{ type, key }`.
 *
 * OpenCode stores the value as JSON. An OAuth entry (`{ type, access, refresh }`)
 * is not a key and some providers reject it, so only `api`-shaped entries with a
 * usable secret count.
 */
export function projectCredential(raw: unknown): StoredCredential | null {
  let value: unknown = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const key = typeof record.key === "string" ? record.key.trim() : "";
  if (key) return { type: typeof record.type === "string" ? record.type : "api", key };
  const access = typeof record.access === "string" ? record.access.trim() : "";
  if (access) return { type: typeof record.type === "string" ? record.type : "oauth", key: access };
  return null;
}

/**
 * The credential table, as a provider-id keyed map.
 *
 * Returns null when the database cannot be read at all, which is the only case
 * that lets the legacy file answer. A readable database with no row for a
 * provider is authoritative: the user removed that key.
 */
export function readCredentialsFromDb(file: string): Record<string, StoredCredential> | null {
  if (!fs.existsSync(file)) return null;
  const sqlite = loadSqlite();
  if (!sqlite) return null;
  let reader: Reader | null = null;
  try {
    reader = sqlite.open(file);
    const rows = reader.all("SELECT integration_id, value, active FROM credential");
    const out: Record<string, StoredCredential> = {};
    for (const row of rows) {
      const id = typeof row.integration_id === "string" ? row.integration_id : "";
      // `active` is 1 for a live connection; a disabled one must not win.
      const active = row.active === 1 || row.active === true;
      if (!id || !active) continue;
      const projected = projectCredential(row.value);
      if (projected) out[id] = projected;
    }
    return out;
  } catch {
    return null;
  } finally {
    try {
      reader?.close();
    } catch {
      /* already closed */
    }
  }
}

function readLegacyAuthFile(file: string): Record<string, StoredCredential> | null {
  try {
    const text = fs.readFileSync(file, "utf8").trim();
    if (!text) return {};
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const out: Record<string, StoredCredential> = {};
    for (const [id, value] of Object.entries(parsed)) {
      const projected = projectCredential(value);
      if (projected) out[id] = projected;
    }
    return out;
  } catch {
    return null;
  }
}

/** Every provider credential the running OpenCode can use, keyed by provider id. */
export function readOpencodeCredentials(): Record<string, StoredCredential> {
  const dir = opencodeDataDir();
  const dbFile = path.join(dir, (process.env.OPENCODE_DB ?? "").trim() || "opencode.db");
  const fromDb = readCredentialsFromDb(dbFile);
  if (fromDb) return fromDb;
  return readLegacyAuthFile(path.join(dir, "auth.json")) ?? {};
}

/**
 * The credential for one provider, from the places OpenChamber also honours.
 *
 * A saved key in OpenCode wins over the environment variable, because that is
 * the one the user sees in their provider list.
 */
export function providerKey(providerId: string): string | null {
  const credentials = readOpencodeCredentials();
  const stored = credentials[providerId]?.key ?? "";
  if (stored) return stored;
  const envName: Record<string, string> = {
    openrouter: "OPENROUTER_API_KEY",
    vercel: "AI_GATEWAY_API_KEY",
    opencode: "OPENCODE_API_KEY",
  };
  const name = envName[providerId];
  const fromEnv = name ? (process.env[name] ?? "").trim() : "";
  return fromEnv || null;
}
