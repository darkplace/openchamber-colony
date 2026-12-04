/**
 * Pending questions.
 *
 * A worker runs in a child session nobody reads, and the queen runs in the
 * user's chat. When the queen asks, the host registers a form. It can still be
 * missed: a turn that goes idle while the question waits leaves it orphaned,
 * which is exactly what happened in the field.
 *
 * The service subscribes to `question-asked`, remembers the question per
 * session, marks the session's sidebar row, and answers the form when the
 * answer comes from the panel. Everything here is data: no host calls, so the
 * rules are testable.
 */

import type { GuestFormField } from "@openchamber/sdk";
import { samePath } from "../shared/paths.ts";

export type PendingQuestion = {
  /** Session that asked. */
  sessionId: string;
  /** Form id the answer goes to. */
  formId: string;
  title: string;
  /**
   * The form's fields, in the order the host lists them. The whole field, not a
   * cut-down copy: `type` decides how an answer must be shaped, `required`
   * whether a blank one is an answer, and `when` whether the field is asked at
   * all. Dropping them sent numbers as text and asked conditionals nobody
   * needed.
   */
  fields: GuestFormField[];
  at: number;
  /** Directory of the project, when the host reported one. */
  directory: string | null;
  /** Colony worker name when the asking session is a worker, else null. */
  member: string | null;
};

type AskContent = {
  type?: string;
  sessionTitle?: string | null;
  ask?: {
    kind?: string;
    id?: string;
    title?: string;
    fields?: Array<Partial<GuestFormField> & { key?: string }>;
  };
};

export type QuestionEvent = {
  type?: string;
  session?: { id?: string; parentId?: string | null };
  project?: { directory?: string | null };
  question?: { kind?: string; id?: string };
  at?: number;
};

/**
 * Read a `question-asked` event into a pending question.
 *
 * A `page` question cannot be answered by a service, so it is dropped: showing
 * an answer button for it would be a dead end.
 */
export function readQuestion(event: QuestionEvent, content?: AskContent): PendingQuestion | null {
  if (event.type !== "question-asked") return null;
  const sessionId = event.session?.id;
  const formId = event.question?.id ?? content?.ask?.id;
  if (!sessionId || !formId) return null;
  if ((event.question?.kind ?? content?.ask?.kind) === "page") return null;
  const fields = (content?.ask?.fields ?? [])
    .map((field) => {
      const key = String(field.key ?? "");
      if (!key) return null;
      return {
        ...field,
        key,
        type: field.type ?? "string",
        title: String(field.title ?? key),
        description: field.description ?? null,
        required: field.required === true,
        options: (field.options ?? [])
          .map((option) => ({ value: String(option.value ?? ""), label: String(option.label ?? option.value ?? "") }))
          .filter((option) => option.value !== ""),
      } as GuestFormField;
    })
    .filter((field): field is NonNullable<typeof field> => Boolean(field));
  return {
    sessionId,
    formId,
    title: String(content?.ask?.title ?? "Question"),
    fields,
    at: typeof event.at === "number" ? event.at : Date.now(),
    directory: event.project?.directory ?? null,
    member: null,
  };
}

/** Keep the queue free of duplicates and of a session's superseded question. */
export function addQuestion(list: PendingQuestion[], question: PendingQuestion): PendingQuestion[] {
  const rest = list.filter((item) => item.sessionId !== question.sessionId);
  return [...rest, question].slice(-20);
}

export function removeQuestion(list: PendingQuestion[], formId: string): PendingQuestion[] {
  return list.filter((item) => item.formId !== formId);
}

/** The question a session is waiting on, if any. */
export function questionFor(list: PendingQuestion[], sessionId: string): PendingQuestion | null {
  return list.find((item) => item.sessionId === sessionId) ?? null;
}

/**
 * Whether the host would ask this field at all. `when` carries conditions on
 * earlier answers; a field whose condition fails is not part of the form, and
 * sending a value for it answers a question nobody asked.
 */
