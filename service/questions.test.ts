import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { addQuestion, buildAnswer, fieldApplies, isAnswerable, isNewQuestion, isPastGrace, markText, questionFor, questionsFor, readQuestion, relayText, removeQuestion, shouldRelay, type PendingQuestion } from "./questions.ts";

const event = {
  type: "question-asked",
  session: { id: "ses_q" },
  project: { directory: "/p" },
  question: { kind: "form", id: "frm_1" },
  at: 500,
};

const content = {
  type: "question-asked",
  ask: {
    kind: "form",
    id: "frm_1",
    title: "Questions",
    fields: [
      {
        key: "q0",
        title: "URL de staging",
        description: "¿Cuál es?",
        options: [
          { value: "No existe staging: cierra la tarea", label: "No existe staging" },
          { value: "Doy la URL", label: "Doy la URL" },
        ],
      },
      { key: "q1", title: "Credencial" },
    ],
  },
};

describe("pending questions", () => {
  test("reads a form question with its fields and options", () => {
    const q = readQuestion(event, content)!;
    expect(q.formId).toBe("frm_1");
    expect(q.sessionId).toBe("ses_q");
    expect(q.directory).toBe("/p");
    expect(q.fields).toHaveLength(2);
    expect(q.fields[0].options?.[0]?.value).toBe("No existe staging: cierra la tarea");
    // a field without options is still answerable as text
    expect(q.fields[1].options).toEqual([]);
  });

  test("ignores pages, other events and answers missing an id", () => {
    expect(readQuestion({ ...event, question: { kind: "page", id: "x" } }, { ask: { kind: "page" } })).toBeNull();
    expect(readQuestion({ ...event, type: "turn-finished" }, content)).toBeNull();
    expect(readQuestion({ ...event, question: undefined }, { ask: { kind: "form" } })).toBeNull();
  });

  test("a new question replaces the one that session had", () => {
    const first = readQuestion(event, content)!;
    const second: PendingQuestion = { ...first, formId: "frm_2" };
    const list = addQuestion(addQuestion([], first), second);
    expect(list).toHaveLength(1);
    expect(list[0].formId).toBe("frm_2");
  });

  test("answering removes exactly that question", () => {
    const a = readQuestion(event, content)!;
    const b: PendingQuestion = { ...a, sessionId: "ses_other", formId: "frm_2" };
    const list = addQuestion(addQuestion([], a), b);
    expect(removeQuestion(list, "frm_1").map((q) => q.formId)).toEqual(["frm_2"]);
    expect(questionFor(list, "ses_other")?.formId).toBe("frm_2");
    expect(questionFor(list, "ses_none")).toBeNull();
  });

  test("builds an answer with only the keys the form asked for", () => {
    const q = readQuestion(event, content)!;
    const answer = buildAnswer(q, { q0: "Doy la URL", q1: "", extra: "ignored" });
    expect(answer).toEqual({ q0: "Doy la URL" });
    expect(buildAnswer(q, { q0: "  ", q1: 7 })).toEqual({ q1: 7 });
    expect(buildAnswer(q, {})).toEqual({});
  });

  test("the mark text falls back to the form title", () => {
    const q = readQuestion(event, { ask: { kind: "form", id: "f", title: "Pregunta", fields: [] } })!;
    expect(markText(q)).toBe("Pregunta");
    const long = readQuestion(event, content)!;
    long.fields[0].title = "x".repeat(200);
    expect(markText(long).length).toBe(120);
  });
});

