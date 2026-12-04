/**
 * A provider's identity without its logo.
 *
 * The extension receives a model catalog with a provider id and nothing to draw
 * with, and OpenChamber's own provider logos are not reachable from a guest
 * frame. A mark derived from the id is therefore the honest option: it is the
 * same on every machine, it needs no asset, and it is legible at 16px.
 *
 * Initials alone do not identify a provider: `openrouter`, `opencode` and
 * `openai` all start with "ope", which is exactly the three a user of this
 * extension is most likely to see side by side. So the mark carries three
 * independent signals, and no two providers in a typical catalog share all of
 * them: the letters, a hue, and a shape.
 */

/**
 * Initials that are actually distinct within a family.
 *
 * A two-word id keeps one letter from each (`opencode-go` → `OG`). One word gets
 * three letters plus a small shape, and the shape is what separates ids that
 * share a prefix.
 */
export function providerMonogram(providerID: string): string {
  const id = String(providerID ?? "").trim().toLowerCase();
  if (!id) return "?";
  const parts = id.split(/[-_.\s]+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0][0] ?? "";
    const second = parts[1][0] ?? "";
    return (first + second).toUpperCase();
  }
  return (parts[0] ?? "").slice(0, 3).toUpperCase();
}

/**
 * A shape per provider: a small filled dot, a ring, a bar or a triangle.
 *
 * Chosen by a hash independent of the hue, so two providers that share a prefix
 * and happen to land on the same hue still differ in form. On a role row the
 * shape sits inside the mark, a few pixels wide, which is the size at which a
 * shape is still legible.
 */
export type ProviderShape = "dot" | "ring" | "bar" | "triangle";

export function providerShape(providerID: string): ProviderShape {
  const id = String(providerID ?? "").toLowerCase();
  let hash = 5381;
  for (let index = 0; index < id.length; index += 1) {
    hash = ((hash << 5) + hash + id.charCodeAt(index)) | 0;
  }
  const shapes: ProviderShape[] = ["dot", "ring", "bar", "triangle"];
  return shapes[Math.abs(hash) % shapes.length];
}

/**
 * A stable hue, quantised so neighbouring hashes do not read as the same colour.
 *
 * A raw FNV hash put `openrouter` and `opencode` sixteen degrees apart, which is
 * the same green to a reader. Twenty-four steps of fifteen degrees separate
 * them, and a different seed keeps the steps from clustering on id prefixes.
 */
export function providerHue(providerID: string): number {
  const id = String(providerID ?? "").toLowerCase();
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const steps = 24;
  const step = Math.abs(hash) % steps;
  return Math.round((step * 360) / steps + 360 / (steps * 2)) % 360;
}

/**
 * The colours a mark is drawn in.
 *
 * Saturation and lightness are fixed, which is what makes two different hues
 * reliably distinguishable; only the hue varies.
 *
 * 66% lightness is not a taste: it is the first step where every hue clears
 * 4.5:1 against a near-black surface (measured 4.71 at the worst hue). At 44%
 * the magenta monogram sat at 3.3:1, which the contrast audit caught.
 */
export function providerInk(providerID: string, theme: "dark" | "light" = "dark"): { fg: string; bg: string; border: string } {
  const hue = providerHue(providerID);
  // 66% clears 4.5:1 on a near-black surface; on white the same hue must go
  // dark instead, so the two themes get opposite ends of the same wheel.
  const lightness = theme === "light" ? 30 : 66;
  return {
    fg: `hsl(${hue} 62% ${lightness}%)`,
    bg: `hsl(${hue} 62% ${theme === "light" ? 45 : 55}% / 0.14)`,
    border: `hsl(${hue} 55% ${theme === "light" ? 45 : 60}% / 0.38)`,
  };
}

/**
 * Whether two providers would look the same to a reader.
 *
 * Used by the tests, and by the picker to decide when to fall back to the full
 * id: identical letters and identical hue is the one case a shape cannot save.
 */
export function sameMark(a: string, b: string): boolean {
  return providerMonogram(a) === providerMonogram(b) && providerHue(a) === providerHue(b) && providerShape(a) === providerShape(b);
}