export function fieldApplies(field: GuestFormField, answers: Record<string, unknown>): boolean {
  if (!field.when || field.when.length === 0) return true;
  return field.when.every((rule) => {
    const raw = answers[rule.key];
    // The form holds text; the rule holds the field's own type. Compare as the
    // rule declares it, or a condition on `true` never matches the "true" a
    // reader picked.
    const value =
      typeof rule.value === "boolean"
        ? (typeof raw === "boolean" ? raw : String(raw).trim().toLowerCase() === "true")
        : typeof rule.value === "number"
          ? Number(raw)
          : String(raw ?? "");
    return rule.op === "eq" ? value === rule.value : value !== rule.value;
  });
}

/**
 * Values the host accepts for a form: every key it asked for, in the shape its
 * field declares, and only the fields it is actually asking.
 *
 * `type` is the contract, not a hint. The panel collects text from an input, so
 * the conversion happens here: a `number` whose text is not a number is left
 * out rather than sent as a string the host would reject, and an `integer` is
 * rounded only when the text already reads as one.
 */
export function buildAnswer(question: PendingQuestion, answers: Record<string, unknown>): Record<string, string | number | boolean | string[]> {
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const field of question.fields) {
    const raw = answers[field.key];
    if (raw === undefined || raw === null) continue;
    // The condition is written against the answer as the form holds it, which
    // is the text a field starts from, so it is checked before conversion:
    // a `when` on `true` must match the text "true" a reader picked.
    if (!fieldApplies(field, answers)) continue;
    if (field.type === "multiselect") {
      const list = Array.isArray(raw) ? raw : [raw];
      out[field.key] = list.map((item) => String(item)).filter((item) => item.trim() !== "");
      continue;
    }
    if (field.type === "boolean") {
      if (typeof raw === "boolean") {
        out[field.key] = raw;
        continue;
      }
      const text = String(raw).trim().toLowerCase();
      if (text === "true" || text === "false") out[field.key] = text === "true";
      continue;
    }
    if (field.type === "number" || field.type === "integer") {
      const text = String(raw).trim();
      if (text === "") continue;
      const value = Number(text);
      if (!Number.isFinite(value)) continue;
      out[field.key] = field.type === "integer" ? Math.trunc(value) : value;
      continue;
    }
    if (Array.isArray(raw)) {
      out[field.key] = raw.map((item) => String(item));
      continue;
    }
    if (typeof raw === "boolean" || typeof raw === "number") {
      out[field.key] = raw;
      continue;
    }
    // Whitespace is not an answer: the host would store a blank value.
    const text = String(raw).trim();
    if (text === "") continue;
    out[field.key] = text;
  }
  return out;
}

/** One line for the sidebar mark: the question, trimmed to fit a tooltip. */
export function markText(question: PendingQuestion): string {
  const first = question.fields[0]?.title ?? question.title;
  return first.length > 120 ? `${first.slice(0, 119)}…` : first;
}

/** One line for the mark: the question, trimmed to fit a tooltip. */
/**
 * The relay notice, in the colony's own language.
 *
 * It used to be Spanish, always: a colony set to Japanese was woken in Spanish
 * by a notice no one had chosen. The language lives in the project file, which
 * the service already reads for the instructions, and it reaches here per turn.
 */
