import { describe, expect, test } from "bun:test";
import { compactShot, parseShots, stripShots } from "./shots.ts";

describe("screenshot lines", () => {
  test("reads the Antigravity convention", () => {
    const text = [
      "Board fixed at 1100px.",
      "Screenshot: /home/u/p/.openchamber/screenshots/a.png | Board at 1100px",
      "Screenshot: /home/u/p/.openchamber/screenshots/b.png",
      "Done.",
    ].join("\n");
    const shots = parseShots(text);
    expect(shots).toHaveLength(2);
    expect(shots[0].path).toBe("/home/u/p/.openchamber/screenshots/a.png");
    expect(shots[0].caption).toBe("Board at 1100px");
    expect(shots[1].caption).toBe("");
  });

  test("strips the lines but keeps the prose", () => {
    const text = "Fixed.\nScreenshot: /tmp/a.png | header\nVerified.";
    expect(stripShots(text)).toBe("Fixed.\nVerified.");
    expect(compactShot(text)).toBe("Fixed. Verified.");
  });

  test("ignores relative paths, non-images and inline mentions", () => {
    expect(parseShots("Screenshot: relative/a.png | x")).toHaveLength(0);
    expect(parseShots("Screenshot: /tmp/a.txt | x")).toHaveLength(0);
    expect(parseShots("Screenshot: https://x/a.png | x")).toHaveLength(0);
    // The convention needs its own line; prose that mentions it is prose.
    expect(parseShots("see Screenshot: /tmp/a.png | x")).toHaveLength(0);
    expect(parseShots("Screenshot: /tmp/a.png")).toHaveLength(1);
    expect(parseShots("no shots here")).toHaveLength(0);
  });

  test("caps how many one post can carry", () => {
    const many = Array.from({ length: 9 }, (_, i) => `Screenshot: /tmp/${i}.png | n${i}`).join("\n");
    expect(parseShots(many)).toHaveLength(6);
  });
});

describe("report summaries", () => {
  test("a report body keeps its prose and yields the shots", () => {
    const summary = "Board fixed.\nScreenshot: /p/.openchamber/screenshots/a.png | Board 1100px\nTests pass.";
    expect(stripShots(summary)).toBe("Board fixed.\nTests pass.");
    expect(parseShots(summary)[0].caption).toBe("Board 1100px");
  });
});
