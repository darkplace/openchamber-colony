#!/usr/bin/env bun
// Builds the preview harness.
//
// The UI kit is imported for real: the preview must paint what the host paints,
// including the kit's own style element and the extra state it sets on the tab
// strip. Only the host bridge (`connectHost`) is stubbed, because there is no
// host in a browser tab. A hand-rolled stand-in for the kit is how a preview
// stops being evidence: it hid a box around the active tab that the real kit
// draws on every host.
//
// The entry is generated from panel/main.ts on every build, so the preview
// can never measure a stale copy of the UI.
import { writeFileSync } from "node:fs";

const KIT = "../node_modules/@openchamber/sdk/dist/ui/index.js";

writeFileSync("preview/kit-real.ts", `export * from "${KIT}";\n`);

const source = await Bun.file("panel/main.ts").text();
const patched = source
  .replace('from "@openchamber/sdk/ui"', 'from "../preview/kit-real.ts"')
  .replace('from "@openchamber/sdk"', 'from "../preview/mock-sdk.ts"');
// The generated entry sits next to panel/main.ts so its relative imports keep
// working; it is removed right after the build.
const entry = "panel/preview-entry.ts";
writeFileSync(entry, patched);

const result = await Bun.build({
  entrypoints: [entry],
  outdir: "preview",
  naming: "panel-main.js",
  format: "iife",
  target: "browser",
  minify: false,
  sourcemap: "none",
});
await Bun.file(entry).delete();
// The status section is its own document with its own entry; without this the
// one surface nobody has looked at stays unlooked-at.
const statusEntry = "status/preview-entry.ts";
writeFileSync(
  statusEntry,
  (await Bun.file("status/main.ts").text())
    .replace('from "@openchamber/sdk/ui"', 'from "../preview/kit-real.ts"')
    .replace('from "@openchamber/sdk"', 'from "../preview/mock-sdk.ts"'),
);
const statusResult = await Bun.build({
  entrypoints: [statusEntry],
  outdir: "preview",
  naming: "status-main.js",
  format: "iife",
  target: "browser",
  minify: false,
  sourcemap: "none",
});
await Bun.file(statusEntry).delete();
if (!statusResult.success) {
  for (const log of statusResult.logs) console.error(log);
  process.exit(1);
}

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
console.log("built preview/panel-main.js against the real kit");
