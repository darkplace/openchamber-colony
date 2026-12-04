import type { Task, TaskOutcome, TaskReport, TaskStatus } from "./types.ts";

const ID_ALPHABET = "0123456789abcdef";

export function newTaskID(random: () => number = Math.random): string {
  let id = "TASK-";
  for (let index = 0; index < 6; index += 1) {
    id += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length)] ?? "0";
  }
  return id;
}

/** Accepts any case, stores the canonical TASK- lowercase form. */
export function normalizeTaskID(value: unknown): string {
  const match = /^TASK-([0-9a-f]{6})$/i.exec(String(value ?? "").trim());
  return match ? `TASK-${match[1].toLowerCase()}` : "";
}

export function taskStatusLabel(status: TaskStatus): string {
  if (status === "todo") return "todo";
  if (status === "doing") return "doing";
  if (status === "review") return "review";
  if (status === "done") return "done";
  return "cancelled";
}

/** Chamber state derived from the task, not from the session. */
export function taskHiveStatus(task: Task): "active" | "done" | "blocked" | "waiting" | "retired" | "idle" {
  if (task.status === "cancelled") return "retired";
  if (task.status === "done") return "done";
  if (task.status === "review") return "waiting";
  if (task.status === "doing") return "active";
  return "idle";
}

export function taskProgress(task: Task): { done: number; total: number } {
  return { done: task.status === "done" ? 1 : 0, total: 1 };
}

export type ReportInput = {
  outcome?: unknown;
  summary?: unknown;
  files?: unknown;
  tests?: unknown;
};

export type NormalizedReport = Pick<TaskReport, "outcome" | "summary" | "files" | "tests">;

function boundedText(value: unknown, max: number): string {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, max);
}

function normalizeOutcome(value: unknown): TaskOutcome {
  return value === "partial" || value === "blocked" ? value : "completed";
}

function normalizeFiles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value.slice(0, 100)) {
    const file = boundedText(item, 500);
    if (file) seen.add(file);
  }
  return [...seen];
}

function normalizeTests(value: unknown): Array<{ name: string; result: "passed" | "failed" | "not_run" }> {
  if (!Array.isArray(value)) return [];
  const tests: Array<{ name: string; result: "passed" | "failed" | "not_run" }> = [];
  for (const item of value.slice(0, 50)) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const name = boundedText(record.name, 200);
    if (!name) continue;
    const result = record.result === "failed" || record.result === "not_run" ? record.result : "passed";
    tests.push({ name, result });
  }
  return tests;
}

export function normalizeReport(input: ReportInput): NormalizedReport {
  const summary = boundedText(input.summary, 4_000);
  if (!summary) throw new Error("report.summary is required.");
  return {
    outcome: normalizeOutcome(input.outcome),
    summary,
    files: normalizeFiles(input.files),
    tests: normalizeTests(input.tests),
  };
}

export function applyReport(task: Task, report: NormalizedReport, at = Date.now()): Task {
  if (task.status !== "doing") {
    throw new Error(`invalid_transition: ${task.id} is ${task.status}, not doing.`);
  }
  return {
    ...task,
    status: "review",
    report: { ...report, at },
    reportedAt: at,
    updatedAt: at,
  };
}

export type ReviewDecision = "accept" | "rework";

export function applyReview(
  task: Task,
  decision: ReviewDecision,
  note?: string,
  at = Date.now(),
): Task {
  if (task.status !== "review") {
    throw new Error(`invalid_transition: ${task.id} is ${task.status}, not review.`);
  }
  if (decision === "accept") {
    if (task.report?.outcome === "blocked") {
      throw new Error(`dependencies_unresolved: ${task.id} reported blocked; request rework instead.`);
    }
    return { ...task, status: "done", reviewedAt: at, reviewNote: note, updatedAt: at };
  }
  return {
    ...task,
    status: "doing",
    reviewedAt: at,
    reviewNote: note,
    report: undefined,
    reportedAt: undefined,
    updatedAt: at,
  };
}

export function openTasks(tasks: Task[]): Task[] {
  return tasks.filter((task) => task.status === "todo" || task.status === "doing" || task.status === "review");
}

export function taskSummary(task: Task): string {
  const report = task.report ? ` · ${task.report.outcome}` : "";
  return `${task.id} ${task.status}${report}${task.owner ? ` @${task.owner}` : ""}`;
}