describe("relaying a question to where the user is", () => {
  test("only when it came from another session", () => {
    expect(shouldRelay("ses_here", "ses_other")).toBe(true);
    // asked in the session the user is reading: relaying would echo it back
    expect(shouldRelay("ses_here", "ses_here")).toBe(false);
    // nothing to relay to yet
    expect(shouldRelay("", "ses_other")).toBe(false);
  });

  test("the relay names the question and says not to answer it", () => {
    const q = readQuestion(event, content)!;
    const text = relayText(q, "es");
    expect(text).toContain("URL de staging");
    expect(text).toContain("No la respondas tú");
  });

  test("the relay speaks the colony's language, not Spanish by default", () => {
    // It used to be Spanish always: a colony set to Japanese was woken in
    // Spanish by a notice nobody had chosen.
    const q = readQuestion(event, content)!;
    expect(relayText(q, "ja")).toContain("質問");
    expect(relayText(q, "en")).toContain("Do not answer it yourself");
    expect(relayText(q, "ja")).not.toContain("No la respondas");
  });

  test("a language with no notice falls back to English, never to Spanish", () => {
    // English is the neutral choice: the fallback cannot assume the reader
    // reads Spanish.
    const q = readQuestion(event, content)!;
    expect(relayText(q, "xx")).toContain("Do not answer it yourself");
  });

  test("a form without fields falls back to its title", () => {
    const q = readQuestion(event, { ask: { kind: "form", id: "f", title: "Pregunta suelta", fields: [] } })!;
    expect(relayText(q)).toContain("Pregunta suelta");
  });
});

describe("one service, several projects", () => {
  const make = (sessionId: string, directory: string | null, formId: string): PendingQuestion => ({
    sessionId,
    formId,
    title: "Question",
    fields: [],
    at: 1,
    directory,
    member: null,
  });

  test("a panel only sees its own project's questions", () => {
    // The defect: the queue was global, so a panel offered to answer a form
    // belonging to a worker in a project it was not even showing.
    const queue = [make("ses_a", "/proj/a", "f1"), make("ses_b", "/proj/b", "f2")];
    const here = questionsFor(queue, "/proj/a");
    expect(here.map((q) => q.formId)).toEqual(["f1"]);
  });

  test("a question with no directory is kept, never silently dropped", () => {
    // Dropping it would leave the worker waiting with nothing on screen.
    const queue = [make("ses_x", null, "f1"), make("ses_b", "/proj/b", "f2")];
    expect(questionsFor(queue, "/proj/a").map((q) => q.formId)).toEqual(["f1"]);
  });

  test("a trailing slash is the same project", () => {
    const queue = [make("ses_a", "/proj/a/", "f1")];
    expect(questionsFor(queue, "/proj/a").length).toBe(1);
  });

  test("with no directory the whole queue comes back", () => {
    const queue = [make("ses_a", "/proj/a", "f1"), make("ses_b", "/proj/b", "f2")];
    expect(questionsFor(queue, null).length).toBe(2);
  });
});

describe("a repeated question is not relayed twice", () => {
  const q = (formId: string): PendingQuestion => ({ sessionId: "ses_q", formId, title: "Q", fields: [], at: 1, directory: "/p", member: null });

  test("the second copy of the same question is not new", () => {
    // Each relay is one of the 60 prompts an hour the host allows a service.
    let list: PendingQuestion[] = [];
    const first = q("frm_1");
    expect(isNewQuestion(list, first)).toBe(true);
    list = addQuestion(list, first);
    expect(isNewQuestion(list, q("frm_1"))).toBe(false);
  });

  test("a different form in the same session is new", () => {
    const list = addQuestion([], q("frm_1"));
    expect(isNewQuestion(list, q("frm_2"))).toBe(true);
  });
});

