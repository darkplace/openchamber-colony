import { describe, expect, test } from "bun:test";
import type { ColonySnapshot, Member, Post } from "../shared/types.ts";
import { buildNest, buildMentions, formatSpan, visiblePosts } from "./graph-model.ts";

function member(name: string, overrides: Partial<Member> = {}): Member {
  return {
    name,
    role: "worker",
    sessionID: `ses_${name}`,
    agent: "colony-worker",
    status: "working",
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function post(seq: number, from: string, text: string, mentions: string[], ts = 1000 + seq * 1000): Post {
  return { seq, ts, from, kind: "post", text, mentions };
}

const state: ColonySnapshot = {
  version: 2,
  id: "colony-test",
  projectID: "project",
  projectDir: "/tmp/colony",
  title: "Colony",
  createdAt: 1000,
  updatedAt: 9000,
  status: "active",
  queen: { sessionID: "ses_queen", title: "Queen" },
  members: {
    parser: member("parser", { color: "#e0a84f" }),
    verifier: member("verifier", { role: "verifier", status: "waiting", color: "#7bc96f", createdAt: 2500 }),
    retired: member("retired", { status: "retired", createdAt: 500 }),
  },
  board: [
    post(1, "queen", '@parser write the parser, @all read the brief', ["parser", "all"]),
    post(2, "parser", "@queen parser ready, @verifier check it", ["queen", "verifier"]),
    post(3, "queen", "@verifier please verify", ["verifier"]),
  ],
  plan: {
    goal: "Ship the parser",
    steps: [
      { id: "a", title: "Parser", status: "done", owner: "parser" },
      { id: "b", title: "Verify", status: "doing", owner: "verifier" },
      { id: "c", title: "Unowned", status: "todo" },
    ],
  },
  tasks: [],
  seq: 3,
  counts: { members: 3, active: 2, waiting: 1, retired: 1, posts: 3 },
};

describe("graph model", () => {
  test("visible posts follow the replay cursor", () => {
    expect(visiblePosts(state, null)).toHaveLength(3);
    expect(visiblePosts(state, 1).map((item) => item.seq)).toEqual([1]);
    expect(visiblePosts(state, 0)).toEqual([]);
    expect(visiblePosts(state, 99)).toHaveLength(3);
  });

  test("nest groups plan steps by owner and omits queen-owned work", () => {
    const nest = buildNest(state, state.board);
    expect(nest.threads.map((thread) => thread.id).sort()).toEqual(["other", "parser", "verifier"]);
    const parser = nest.threads.find((thread) => thread.id === "parser");
    expect(parser?.done).toBe(1);
    expect(parser?.total).toBe(1);
    expect(parser?.status).toBe("done");
    const verifier = nest.threads.find((thread) => thread.id === "verifier");
    expect(verifier?.status).toBe("active");
    expect(nest.queen.done).toBe(1);
    expect(nest.queen.total).toBe(3);
    expect(nest.edges.find((edge) => edge.to === "verifier")?.kind).toBe("sent");
  });

  test("narrow nest stacks the chambers below the queen", () => {
    const nest = buildNest(state, state.board, { availableWidth: 360 });
    expect(nest.width).toBeGreaterThanOrEqual(340);
    expect(nest.queen.y).toBeLessThan(nest.threads[0].y);
    for (const thread of nest.threads) {
      expect(thread.x).toBeGreaterThan(0);
      expect(thread.x).toBeLessThan(nest.width);
    }
  });

  test("mentions aggregates directed weights", () => {
    const mentions = buildMentions(state, state.board, { hideInactive: false, expandAll: false });
    expect(mentions.nodes.map((node) => node.id).sort()).toEqual(["all", "parser", "queen", "retired", "verifier"]);
    const toVerifier = mentions.edges.find((edge) => edge.from === "queen" && edge.to === "verifier");
    expect(toVerifier?.weight).toBe(1);
    const toAll = mentions.edges.find((edge) => edge.from === "queen" && edge.to === "all");
    expect(toAll?.weight).toBe(1);
    const broadcast = mentions.edges.find((edge) => edge.viaAll);
    expect(broadcast).toBeDefined();
  });

  test("hide inactive removes retired members", () => {
    const mentions = buildMentions(state, state.board, { hideInactive: true, expandAll: false });
    expect(mentions.nodes.some((node) => node.id === "retired")).toBe(false);
  });

  test("expand all fans a broadcast to active members", () => {
    const mentions = buildMentions(state, state.board, { hideInactive: true, expandAll: true });
    const edges = mentions.edges.filter((edge) => edge.viaAll);
    expect(mentions.nodes.some((node) => node.id === "all")).toBe(false);
    // The verifier did not exist yet when the queen broadcast.
    expect(edges.map((edge) => edge.to).sort()).toEqual(["parser"]);
  });

  test("replay hides members before they exist", () => {
    const early = visiblePosts(state, 1);
    const mentions = buildMentions(state, early, { hideInactive: false, expandAll: false });
    expect(mentions.nodes.some((node) => node.id === "verifier")).toBe(false);
    expect(mentions.nodes.some((node) => node.id === "parser")).toBe(true);
  });

  test("formats long spans", () => {
    expect(formatSpan(0)).toBe("0m");
    expect(formatSpan(90 * 60_000)).toBe("1h 30m");
    expect(formatSpan(49 * 60 * 60_000)).toBe("2d 1h");
  });
});

describe("a worker outside every plan thread is still drawn", () => {
  const withThreads = (): ColonySnapshot => ({
    ...state,
    // Both belong to the list the graph checks against: a member with no post
    // and no mention in the visible window is filtered out on purpose.
    board: [post(1, "queen", "@doc and @documenter take the docs", ["doc", "documenter"])],
    seq: 1,
    members: {
      doc: member("doc", { status: "waiting", createdAt: 1000 }),
      documenter: member("documenter", { status: "working", createdAt: 1000 }),
    },
    plan: {
      goal: "Document the package",
      steps: [],
      // The queen wrote one outcome thread and named a single worker in it.
      threads: [{ id: "docs", title: "Documented src/index.ts", goal: "JSDoc", tasks: ["documenter"] }],
    },
    tasks: [
      { id: "TASK-1", title: "Doc index", status: "doing", owner: "documenter", createdBy: "queen", createdAt: 1000, updatedAt: 1000 },
      { id: "TASK-2", title: "Doc index too", status: "review", owner: "doc", createdBy: "queen", createdAt: 1000, updatedAt: 1000 },
    ],
  } as unknown as ColonySnapshot);

  test("the count and the drawing agree", () => {
    // `canShow` filters a member with no post or mention in the visible window,
    // so both carry one: otherwise the test would pass for the wrong reason.
    // Measured on the smoke repo: the roster said 3 members and the graph drew
    // the queen plus one hex, because `doc` was in no thread.
    const model = buildNest(withThreads(), withThreads().board, { otherLabel: "Other" });
    const drawn = new Set(model.threads.flatMap((thread) => (thread.members ?? [thread.member]).filter(Boolean).map((m) => m!.name)));
    expect(drawn.has("documenter")).toBe(true);
    expect(drawn.has("doc")).toBe(true);
  });

  test("the ungrouped worker keeps its own task as its hex", () => {
    const model = buildNest(withThreads(), withThreads().board, { otherLabel: "Other" });
    const own = model.threads.find((thread) => !thread.group && thread.member?.name === "doc");
    expect(own).toBeDefined();
    expect(own?.task?.id).toBe("TASK-2");
  });

  test("a worker already inside a thread is not drawn twice", () => {
    const model = buildNest(withThreads(), withThreads().board, { otherLabel: "Other" });
    const solo = model.threads.filter((thread) => !thread.group && thread.member?.name === "documenter");
    expect(solo).toEqual([]);
  });
});
