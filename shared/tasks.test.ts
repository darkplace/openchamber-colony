import { describe, expect, test } from "bun:test";
import { applyReport, applyReview, newTaskID, normalizeReport, taskHiveStatus, openTasks } from "./tasks.ts";
import type { Task } from "./types.ts";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "TASK-1a2b3c",
    title: "Parser",
    description: "Write the parser",
    status: "doing",
    owner: "parser",
    createdBy: "queen",
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe("task model", () => {
  test("ids are stable TASK- plus six hex characters", () => {
    const id = newTaskID(() => 0.5);
    expect(id).toMatch(/^TASK-[0-9a-f]{6}$/);
    expect(id).toBe("TASK-888888");
  });

  test("a report moves the task to review", () => {
    const report = normalizeReport({ outcome: "completed", summary: "done", files: ["a.ts", "a.ts"], tests: [{ name: "test", result: "passed" }, { name: "", result: "passed" }] });
    const next = applyReport(task(), report);
    expect(next.status).toBe("review");
    expect(next.report?.files).toEqual(["a.ts"]);
    expect(next.report?.tests).toHaveLength(1);
    expect(next.reportedAt).toBeGreaterThan(0);
  });

  test("only a doing task can be reported", () => {
    expect(() => applyReport(task({ status: "todo" }), normalizeReport({ summary: "x" }))).toThrow(/invalid_transition/);
  });

  test("an empty summary is rejected", () => {
    expect(() => normalizeReport({ summary: "   " })).toThrow(/summary/);
  });

  test("review accepts or sends back", () => {
    const reported = applyReport(task(), normalizeReport({ summary: "done", outcome: "completed" }), 2);
    const accepted = applyReview(reported, "accept", "ok");
    expect(accepted.status).toBe("done");
    const reworked = applyReview(reported, "rework", "fix tests");
    expect(reworked.status).toBe("doing");
    expect(reworked.report).toBeUndefined();
    expect(reworked.reviewNote).toBe("fix tests");
  });

  test("a blocked report cannot be accepted", () => {
    const reported = applyReport(task(), normalizeReport({ summary: "blocked", outcome: "blocked" }), 2);
    expect(() => applyReview(reported, "accept")).toThrow(/dependencies_unresolved/);
  });

  test("only review can be accepted", () => {
    expect(() => applyReview(task(), "accept")).toThrow(/invalid_transition/);
  });

  test("hive status derives from the task", () => {
    expect(taskHiveStatus(task({ status: "doing" }))).toBe("active");
    expect(taskHiveStatus(task({ status: "review" }))).toBe("waiting");
    expect(taskHiveStatus(task({ status: "done" }))).toBe("done");
    expect(taskHiveStatus(task({ status: "cancelled" }))).toBe("retired");
    expect(taskHiveStatus(task({ status: "todo" }))).toBe("idle");
  });

  test("open tasks exclude done and cancelled", () => {
    const tasks = [task({ status: "todo" }), task({ status: "done" }), task({ status: "review" })];
    expect(openTasks(tasks).map((item) => item.status)).toEqual(["todo", "review"]);
  });
});
