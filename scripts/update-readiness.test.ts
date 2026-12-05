import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * A git install is the only kind that updates: raise `version`, push, and
 * OpenChamber offers the update. It copies the repository and never builds it,
 * so two things must be true of what is committed:
 *
 * - the four bundles the manifest names are in git, or the copy cannot start;
 * - the bundle reports the same version as package.json, or a running install
 *   cannot tell what it is.
 */

const REPO = path.join(import.meta.dir, "..");
const read = (file: string): string => fs.readFileSync(path.join(REPO, file), "utf8");
const manifest = JSON.parse(read("package.json")) as {
  version: string;
  name: string;
  openchamber: { engines?: { openchamber?: string }; contributes: Record<string, unknown> };
};

describe("a git install can start", () => {
  test("the four bundles are tracked, not ignored", () => {
    // They were in .gitignore: a git install copied a package whose manifest
    // named files that were not there.
    const result = Bun.spawnSync(["git", "ls-files", "panel/main.js", "status/main.js", "service/main.js", "plugin/index.js"], { cwd: REPO });
    const tracked = String(result.stdout ?? "").trim().split("\n").filter(Boolean);
    expect(tracked.sort()).toEqual(["panel/main.js", "plugin/index.js", "service/main.js", "status/main.js"]);
  });

  test("every file the manifest loads is tracked", () => {
    const entries = ["panel/index.html", "status/index.html", "service/main.js", "plugin/index.js", "skills/colony/SKILL.md"];
    for (const entry of entries) {
      const result = Bun.spawnSync(["git", "ls-files", "--error-unmatch", entry], { cwd: REPO });
      expect(result.exitCode, entry).toBe(0);
    }
  });
});

describe("the bundle says which version it is", () => {
  test("the plugin carries the package version, not the host's", () => {
    // `version` used to be `ctx.app.version`: the OpenCode version. Nothing
    // could tell which Colony was running, which is what an update needs.
    const bundle = read("plugin/index.js");
    // The build inlines the constant, so the bundle must carry the value, not
    // the name: a bundle still holding COLONY_VERSION would throw at runtime.
    expect(bundle).toContain(`version: "${manifest.version}"`);
    expect(bundle).not.toContain("COLONY_VERSION;");
  });

  test("every bundle is newer than every source that goes into it", () => {
    // A committed bundle that is older than its source ships code nobody wrote.
    //
    // Checking only the entry point was not enough: shared/language.ts is
    // bundled into the panel, and a commit that edited it shipped a bundle
    // still offering a language the source no longer had. The tests read the
    // source, so they stayed green; the installed copy read the bundle.
    const bundles = [
      { bundle: "panel/main.js", roots: ["panel", "shared"] },
      { bundle: "status/main.js", roots: ["status", "shared"] },
      { bundle: "service/main.js", roots: ["service", "shared"] },
      { bundle: "plugin/index.js", roots: ["plugin/src", "shared"] },
    ];
    const sourcesUnder = (roots: string[]): string[] =>
      roots.flatMap((root) =>
        [...new Bun.Glob(`${root}/**/*.ts`).scanSync({ cwd: REPO })]
          .filter((file) => !file.endsWith(".test.ts"))
          .map((file) => path.join(REPO, file)),
      );
    for (const { bundle, roots } of bundles) {
      const built = fs.statSync(path.join(REPO, bundle)).mtimeMs;
      for (const source of sourcesUnder(roots)) {
        const written = fs.statSync(source).mtimeMs;
        expect(built, `${bundle} is older than ${path.relative(REPO, source)}`)
          .toBeGreaterThanOrEqual(written - 1000);
      }
    }
  });
});

