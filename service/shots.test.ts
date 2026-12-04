import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readShot, SHOT_MAX_BYTES } from "./shots.ts";

const dirs: string[] = [];

async function project(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "colony-shot-"));
  dirs.push(dir);
  await fs.mkdir(path.join(dir, ".openchamber", "screenshots"), { recursive: true });
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("serving a screenshot", () => {
  test("an image inside .openchamber is served", async () => {
    const dir = await project();
    const file = path.join(dir, ".openchamber", "screenshots", "a.png");
    await fs.writeFile(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const shot = await readShot(dir, file);
    expect(shot?.type).toBe("image/png");
    expect(shot?.data.length).toBe(4);
  });

  test("a file outside .openchamber is refused, even inside the project", async () => {
    const dir = await project();
    const file = path.join(dir, "secret.png");
    await fs.writeFile(file, Buffer.from([1, 2, 3]));
    expect(await readShot(dir, file)).toBeNull();
  });

  test("a symlink pointing out of .openchamber is refused", async () => {
    const dir = await project();
    const secret = path.join(dir, "secret.png");
    await fs.writeFile(secret, Buffer.from([1, 2, 3]));
    const link = path.join(dir, ".openchamber", "screenshots", "escape.png");
    await fs.symlink(secret, link);
    expect(await readShot(dir, link)).toBeNull();
  });

  test("traversal out of the project is refused", async () => {
    const dir = await project();
    const outside = path.join(os.tmpdir(), `colony-outside-${Date.now()}.png`);
    await fs.writeFile(outside, Buffer.from([1, 2, 3]));
    dirs.push(outside);
    const traversal = path.join(dir, ".openchamber", "screenshots", "..", "..", "..", path.basename(outside));
    expect(await readShot(dir, traversal)).toBeNull();
  });

  test("only image extensions, and only under the size cap", async () => {
    const dir = await project();
    const notes = path.join(dir, ".openchamber", "screenshots", "notes.txt");
    await fs.writeFile(notes, "hi");
    expect(await readShot(dir, notes)).toBeNull();
    const big = path.join(dir, ".openchamber", "screenshots", "big.png");
    await fs.writeFile(big, Buffer.alloc(SHOT_MAX_BYTES + 1));
    expect(await readShot(dir, big)).toBeNull();
  });

  test("a missing path is null, not a throw", async () => {
    const dir = await project();
    expect(await readShot(dir, path.join(dir, ".openchamber", "screenshots", "nope.png"))).toBeNull();
    expect(await readShot(dir, "")).toBeNull();
  });
});
