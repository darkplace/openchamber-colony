import type { GuestSessionEventRequest } from "@openchamber/sdk";

/**
 * What a session event means for the colony, decided from the event the host
 * posts, not from a read back through the plugin.
 *
 * The manifest asks for these events WITHOUT `content`. That flag is a separate
 * permission line a user reads at install: "read what the agent says in the
 * background … in every project". It bought one saved local round-trip and the
 * host's truncation marker, because the OpenCode plugin already subscribes to
 * `session.execution.succeeded` and reads the reply itself. Asking a stranger to
 * hand over every project's agent prose for that is not a trade worth making.
 *
 * The `content` branch is kept because the host may still send it: a package
 * that declared it before an update, or a host that includes it regardless. When
 * it arrives it is used; when it does not, the service re-reads state and the
 * plugin's own path records the report.
 */
export type EventAction =
  | { kind: "ignore" }
  | { kind: "refresh"; directory: string }
  | { kind: "turn"; directory: string; sessionId: string; outcome: "completed" | "partial"; summary: string }
  | { kind: "failed"; directory: string; sessionId: string; summary: string };

/** A reply longer than this is not a report; it is the whole turn. */
export const REPORT_TEXT_MAX = 12_000;

const clip = (text: string): string =>
  text.length > REPORT_TEXT_MAX ? `${text.slice(0, REPORT_TEXT_MAX - 1)}…` : text;

/**
 * The one decision the service makes about an event.
 *
 * `directory` is required to route: without it there is no way to tell which
 * colony owns the session, and guessing would report into another project.
 */
export function eventAction(request: GuestSessionEventRequest | null): EventAction {
  if (!request) return { kind: "ignore" };
  const directory = request.event.project.directory;
  if (!directory) return { kind: "ignore" };

  const content = request.content;
  if (request.event.type === "turn-finished") {
    // No content means the plugin's own subscription will record the reply.
    // Re-reading state is the whole job here: cheap, local, and it cannot
    // overwrite a structured report because finishTurn leaves a task already
    // in review alone.
    const reply = content?.type === "turn-finished" ? content.reply : "";
    if (!reply.trim()) return { kind: "refresh", directory };
    // A truncated reply is still the answer, but the board must say so rather
    // than present half a report as the whole one.
    const truncated = content?.type === "turn-finished" && content.replyTruncated;
    return {
      kind: "turn",
      directory,
      sessionId: request.event.session.id,
      outcome: truncated ? "partial" : "completed",
      summary: clip(truncated ? `${reply}\n\n[reply truncated by the host]` : reply),
    };
  }

  if (request.event.type === "turn-failed") {
    const error = content?.type === "turn-failed" ? content.error : null;
    const detail = error ? `${error.type}: ${error.message}` : "";
    // Without content there is nothing to say beyond "it failed", and the
    // plugin's own execution.failed event already records that with its error.
    if (!detail) return { kind: "refresh", directory };
    return { kind: "failed", directory, sessionId: request.event.session.id, summary: clip(detail) };
  }

  return { kind: "ignore" };
}
