/**
 * Build the extension package from an explicit list.
 *
 * The zip is what a user installs. Earlier versions were made with `zip -r` over
 * the repository, so the archive carried the ADRs, the preview harness, the
 * build scripts, the tests and every source file: about 3 MB of things a user
 * never opens, and sources that make the package look like a checkout.
 *
 * `docs/packaging.md` is the list. This script reads it from here, refuses to
 * build when the list and the manifest disagree, and never copies a test, a
 * source map, or one of the folders that are repository-only.
 *
 *   bun run package [--out <path>]
 */
import fs from "node:fs";
import path from "node:path";

const REPO = path.join(import.meta.dir, "..");

/** Files and folders that ship, with the reason recorded in docs/packaging.md. */
export const SHIPPED = [
  "package.json",
  "README.md",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "panel/index.html",
  "panel/main.js",
  "panel/styles.css",
  "panel/textures",
  "panel/icon.svg",
  "panel/ant.svg",
  // Only the sheets the code loads. The folder also holds the frames each sheet
  // was packed from, previews and gifs: 400 KB a user never asks for. The list
  // of what is loaded is exactly what panel/main.js and shared/sprites.ts name.
  "assets/ant/queen/queen.png",
  "assets/ant/state-blocked/sheet.png",
  "assets/ant/state-carry/sheet.png",
  "assets/ant/state-newborn/sheet.png",
  "assets/ant/worker-amber/sheet.png",
  "assets/ant/worker-green/sheet.png",
  "assets/ant/worker-violet/sheet.png",
  "status/index.html",
  "status/main.js",
  "status/styles.css",
  "service/main.js",
  "plugin/index.js",
  "skills/colony/SKILL.md",
] as const;

/** Folders that belong to the repository and must never reach a user. */
export const REPOSITORY_ONLY = ["docs", "preview", "scripts", "shared", ".github", ".upstream"] as const;

/** True for a path the package must refuse to carry. */
export function forbidden(entry: string): string | null {
  const clean = entry.replace(/\\/g, "/").replace(/^\.\//, "");
  const first = clean.split("/")[0] ?? "";
  if ((REPOSITORY_ONLY as readonly string[]).includes(first)) return `${first}/ is repository-only`;
  if (/\.test\.ts$/.test(clean)) return "a test file";
  if (/\.map$/.test(clean)) return "a source map";
  if (clean.startsWith(".")) return "a dot path";
  return null;
}

/** The entry files the manifest names, so a rename cannot pass unnoticed. */
export function manifestEntries(manifest: unknown): string[] {
  const contributions = ((manifest as { openchamber?: { contributes?: Record<string, unknown> } })?.openchamber?.contributes ??
    {}) as Record<string, unknown>;
  const entries: string[] = [];
  const take = (value: unknown, field: string): void => {
    if (typeof value === "string") {
      // A contributed folder (skills, the plugin) is an entry too.
      entries.push(value);
      return;
    }
    if (value && typeof value === "object" && typeof (value as { entry?: unknown }).entry === "string") {
      entries.push(String((value as { entry: string }).entry));
      return;
    }
    void field;
  };
  for (const field of ["panel", "statusSection", "service", "opencodePlugin", "skills"]) take(contributions[field], field);
  return entries;
}

/** Every file the list expands to, relative to the repository. */
export function collect(repo = REPO): { files: string[]; problems: string[] } {
  const files: string[] = [];
  const problems: string[] = [];
  const walk = (relative: string): void => {
    const full = path.join(repo, relative);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(full);
    } catch {
      problems.push(`${relative} is listed but missing`);
      return;
    }
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(full).sort()) walk(path.posix.join(relative.replace(/\\/g, "/"), name));
      return;
    }
    const reason = forbidden(relative);
    if (reason) {
      problems.push(`${relative} is in the list but is ${reason}`);
      return;
    }
    files.push(relative.replace(/\\/g, "/"));
  };
  for (const entry of SHIPPED) walk(entry);
  return { files, problems };
}

/** The manifest says what it loads; the list must carry it. */
export function checkAgainstManifest(repo = REPO): string[] {
  const problems: string[] = [];
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
  } catch (error) {
    return [`package.json cannot be read: ${String((error as Error)?.message ?? error)}`];
  }
  const shipped = new Set(SHIPPED as readonly string[]);
  const covers = (entry: string): boolean =>
    [...shipped].some((item) => entry === item || entry.startsWith(`${item.replace(/\/$/, "")}/`) || item.startsWith(`${entry.replace(/\/$/, "")}/`));
  for (const entry of manifestEntries(manifest)) {
    if (!covers(entry)) problems.push(`the manifest loads ${entry}, which the package does not carry`);
  }
  return problems;
}

function main(): void {
  const outFlag = process.argv.indexOf("--out");
  const version = JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf8")).version as string;
  const out = outFlag > 0 && process.argv[outFlag + 1]
    ? path.resolve(process.argv[outFlag + 1])
    : path.join(REPO, "dist", `openchamber-colony-${version}.zip`);

  const { files, problems } = collect();
  problems.push(...checkAgainstManifest());
  if (problems.length > 0) {
    for (const problem of problems) console.error(`refused: ${problem}`);
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (fs.existsSync(out)) fs.rmSync(out);
  const listing = files.map((file) => `  ${file}`).join("\n");
  console.log(`packaging ${files.length} file(s) into ${out}`);
  console.log(listing);
  const result = Bun.spawnSync(["zip", "-q", "-X", "-9", out, ...files], { cwd: REPO });
  if (result.exitCode !== 0) {
    console.error(String(result.stderr ?? ""));
    process.exit(result.exitCode ?? 1);
  }
  const bytes = fs.statSync(out).size;
  console.log(`ok: ${path.relative(REPO, out)} (${(bytes / 1024).toFixed(0)} KB)`);
}

if (import.meta.main) main();