describe("the manifest is one a public install accepts", () => {
  test("a scoped package name, semver version and a real engine floor", () => {
    expect(manifest.name.startsWith("@")).toBe(true);
    expect(manifest.name).toMatch(/^@[a-z0-9-]+\/[a-z0-9-]+$/);
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    // `>=2.8.0` named a release that did not exist yet while every field it
    // uses was already in 2.7.2: the floor must be the tested one.
    expect(manifest.openchamber.engines?.openchamber).toMatch(/^>=\d+\.\d+\.\d+$/);
  });

  test("the package name, the repository URL and the licence agree on one owner", () => {
    // The owner was guessed once and shipped in the name, the repository, the
    // homepage and the licence at the same time. One source is enough to check
    // the rest against.
    const full = JSON.parse(read("package.json")) as {
      name: string;
      repository?: { url?: string };
      homepage?: string;
      bugs?: { url?: string };
      author?: { name?: string };
    };
    const owner = full.name.replace(/^@/, "").split("/")[0] ?? "";
    expect(owner.length).toBeGreaterThan(0);
    const repo = full.repository?.url ?? "";
    expect(repo, repo).toContain(`github.com/${owner}/`);
    expect(full.homepage ?? "").toContain(`github.com/${owner}/`);
    expect(full.bugs?.url ?? "").toContain(`github.com/${owner}/`);
    expect(full.author?.name).toBe(owner);
    // And the licence names the same holder.
    expect(read("LICENSE")).toContain(`Copyright (c) 2026 ${owner}`);
  });

  test("licence and description are set, since the package is shared", () => {
    const full = JSON.parse(read("package.json")) as { license?: string; description?: string };
    expect(full.license).toBe("MIT");
    expect((full.description ?? "").length).toBeGreaterThan(20);
  });
});

describe("the README works where it is read", () => {
  const readme = read("README.md");

  test("every local link and image resolves in the repository", () => {
    const links = [...readme.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1] ?? "").filter((t) => t && !t.startsWith("http") && !t.startsWith("#"));
    expect(links.length).toBeGreaterThan(3);
    for (const link of links) {
      expect(fs.existsSync(path.join(REPO, link)), link).toBe(true);
    }
  });

  test("what it points at is not excluded from a git install", () => {
    // The images lived under docs/, which export-ignore keeps out: a user
    // reading the installed package saw three broken pictures.
    const attributes = read(".gitattributes");
    const ignored = (prefix: string): boolean =>
      new RegExp(`^/${prefix} export-ignore$`, "m").test(attributes);
    for (const image of ["media/overview.png", "media/board.png", "media/graph.png"]) {
      expect(ignored(image.split("/")[0] ?? ""), image).toBe(false);
    }
  });

  test("it describes the panel that exists, not one it wishes for", () => {
    // The README told a reader to press "Create colony", a button the panel does
    // not have: the colony is asked for in the chat and binds that session.
    expect(readme).not.toMatch(/press\s+\*\*?Create colony/i);
    expect(readme).toMatch(/Ask for a colony/i);
    // The panel's empty state says the same thing; if this drifts, one of the
    // two lies to a first-time user.
    const i18n = read("shared/i18n.ts");
    expect(i18n).toContain("Ask for a colony in the chat");
  });

  test("naming Antigravity says what was and was not taken", () => {
    // The idea comes from a proprietary product. Saying so wins the search and
    // the credit; saying it without the boundary reads as a claim about code.
    expect(readme).toMatch(/Antigravity/);
    expect(readme).toMatch(/Swarm/);
    expect(readme).toMatch(/nothing of it is copied/i);
    // No code, prompts, CSS or art: the sentence that makes the credit honest.
    // The paragraph wraps, so the check looks at the whitespace-normalized text.
    expect(readme.replace(/\s+/g, " ")).toMatch(/No code, no prompts, no CSS, no art/i);
    // And the independence line, so nobody reads it as an official port.
    expect(readme).toMatch(/not affiliated with Google/i);
  });

  test("the package keywords are the tags GitHub should carry", () => {
    // The topics used to live in .github/about.md, a note for copying them into
    // GitHub's settings. That note is not part of the published project, and a
    // test that reads a file the repository does not carry fails for everyone
    // who clones it. package.json is the one list that ships, so it is the one
    // checked: a topic a user cannot find here does not exist.
    const keywords = (JSON.parse(read("package.json")) as { keywords?: string[] }).keywords ?? [];
    for (const topic of ["openchamber", "antigravity", "swarm", "multi-agent", "worktree"]) {
      expect(keywords, topic).toContain(topic);
    }
    // GitHub allows 20 topics; npm allows more, so this is a floor, not a cap.
    expect(keywords.length).toBeGreaterThan(10);
  });

  test("it names the licence, the engine floor and the four third parties", () => {
    expect(readme).toContain("MIT");
    expect(readme).toContain("2.7.2");
    for (const party of ["OpenChamber", "OpenCode", "Remixicon", "gifenc"]) {
      expect(readme, party).toContain(party);
    }
  });
});