describe("a field's type is the contract", () => {
  const question = (fields: PendingQuestion["fields"]): PendingQuestion => ({
    sessionId: "ses_q", formId: "frm_1", title: "Q", fields, at: 1, directory: "/p", member: null,
  });
  const field = (over: Partial<PendingQuestion["fields"][number]>) => ({
    key: "k", type: "string" as const, title: "K", description: null, required: false, ...over,
  });

  test("a number field goes as a number, not the text that typed it", () => {
    const q = question([field({ key: "count", type: "number" })]);
    expect(buildAnswer(q, { count: "42" })).toEqual({ count: 42 });
  });

  test("text that is not a number is left out, not sent as a string", () => {
    const q = question([field({ key: "count", type: "number" })]);
    expect(buildAnswer(q, { count: "forty-two" })).toEqual({});
  });

  test("an integer field truncates only a value that already reads as one", () => {
    const q = question([field({ key: "n", type: "integer" })]);
    expect(buildAnswer(q, { n: "7.9" })).toEqual({ n: 7 });
  });

  test("a boolean field reads true and false, and ignores anything else", () => {
    const q = question([field({ key: "ok", type: "boolean" })]);
    expect(buildAnswer(q, { ok: "true" })).toEqual({ ok: true });
    expect(buildAnswer(q, { ok: "yes" })).toEqual({});
  });

  test("a multiselect keeps its list and drops blanks", () => {
    const q = question([field({ key: "tags", type: "multiselect" })]);
    expect(buildAnswer(q, { tags: ["a", " ", "b"] })).toEqual({ tags: ["a", "b"] });
  });

  test("a field whose when-condition fails is not answered at all", () => {
    // Sending a value for a field the host is not asking answers a question
    // nobody put.
    const q = question([
      field({ key: "has_issue", type: "boolean" }),
      field({ key: "detail", when: [{ key: "has_issue", op: "eq", value: true }] }),
    ]);
    expect(buildAnswer(q, { has_issue: "false", detail: "unused" })).toEqual({ has_issue: false });
    expect(buildAnswer(q, { has_issue: "true", detail: "the seed" })).toEqual({ has_issue: true, detail: "the seed" });
  });

  test("a field with no condition always applies", () => {
    expect(fieldApplies(field({}), {})).toBe(true);
  });
});

describe("a question the session no longer waits on", () => {
  const q = (at: number): PendingQuestion => ({
    sessionId: "ses_q", formId: "frm_1", title: "Q", fields: [], at, directory: "/p", member: null,
  });

  test("is old enough to be checked only after the grace window", () => {
    // A question that just arrived is trusted: the host's status and the event
    // that announced it are read at different moments.
    const now = 1_000_000;
    expect(now - q(now - 1_000).at < 60_000).toBe(true);
    expect(now - q(now - 120_000).at < 60_000).toBe(false);
  });

  test("the service sweeps its queue against the session's own status", () => {
    // Measured on the installed build: a session read `idle` from OpenChamber
    // while this service still held its question, and kept drawing the pending
    // mark on the sidebar row for minutes. Nothing removed a question except a
    // reply from the panel.
    const source = fs.readFileSync(path.join(import.meta.dir, "main.ts"), "utf8");
    // The host's own status, not the queue's opinion of it.
    expect(source).toContain("host.sessions.status(question.sessionId)");
    expect(source).toContain("isAnswerable(status.status)");
    expect(source).toContain("void sweepQuestions();");
    // And the same guard before answering from the panel, which is the path
    // that pushed values into a form nobody waited on.
    expect(source.match(/isAnswerable\(status\.status\)/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});

describe("a queued question is answerable only while the session waits", () => {
  test("waiting is the only status that means a form is open", () => {
    // Measured: the session finished (idle, outcome succeeded) and this service
    // still held its question. Answering from the panel pushed values into a
    // form the host had already resolved.
    expect(isAnswerable("waiting")).toBe(true);
    expect(isAnswerable("idle")).toBe(false);
    expect(isAnswerable("busy")).toBe(false);
    expect(isAnswerable(null)).toBe(false);
    expect(isAnswerable(undefined)).toBe(false);
  });

  test("a fresh question is trusted before its status is judged", () => {
    const now = 1_000_000;
    expect(isPastGrace(now - 1_000, now)).toBe(false);
    expect(isPastGrace(now - 61_000, now)).toBe(true);
  });
});
