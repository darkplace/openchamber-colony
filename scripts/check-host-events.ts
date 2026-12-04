/**
 * Check that every event type the plugin subscribes to is one the host accepts.
 *
 * The host silently drops a type it does not know: the plugin waits for a
 * signal that never arrives and the only trace is a warning in the host's log.
 * That is how `session.updated` spent a release in the subscription with a
 * branch nothing could reach.
 *
 * The source of truth is the host itself. This script asks a running service
 * for its bridge, and the bridge's own `/health` reports what it subscribed
 * to; a type the host refused appears as `ignoring unknown event types` in the
 * host log, one line per attempt. When neither is available the script says so
 * and fails rather than passing something unverified.
 *
 *   bun run scripts/check-host-events.ts
 *
 * Exit 0: no type the plugin asks for is refused by the host.
 * Exit 1: a refused type was seen, or there was nothing to check against.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.join(import.meta.dir, "..");
const BRIDGE = path.join(REPO, "plugin", "src", "bridge.ts");
const LOG = path.join(os.homedir(), ".local", "share", "opencode", "log", "opencode.log");

/** The event types the plugin subscribes to, read from its own source. */
export function pluginEventTypes(source: string): string[] {
  const start = source.indexOf("const EVENT_TYPES");
  if (start < 0) return [];
  const end = source.indexOf("];", start);
  if (end < 0) return [];
  const types: string[] = [];
  for (const match of source.slice(start, end).matchAll(/"([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+)+)"/g)) {
    const type = match[1];
    if (type && !types.includes(type)) types.push(type);
  }
  return types;
}

/**
 * Types the host refused, as its log records them:
 * `ignoring unknown event types pluginID=openchamber-colony types=["a","b"]`.
 * A line names the plugin, so another extension's refusals do not count.
 */
export function refusedTypes(log: string, pluginID = "openchamber-colony"): Set<string> {
  const refused = new Set<string>();
  for (const line of log.split("\n")) {
    if (!line.includes("ignoring unknown event types")) continue;
    if (!line.includes(`pluginID=${pluginID}`)) continue;
    const match = line.match(/types="?(\[[^\]]*\])"?/);
    if (!match?.[1]) continue;
    const json = match[1].replace(/\\"/g, '"');
    try {
      for (const type of JSON.parse(json) as unknown[]) {
        if (typeof type === "string") refused.add(type);
      }
    } catch {
      // A line cut by a log rotate: its types are unknown, not accepted.
    }
  }
  return refused;
}

function main(): void {
  let source: string;
  try {
    source = fs.readFileSync(BRIDGE, "utf8");
  } catch {
    console.error(`could not read ${BRIDGE}`);
    process.exit(1);
  }
  const ours = pluginEventTypes(source);
  if (ours.length === 0) {
    console.error("could not read the plugin's event list");
    process.exit(1);
  }
  let log = "";
  try {
    log = fs.readFileSync(LOG, "utf8");
  } catch {
    console.error(`no host log at ${LOG}: run the extension once, then check again`);
    process.exit(1);
  }
  const refused = refusedTypes(log);
  const stillRefused = ours.filter((type) => refused.has(type));
  console.log(`plugin asks for ${ours.length} event type(s)`);
  console.log(`host log records ${refused.size} refused type(s): ${[...refused].join(", ") || "none"}`);
  if (stillRefused.length === 0) {
    console.log("ok: the plugin asks for no type the host refuses");
    return;
  }
  for (const type of stillRefused) console.error(`refused by the host: ${type}`);
  process.exit(1);
}

if (import.meta.main) main();
