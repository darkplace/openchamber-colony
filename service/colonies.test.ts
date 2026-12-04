import { describe, expect, test } from "bun:test";
import { rankSummaries, summarize, type ColonySummary } from "./colonies.ts";

const state = (over: Record<string, unknown> = {}) => ({
  id: "colony-1",
  projectID: "p1",
  projectDir: "/a",
  title: "Colony",
  status: "active",
  updatedAt: 100,
  queen: { sessionID: "ses_queen" },
  plan: { title: "Cerrar panel y grafo", line: "Una línea", goal: "Un objetivo largo" },
  counts: { active: 2, waiting: 1, posts: 9 },
  tasks: [{ status: "done" }, { status: "doing" }, { status: "cancelled" }],
  ...over,
});

const base = { projectID: "p1", directory: "/a", canonical: "/a", port: 111, current: false };

describe("colony summaries", () => {
  test("a colony with a queen is listed with its headline", () => {
    const s = summarize({ ...base, state: state() })!;
    expect(s.headline).toBe("Cerrar panel y grafo");
    expect(s.counts.active).toBe(2);
    expect(s.counts.tasks).toBe(3);
    // done and cancelled are not open work
    expect(s.counts.open).toBe(1);
    expect(s.status).toBe("active");
  });

  test("headline falls back from title to line to goal", () => {
    expect(summarize({ ...base, state: state({ plan: { line: "Solo línea" } }) })!.headline).toBe("Solo línea");
    expect(summarize({ ...base, state: state({ plan: { goal: "Solo objetivo" } }) })!.headline).toBe("Solo objetivo");
    expect(summarize({ ...base, state: state({ plan: {} }) })!.headline).toBe("Colony");
  });

  test("a closed colony reports no active work", () => {
    const closed = summarize({ ...base, state: state({ status: "done" }) })!;
    expect(closed.counts.active).toBe(0);
    expect(closed.counts.waiting).toBe(0);
    // the history is still there
    expect(closed.counts.posts).toBe(9);
    expect(closed.counts.tasks).toBe(3);
  });

  test("a project with no colony is not listed", () => {
    expect(summarize({ ...base, state: null })).toBeNull();
    expect(summarize({ ...base, state: state({ id: "" }) })).toBeNull();
    // no queen means nothing was ever bound
    expect(summarize({ ...base, state: state({ queen: null }) })).toBeNull();
  });

  test("current directory leads, then active, then most recent", () => {
    const make = (over: Partial<ColonySummary>): ColonySummary => ({
      projectID: "p", directory: "/", canonical: "/", port: 1, id: "c", title: "Colony",
      status: "active", queenSessionID: "ses", headline: "h",
      counts: { active: 0, waiting: 0, posts: 0, tasks: 0, open: 0 }, updatedAt: 0, current: false, ...over,
    });
    const list = [
      make({ id: "old-active", updatedAt: 10 }),
      make({ id: "new-done", status: "done", updatedAt: 99 }),
      make({ id: "current", current: true, updatedAt: 1 }),
      make({ id: "new-active", updatedAt: 50 }),
    ];
    // A closed colony elsewhere is history and is not listed: measured in a
    // fresh host, "Running elsewhere" showed finished runs from folders the
    // user had never opened.
    expect(rankSummaries(list).map((c) => c.id)).toEqual(["current", "new-active", "old-active"]);
  });

  test("this project's own colony is listed even when it is closed", () => {
    // The filter is about other projects. The colony the reader is looking at
    // must not vanish from its own overview because the run ended.
    const make = (over: Partial<ColonySummary>): ColonySummary => ({
      projectID: "p", directory: "/", canonical: "/", port: 1, id: "c", title: "Colony",
      status: "active", queenSessionID: "ses", headline: "h",
      counts: { active: 0, waiting: 0, posts: 0, tasks: 0, open: 0 }, updatedAt: 0, current: false, ...over,
    });
    const list = [make({ id: "mine", current: true, status: "done" }), make({ id: "theirs", status: "done" })];
    expect(rankSummaries(list).map((c) => c.id)).toEqual(["mine"]);
  });
});
