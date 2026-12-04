import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { BridgeInfo } from "../../shared/types.ts";
import { permissionGateReady } from "./permissions.ts";
import type { ColonyRuntime } from "./runtime.ts";
import { ColonyStore } from "./store.ts";
import type { PluginContext, PluginEvent } from "./types.ts";

const EVENT_TYPES = [
  // execution.* is what OpenCode 2.4 publishes for a turn; session.idle is
  // kept as a fallback because older hosts only emit it.
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "session.deleted",
  // An archive is its own event on 2.4, not a field of another event.
  "session.archived",
  "session.unarchived",
  "permission.asked",
];

const pluginDir = path.dirname(fileURLToPath(import.meta.url));

function pluginIsActive(): boolean {
  if (!existsSync(path.join(pluginDir, "index.js"))) return false;
  const configPath = process.env.OPENCODE_CONFIG;
  if (!configPath) return true;
  try {
    const config = JSON.parse(readFileSync(configPath, "utf8")) as { plugins?: unknown };
    if (!Array.isArray(config.plugins)) return true;
    return config.plugins.some(
      (entry) => typeof entry === "string" && path.resolve(entry) === path.resolve(pluginDir),
    );
  } catch {
    return true;
  }
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;
    const direct = value.message ?? value.error ?? value._tag ?? value.name;
    if (typeof direct === "string" && direct.trim()) return direct;
    try {
      return JSON.stringify(error).slice(0, 800);
    } catch {
      return Object.prototype.toString.call(error);
    }
  }
  return String(error ?? "Unknown error");
}

export type BridgeHandle = {
  port: number;
  token: string;
  file: string;
  close: () => Promise<void>;
};

const bridges = new Map<string, BridgeHandle>();

export function bridgesDir(): string {
  return path.join(os.homedir(), ".local", "state", "openchamber-colony", "bridges");
}

export function bridgeFile(projectID: string): string {
  return path.join(bridgesDir(), `${projectID}.json`);
}

export async function startBridge(
  ctx: PluginContext,
  runtime: ColonyRuntime,
  _store: ColonyStore,
): Promise<BridgeHandle> {
  const projectID = ctx.location.project.id;
  const existing = bridges.get(projectID);
  if (existing) return existing;

  const token = randomBytes(24).toString("hex");
  const clients = new Set<http.ServerResponse>();
  let eventsStarted = false;
  let eventsAbort: AbortController | null = null;
  let notifyTimer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const startEvents = (): void => {
    if (eventsStarted || closed) return;
    eventsStarted = true;
    eventsAbort = new AbortController();
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: EVENT_TYPES,
          signal: eventsAbort?.signal,
        })) {
          try {
            await runtime.handleEvent(event as PluginEvent);
          } catch (error) {
            console.error("[colony] event handler failed", error);
          }
        }
      } catch (error) {
        if (!closed) console.error("[colony] event stream stopped", error);
      }
    })();
  };

  const broadcast = (payload: unknown): void => {
    const frame = `event: state\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of [...clients]) {
      try {
        client.write(frame);
      } catch {
        clients.delete(client);
      }
    }
  };

  const scheduleNotify = (): void => {
    if (closed || notifyTimer) return;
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

  const send = (res: http.ServerResponse, status: number, body: unknown): void => {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    res.end(text);
  };

  const readBody = async (req: http.IncomingMessage): Promise<string> => {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.byteLength;
      if (size > 256 * 1024) throw new Error("Request body too large");
      chunks.push(buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
  };

  const handle = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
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
        // The host's version, and this extension's own. The field used to be
        // named `version` and carried the host's, so nothing could tell which
        // Colony was running, which is exactly what an update needs to know.
        host: ctx.app.version,
        version: COLONY_VERSION,
        tools,
        active: pluginIsActive(),
        permissionGate: permissionGateReady(),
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
        const body = JSON.parse(raw || "{}") as { op?: string; args?: Record<string, unknown> };
        if (!body.op) throw new Error("op is required");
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
        connection: "keep-alive",
      });
      res.write(": connected\n\n");
      clients.add(res);
      const heartbeat = setInterval(() => {
        try {
          res.write(": heartbeat\n\n");
        } catch {
          clearInterval(heartbeat);
          clients.delete(res);
        }
      }, 20_000);
      const initial = await runtime.state().catch(() => null);
      if (initial) broadcast({ type: "state", state: initial, at: Date.now() });
      req.on("close", () => {
        clearInterval(heartbeat);
        clients.delete(res);
      });
      return;
    }

    send(res, 404, { ok: false, error: "Not found" });
  };

  const server = http.createServer((req, res) => {
    void handle(req, res).catch((error) => {
      console.error("[colony] bridge request failed", error);
      if (!res.headersSent) send(res, 500, { ok: false, error: "Bridge error" });
      else res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const file = bridgeFile(projectID);
  const info: BridgeInfo = {
    port,
    token,
    directory: ctx.location.directory,
    canonical: ctx.location.project.canonical,
    projectID,
    pid: process.pid,
    startedAt: Date.now(),
  };
  await fs.mkdir(bridgesDir(), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(info, null, 2)}\n`, { mode: 0o600 });
  await fs.chmod(file, 0o600).catch(() => undefined);

  runtime.setBridge({ port, canonical: info.canonical, projectID });
  runtime.setOnChange(scheduleNotify);

  const bridge: BridgeHandle = {
    port,
    token,
    file,
    close: async () => {
      if (closed) return;
      closed = true;
      eventsAbort?.abort();
      if (notifyTimer) clearTimeout(notifyTimer);
      for (const client of clients) {
        try {
          client.end();
        } catch {
          // ignore
        }
      }
      clients.clear();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      try {
        const current = JSON.parse(await fs.readFile(file, "utf8")) as Partial<BridgeInfo>;
        if (current.pid === process.pid && current.port === port) await fs.unlink(file);
      } catch {
        // The file is gone or was replaced by a newer process.
      }
      bridges.delete(projectID);
    },
  };
  bridges.set(projectID, bridge);
  return bridge;
}

export async function stopBridge(projectID: string): Promise<void> {
  const bridge = bridges.get(projectID);
  if (!bridge) return;
  await bridge.close();
}
