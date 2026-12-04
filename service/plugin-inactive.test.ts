import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * What the panel is told when the OpenCode plugin is not loaded.
 *
 * The host's own documentation describes the case: when OpenChamber did not
 * start the OpenCode it talks to, or the environment sets its own
 * OPENCODE_CONFIG, the extension's plugin never arrives. The service answered
 * "starting" for it, which the panel rendered as "the colony service is
 * starting, try again in a moment", a wait that never ends because the plugin
 * is not late, it is absent.
 *
 * This starts the real service with the real bridge directory layout and a
 * fake plugin, so the answer comes from the code that runs in the host.
 */

type BridgeHealth = { ok?: boolean; active?: boolean; tools?: number };

const home = fs.mkdtempSync(path.join(os.tmpdir(), "colony-plugin-state-"));
const bridgesDir = path.join(home, ".local", "state", "openchamber-colony", "bridges");
fs.mkdirSync(bridgesDir, { recursive: true });

/** A plugin that is registered, answers, and has no colony tools. */
function fakePlugin(health: BridgeHealth): { port: number; stop: () => void } {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/health") return Response.json(health);
      return new Response("not found", { status: 404 });
    },
  });
  return { port: server.port ?? 0, stop: () => server.stop(true) };
}

function writeBridge(projectID: string, directory: string, port: number, token: string): void {
  fs.writeFileSync(
    path.join(bridgesDir, `${projectID}.json`),
    JSON.stringify({ projectID, directory, canonical: directory, port, token }),
  );
}

const directory = path.join(home, "project");
fs.mkdirSync(directory, { recursive: true });

let service: ReturnType<typeof Bun.spawn> | null = null;
let servicePort = 0;
const plugins: Array<{ stop: () => void }> = [];

/** A port the service accepts: it refuses 0, since the host always names one. */
async function freePort(): Promise<number> {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const port = probe.port ?? 0;
  probe.stop(true);
  return port;
}

async function startService(): Promise<void> {
  const port = await freePort();
  service = Bun.spawn(["bun", path.join(import.meta.dir, "main.ts")], {
    env: { ...process.env, HOME: home, OPENCHAMBER_SERVICE_PORT: String(port), OPENCHAMBER_SERVICE_TOKEN: "" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const reader = (service.stdout as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const match = buffer.match(/listening on 127\.0\.0\.1:(\d+)/);
    if (match?.[1]) {
      servicePort = Number(match[1]);
      return;
    }
  }
  const err = await new Response(service.stderr as ReadableStream<Uint8Array>).text().catch(() => "");
  throw new Error(`the service did not report a port: ${buffer} / ${err}`);
}

async function state(projectID: string): Promise<{ code?: string; status?: string; health?: BridgeHealth }> {
  const response = await fetch(`http://127.0.0.1:${servicePort}/state?directory=${encodeURIComponent(directory)}`);
  expect(response.status).toBe(200);
  return (await response.json()) as { code?: string; status?: string; health?: BridgeHealth };
}

beforeAll(async () => {
  // A registered plugin with no tools: the case that never becomes "starting".
  const inactive = fakePlugin({ ok: true, active: true, tools: 0 });
  plugins.push(inactive);
  writeBridge("inactive", directory, inactive.port, "token-inactive");
  await startService();
});

afterAll(() => {
  for (const plugin of plugins) plugin.stop();
  service?.kill();
  fs.rmSync(home, { recursive: true, force: true });
});

describe("a plugin that is registered but not loaded", () => {
  test("is reported as inactive, not as a service still starting", async () => {
    const answer = await state("inactive");
    expect(answer.code).toBe("PLUGIN_INACTIVE");
    // And it carries the health that says why, so the panel can be specific
    // instead of guessing.
    expect(answer.health?.tools).toBe(0);
  });

  test("a bridge nobody answers for is still a start in progress", async () => {
    // This is the case the old message described correctly: the plugin writes
    // its bridge file and then crashes, or the service asks while it boots.
    const gone = fakePlugin({ ok: true, active: true, tools: 4 });
    gone.stop();
    // The port is free again, but a stale bridge file still names it: the
    // service asks and finds nobody home.
    writeBridge("gone", directory, gone.port, "token-gone");
    const answer = await state("gone");
    expect(answer.code).toBe("NO_BRIDGE");
  });
});
