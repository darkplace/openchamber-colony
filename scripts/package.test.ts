import { describe, expect, test } from "bun:test";
import { checkAgainstManifest, collect, forbidden, manifestEntries, REPOSITORY_ONLY, SHIPPED } from "./package.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The zip is what a user installs. It used to be built with `zip -r` over the
 * repository, so it carried the ADRs, the preview harness, the tests and every
 * source file: about 3 MB of things a user never opens.
 *
 * The list lives in scripts/package.ts. These tests keep
 * it honest: nothing excluded can creep in, nothing the manifest loads can fall
 * out, and the package must work standing alone.
 */

describe("the package carries only what it needs", () => {
  test("the collected files exist and none is repository-only", () => {
    const { files, problems } = collect();
    expect(problems).toEqual([]);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      expect(forbidden(file), file).toBeNull();
    }
  });

  test("the four bundles the host loads are in", () => {
    const { files } = collect();
    for (const entry of ["panel/main.js", "status/main.js", "service/main.js", "plugin/index.js"]) {
      expect(files, entry).toContain(entry);
    }
  });

  test("nothing from docs, preview, scripts or a test ships", () => {
    const { files } = collect();
    for (const prefix of ["docs/", "preview/", "scripts/", "shared/"]) {
      expect(files.some((file) => file.startsWith(prefix))).toBe(false);
    }
    expect(files.some((file) => file.endsWith(".test.ts"))).toBe(false);
    expect(files.some((file) => file.endsWith(".map"))).toBe(false);
  });

  test("the sprite sheets the code loads are in, and the frames are not", () => {
    // The folder holds the frames each sheet was packed from, previews and
    // gifs: 400 KB a user never asks for.
    const { files } = collect();
    expect(files).toContain("assets/ant/worker-amber/sheet.png");
    expect(files).toContain("assets/ant/queen/queen.png");
    expect(files.some((file) => /frame-\d/.test(file))).toBe(false);
    expect(files.some((file) => file.endsWith("preview.png"))).toBe(false);
  });
});

describe("what a stray path would do", () => {
  test("each excluded folder is refused with a reason", () => {
    expect(forbidden("docs/adr/0001.md")).toContain("repository-only");
    expect(forbidden("preview/mock-sdk.ts")).toContain("repository-only");
    expect(forbidden("scripts/package.ts")).toContain("repository-only");
    expect(forbidden("panel/main.test.ts")).toBe("a test file");
    expect(forbidden("panel/main.js.map")).toBe("a source map");
  });

  test("a normal runtime file is allowed", () => {
    expect(forbidden("panel/main.js")).toBeNull();
    expect(forbidden("assets/ant/queen/queen.png")).toBeNull();
  });
});

describe("the manifest and the list agree", () => {
  test("every entry the manifest loads is carried", () => {
    expect(checkAgainstManifest()).toEqual([]);
  });

  test("the manifest's entries are read from the real file", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(import.meta.dir, "..", "package.json"), "utf8"));
    const entries = manifestEntries(manifest);
    expect(entries).toContain("panel/index.html");
    expect(entries).toContain("plugin");
    expect(entries).toContain("skills");
  });

  test("a renamed entry is caught instead of shipping a broken package", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "colony-package-"));
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ openchamber: { contributes: { panel: { entry: "panel/moved.html" } } } }),
    );
    const problems = checkAgainstManifest(dir);
    expect(problems.join(" ")).toContain("panel/moved.html");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("the list is code, not a document", () => {
  // These two tests used to read docs/packaging.md. The public repository does
  // not carry docs/: it is working material and it names this machine, so a
  // clone would have failed them for everyone who downloaded it. What matters
  // is not that a document agrees but that the script refuses what it must,
  // which is what suspicious() and forbidden() are for.
  test("every repository-only folder is refused by name", () => {
    for (const folder of REPOSITORY_ONLY) {
      expect(forbidden(`${folder}/anything.ts`) ?? "", folder).toContain("repository-only");
    }
  });

  test("no shipped entry is a folder that also holds sources or tests", () => {
    for (const entry of SHIPPED) {
      expect(entry.startsWith("docs/") || entry.startsWith("preview/"), entry).toBe(false);
      expect(entry.endsWith(".test.ts"), entry).toBe(false);
      expect(entry.endsWith(".map"), entry).toBe(false);
    }
  });
});
