#!/usr/bin/env bun
// Builds the three OpenChamber entries and the OpenCode plugin.
// Panel/status: classic IIFE (the iframe cannot load ESM).
// Service/plugin: Node ESM (already compiled; OpenChamber does not compile TS).

import { rm } from "node:fs/promises";
import fs from "node:fs";

/**
 * The version the bundle reports at runtime.
 *
 * A git install copies this repository; nobody rebuilds it. The bundle therefore
 * has to carry the version of the package it was built from, or an update check
 * compares a stale constant with a fresh manifest. It is read here and inlined,
 * so `bun run build` and `package.json` cannot disagree after a build.
 */
const VERSION = (JSON.parse(fs.readFileSync("package.json", "utf8")) as { version: string }).version;

type Build = {
  entry: string;
  outdir: string;
  naming: string;
  format: "iife" | "esm";
  target: "browser" | "node";
  external?: string[];
};

const builds: Build[] = [
  { entry: "panel/main.ts", outdir: "panel", naming: "main.js", format: "iife", target: "browser" },
  { entry: "status/main.ts", outdir: "status", naming: "main.js", format: "iife", target: "browser" },
  { entry: "service/main.ts", outdir: "service", naming: "main.js", format: "esm", target: "node", external: ["node:*"] },
  { entry: "plugin/src/index.ts", outdir: "plugin", naming: "index.js", format: "esm", target: "node", external: ["node:*"] },
];

for (const build of builds) {
  await rm(`${build.outdir}/${build.naming}`, { force: true });
}

for (const build of builds) {
  const result = await Bun.build({
    entrypoints: [build.entry],
    outdir: build.outdir,
    naming: build.naming,
    format: build.format,
    target: build.target,
    external: build.external,
    minify: false,
    sourcemap: "none",
    define: { COLONY_VERSION: JSON.stringify(VERSION) },
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  console.log(`built ${build.entry} -> ${build.outdir}/${build.naming}`);
}
