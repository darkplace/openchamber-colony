import type { ColonySnapshot } from "../shared/types.ts";

export type RawFile = "members" | "board" | "plan";

/**
 * Raw data, as the native pane shows it: the colony's own JSON, one file at a
 * time, with its path, its size and a copy. No formatting beyond JSON, no
 * interpretation: this tab exists to check what the plugin actually recorded.
 */
export function rawPayload(
  state: ColonySnapshot | null,
  file: RawFile,
): { name: string; body: string } {
  if (file === "board") {
    const lines = (state?.board ?? []).map((post) => JSON.stringify(post)).join("\n");
    return { name: "board.jsonl", body: lines || "" };
  }
  if (file === "plan") {
    return { name: "plan.json", body: JSON.stringify(state?.plan ?? { steps: [] }, null, 2) };
  }
  const members = state
    ? {
        queen: state.queen,
        members: Object.values(state.members),
      }
    : { queen: null, members: [] };
  return { name: "members.json", body: JSON.stringify(members, null, 2) };
}

/**
 * What the clipboard gets. The host refuses a string past
 * `GUEST_CLIPBOARD_TEXT_MAX` and copies nothing, while the panel would still
 * say it had copied, so the cut happens here and the caller says so.
 */
export function clipboardBody(body: string, max: number): { body: string; clipped: boolean } {
  if (body.length <= max) return { body, clipped: false };
  return { body: body.slice(0, max), clipped: true };
}

/**
 * What a toast may say. The host refuses a message past `GUEST_TOAST_MAX`
 * whole, so a clipped message beats a toast that never appears.
 */
export function toastText(message: string, max: number): string {
  const clean = message.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/**
 * Read a service answer. The proxy can hand back an empty body or a page of
 * HTML when the service died, and `JSON.parse` on either throws a
 * `SyntaxError` whose message is the position of a stray character: the panel
 * then showed "something failed" and lost the status the host had sent.
 */
export function parseServiceBody(body: unknown): unknown {
  if (typeof body !== "string") return body ?? null;
  if (body.trim() === "") return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}