const RELAY_TEXT: Record<string, { lead: string; open: string; dont: string }> = {
  en: { lead: "A question is waiting for an answer in another session:", open: "Open the Colony panel to answer it.", dont: "Do not answer it yourself." },
  es: { lead: "Una pregunta espera respuesta en otra sesión:", open: "Abre el panel de Colony para responderla.", dont: "No la respondas tú." },
  de: { lead: "Eine Frage wartet in einer anderen Sitzung auf eine Antwort:", open: "Öffne das Colony-Panel, um sie zu beantworten.", dont: "Beantworte sie nicht selbst." },
  fr: { lead: "Une question attend une réponse dans une autre session :", open: "Ouvre le panneau Colony pour y répondre.", dont: "N'y réponds pas toi-même." },
  it: { lead: "Una domanda attende risposta in un'altra sessione:", open: "Apri il pannello Colony per rispondere.", dont: "Non rispondere tu." },
  nl: { lead: "Een vraag wacht op antwoord in een andere sessie:", open: "Open het Colony-paneel om te antwoorden.", dont: "Beantwoord hem niet zelf." },
  pl: { lead: "Pytanie czeka na odpowiedź w innej sesji:", open: "Otwórz panel Colony, aby odpowiedzieć.", dont: "Nie odpowiadaj sam." },
  "pt-BR": { lead: "Uma pergunta aguarda resposta em outra sessão:", open: "Abra o painel Colony para responder.", dont: "Não responda você mesmo." },
  tr: { lead: "Bir soru başka bir oturumda yanıt bekliyor:", open: "Yanıtlamak için Colony panelini aç.", dont: "Kendin yanıtlama." },
  uk: { lead: "Питання чекає на відповідь в іншій сесії:", open: "Відкрий панель Colony, щоб відповісти.", dont: "Не відповідай сам." },
  ja: { lead: "別のセッションで質問が回答を待っています:", open: "Colony パネルを開いて回答してください。", dont: "自分で回答しないでください。" },
  ko: { lead: "다른 세션에서 질문이 답변을 기다리고 있습니다:", open: "Colony 패널을 열어 답변하세요.", dont: "직접 답변하지 마세요." },
  "zh-CN": { lead: "另一个会话中有问题等待回答：", open: "打开 Colony 面板进行回答。", dont: "不要自己回答。" },
  "zh-TW": { lead: "另一個工作階段有問題等待回答：", open: "開啟 Colony 面板進行回答。", dont: "不要自己回答。" },
  ar: { lead: "سؤال ينتظر إجابة في جلسة أخرى:", open: "افتح لوحة Colony للإجابة عنه.", dont: "لا تجب عنه بنفسك." },
  he: { lead: "שאלה ממתינה לתשובה בשיחה אחרת:", open: "פתח את לוח Colony כדי לענות.", dont: "אל תענה בעצמך." },
};

export function relayText(question: PendingQuestion, language = "en"): string {
  const first = question.fields[0];
  const ask = (first?.title || question.title).slice(0, 300);
  const words = RELAY_TEXT[language] ?? RELAY_TEXT.en;
  return `[colony] ${words.lead}\n«${ask}»\n${words.open} ${words.dont}`;
}

/**
 * A question is relayed only when it came from somewhere else: relaying a
 * question asked in the session you are reading would echo it back at you.
 */
export function shouldRelay(activeSessionId: string, questionSessionId: string): boolean {
  return Boolean(activeSessionId) && activeSessionId !== questionSessionId;
}

/**
 * The questions a panel may show. One service answers every project, so the
 * queue holds them all; a panel asked to answer a form belonging to a worker
 * it cannot see. A question the host reported without a directory is kept,
 * because dropping it would leave a worker waiting forever with nothing on
 * screen.
 */
export function questionsFor(list: PendingQuestion[], directory: string | null): PendingQuestion[] {
  if (!directory) return list;
  return list.filter((item) => !item.directory || samePath(item.directory, directory));
}

/**
 * Whether this question is new to the queue. The host may post the same one
 * again on a reconnect, and each relay spends one of the 60 prompts an hour a
 * service is allowed, for a message the reader already has.
 */
export function isNewQuestion(list: PendingQuestion[], question: PendingQuestion): boolean {
  return !list.some((item) => item.sessionId === question.sessionId && item.formId === question.formId);
}

/**
 * Whether a queued question is still answerable.
 *
 * The queue is a memory of an event; the host's session status is the truth.
 * Measured: a session finished, the host resolved its question on its own, and
 * the service still held it; answering from the panel then pushed values into a
 * form nobody waited on. Only `waiting` means the session is blocked on it.
 */
export function isAnswerable(status: string | null | undefined): boolean {
  return status === "waiting";
}

/** A question that just arrived is trusted for a while: the event and the
 * status are read at different moments, so a fresh one is not judged by a
 * status that may not have caught up yet. */
export function isPastGrace(at: number, now: number, graceMs = 60_000): boolean {
  return now - at >= graceMs;
}
