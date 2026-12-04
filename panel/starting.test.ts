import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * The panel used to paint a full-screen "loading the colony" on its first
 * frame, before asking anything. The local service answers in about a
 * millisecond, so a reader saw that message on every open and it described a
 * wait that did not exist. It is still the right message for a real cold start,
 * which is why the rule is a threshold and not a deletion.
 *
 * Measured in the preview before the change: never visible with a fast answer
 * (it was replaced within the first frame) and visible at every open in the
 * installed extension, where the first request goes through the host proxy.
 */

const PANEL = fs.readFileSync(path.join(import.meta.dir, "main.ts"), "utf8");

describe("the loading message is for a wait, not for a frame", () => {
  test("it is gated on a threshold instead of drawn on the first paint", () => {
    expect(PANEL).toContain("const SLOW_START_MS = 700");
    expect(PANEL).toContain("else if (slowStartElapsed) renderStarting(view)");
    // The old shape: draw it whenever the phase is loading.
    expect(PANEL).not.toMatch(/if \(phase === "loading" \|\| phase === "starting"\) \{\s*if \(tab === "settings"\) renderSettingsTab\(view\);\s*else renderStarting\(view\);/);
  });

  test("a fast answer never arms the repaint", () => {
    // The timer repaints only if the phase is still loading when it fires, and
    // the first answer clears it.
    expect(PANEL).toContain("if (phase !== \"loading\" && phase !== \"starting\") return;");
    expect(PANEL).toContain("clearSlowStart();");
  });

  test("the message still exists for a slow start", () => {
    // Deleting it would have hidden a real cold start instead of fixing this.
    expect(PANEL).toContain("function renderStarting(");
    expect(PANEL).toContain("starting.title");
  });
});

describe("the header follows the same rule as the body", () => {
  test("the pill and the subtitle do not announce a start on the first frame", () => {
    // Measured before the fix: with a 1600ms answer the header read "Iniciando"
    // from the first sample, which is what a reader saw on every open.
    expect(PANEL).toMatch(/pending && slowStartElapsed\s*\n?\s*\? t\("status\.starting"\)/);
    // And a pending phase below the threshold is not an error either: the first
    // attempt at this fix showed "Error" for 650ms.
    expect(PANEL).not.toMatch(/startingNow\s*\n?\s*\? t\("status\.starting"\)\s*\n?\s*: t\("status\.error"\)/);
  });
});

describe("the first answer paints, even when it says there is nothing", () => {
  test("a null snapshot does not look like 'already painted'", () => {
    // Measured in a clean 2.8.3 host with the installed 0.1.0: the header said
    // "Aún sin colonia" and the body stayed empty forever. The signature of a
    // project with no colony ("none~") is the same string the panel starts
    // with, so a pure comparison decided nothing had changed, on the first
    // answer, before anything was drawn.
    expect(PANEL).toContain("!paintedOnce");
    expect(PANEL).toMatch(/let paintedOnce = false/);
    // And the flag is set where a paint actually happens.
    const renderBody = PANEL.slice(PANEL.indexOf("lastPaintedSignature = snapshotSignature"));
    expect(renderBody.slice(0, 120)).toContain("paintedOnce = true");
  });
});

describe("every tab says what it will show while there is no colony", () => {
  test("the empty body is not the same card on five tabs", () => {
    // Measured at 626px in a fresh host: five tabs, one screen. Clicking Board
    // selected "Board" and drew "No colony yet" again.
    for (const key of ["empty.tab.board", "empty.tab.members", "empty.tab.graph", "empty.tab.raw"]) {
      expect(PANEL, key).toContain(`"${key}"`);
    }
    expect(PANEL).toContain("const EMPTY_TAB_KEY");
    expect(PANEL).toMatch(/tabKey \? el\("p", \{ class: "empty-tab"/);
  });

  test("Overview keeps the plain card, since it says the same thing", () => {
    // Overview is the default tab and already explains the colony; adding a
    // second paragraph there would repeat it.
    expect(PANEL).not.toMatch(/overview: "empty\.tab/);
  });
});

describe("the overview keeps up with a colony that is spending money", () => {
  test("it polls faster while there is work, and slowly when there is not", () => {
    // A colony that runs costs money every second, and the overview shows that
    // number. Once a minute made it read as frozen: measured in a remote
    // colony, the line kept the first paint while the run spent tokens.
    expect(PANEL).toMatch(/const busy = Boolean\(snapshot && \(snapshot\.counts\.active > 0 \|\| snapshot\.counts\.waiting > 0\)\)/);
    expect(PANEL).toMatch(/busy \? 5_000 : 60_000/);
  });
});

describe("a report in the queue is body copy, not a headline", () => {
  test("it is clamped, with the full text one click away", () => {
    // A verifier's report of ~2000 characters filled the panel as one bold
    // paragraph, with only Accept and Rework under it.
    expect(PANEL).toContain("QUEUE_TEXT_MAX");
    expect(PANEL).toMatch(/queueSummaryText\(item\.text, expanded\.has\(item\.key\)\)/);
    expect(PANEL).toContain('dataset: { action: "toggle-queue-text"');
  });

  test("the facts a reader checks are shown before the prose", () => {
    expect(PANEL).toMatch(/queue\.files/);
    expect(PANEL).toMatch(/queue\.tests/);
    expect(PANEL).toMatch(/class: "queue-facts"/);
  });
});

describe("the task bar can reach 100%", () => {
  test("cancelled tasks are not work in progress", () => {
    // The bar was done / tasks.length, and tasks.length counted cancelled ones.
    // A colony closed with pending work cancels the rest, so its bar froze
    // below complete for good: measured, 4 tasks, 3 done, 1 cancelled, 75%.
    expect(PANEL).toContain("function taskProgress");
    expect(PANEL).toMatch(/task\.status !== "cancelled"/);
    // The sum is written once, inside the helper. It used to be copied into the
    // card and into the task row, which is how the two could disagree.
    expect(PANEL).not.toMatch(/\(done \/ tasks\.length\) \* 100/);
    expect(PANEL.match(/\(done \/ total\) \* 100/g)?.length ?? 0).toBe(1);
  });

  test("both the bar and the row use the same numbers", () => {
    // They were two copies of the same sum in two places.
    expect(PANEL.match(/taskProgress\(/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });
});