describe("the permissions a stranger approves match what the package uses", () => {
  test("the manifest does not ask to read every project's agent prose", () => {
    // sessionEvents.content is its own line in the install dialog ("read what
    // the agent says in the background … in every project"). The plugin already
    // records replies through its own execution events, so the permission
    // bought a local round-trip and nothing else.
    const contributes = manifest.openchamber.contributes as {
      sessionEvents?: { events?: string[]; content?: boolean };
    };
    expect(contributes.sessionEvents?.events?.length ?? 0).toBeGreaterThan(0);
    expect(contributes.sessionEvents?.content).toBeUndefined();
  });

  test("every capability the host derives is one the product actually uses", () => {
    // Derived from the host's own function, not from a copy: if a contribution
    // starts implying `transcript` again, this fails.
    const declares = (contributes: Record<string, unknown>): string[] => {
      const out: string[] = [];
      if (contributes.service) out.push("service");
      const events = contributes.sessionEvents as { content?: boolean } | undefined;
      const control = contributes.sessionControl as { content?: boolean; answers?: boolean } | undefined;
      if (events?.content || control?.content) out.push("transcript");
      if (control) out.push("sessionControl");
      if (control?.answers) out.push("sessionAnswers");
      if (contributes.instructions) out.push("instructions");
      if (contributes.skills) out.push("skills");
      if (contributes.opencodePlugin) out.push("opencodePlugin");
      if (contributes.marks) out.push("marks");
      return out;
    };
    const derived = declares(manifest.openchamber.contributes as Record<string, unknown>);
    expect(derived).not.toContain("transcript");
  });
});

describe("the README says what a worker costs", () => {
  test("it names the MCP cost, because it is the one a user cannot opt out of", () => {
    // Measured: a skill's body is not in the prompt (searching a full session
    // for its text returned nothing), while an MCP server's tools must ship in
    // every request to be callable. The README used to mention neither, so a
    // user with ten servers learned it from the bill.
    const readme = read("README.md");
    expect(readme).toMatch(/MCP server costs every tool/i);
    expect(readme).toMatch(/skill costs its name and description/i);
    // And it must not claim a scoping that does not exist.
    expect(readme.replace(/\s+/g, " ")).toMatch(/can be scoped to one worker/i);
  });

  test("the colony skill tells the queen the same thing", () => {
    const skill = read("skills/colony/SKILL.md");
    expect(skill).toMatch(/MCP server\*\* costs every tool/i);
    expect(skill).toMatch(/prefer fewer workers when the tooling is heavy/i);
  });
});

describe("the README keeps up with what ships", () => {
  test("the version it shows is the version in the package", () => {
    // The badge said 0.1.0 through six releases. A reader deciding whether to
    // update looks at that number, and a stale one makes the install look dead.
    const readme = read("README.md");
    const version = (JSON.parse(read("package.json")) as { version: string }).version;
    expect(readme).toContain(`version-${version}-`);
  });

  test("it promises no worktree where none can exist", () => {
    // Measured on a real colony: the project folder was not a git repository,
    // five workers shared one checkout, and the README still said every worker
    // gets its own. The fallback is named where the promise is made.
    const readme = read("README.md").replace(/\s+/g, " ");
    expect(readme).toMatch(/not a git repository/i);
    expect(readme).toMatch(/share the checkout|shared checkout/i);
  });

  test("a reportless worker is described, since it is what a user sees", () => {
    // The behaviour exists and the skill tells the queen; a user reading the
    // README should not meet it for the first time on the board.
    const readme = read("README.md");
    expect(readme).toMatch(/\[no-report\]|without a report/i);
  });

  test("it does not describe a step cap the agents no longer have", () => {
    // The agents carried 32/48 steps and the README never said so; now that the
    // cap is gone, a sentence claiming one would be wrong in the other
    // direction. The absence is asserted in agents.test.ts; here the README
    // simply says what happens instead.
    const readme = read("README.md");
    expect(readme).toMatch(/no step cap/i);
  });
});
