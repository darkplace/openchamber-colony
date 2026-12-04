/**
 * A provider's mark for the model picker this panel draws.
 *
 * The host owns provider logos: it tries the user's upload, the user's chosen
 * icon, a guest logo and its bundled assets before falling back to a glyph, and
 * the extension's `providerLogos` declaration is meant for a package that
 * registers a model provider of its own. Colony registers none, and copying the
 * host's SVGs into the package gave two files for one brand that could drift.
 *
 * What is left is the panel's own fallback: the same six Remix glyphs the host
 * offers for a provider it does not know, so a provider without a logo still
 * gets a mark instead of an empty square.
 */
import { GLYPHS, GLYPH_VIEWBOX, defaultGlyphFor, type GlyphId } from "../shared/glyphs.ts";

function glyphNode(id: GlyphId): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", GLYPH_VIEWBOX);
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", GLYPHS[id]?.path ?? GLYPHS.terminal.path);
  svg.append(path);
  return svg;
}

/** The element to put inside the mark's tile. */
export function providerMark(providerID: string): Element {
  return glyphNode(defaultGlyphFor(providerID));
}
