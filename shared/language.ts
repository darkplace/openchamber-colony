/**
 * The language the colony writes its prose in.
 *
 * OpenChamber's own walkthrough solves the same problem the same way: the tag
 * comes from the interface locale, the prompt gets one instruction naming the
 * language, and everything structural stays English. Translating task ids,
 * statuses or JSON keys would break the board and the reports, so the
 * instruction says so explicitly.
 *
 * One list, one authority: the tags are the host's own locales. An earlier
 * version carried Italian, which no OpenChamber locale offers — it was added
 * without a decision and without anything to render it, so the picker offered a
 * language the rest of the product could not name. The test below fails if a tag
 * appears here that the host does not have.
 */

/** Interface locale → the English name a prompt can carry. */
const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  es: "Spanish",
  de: "German",
  fr: "French",
  nl: "Dutch",
  pl: "Polish",
  "pt-BR": "Brazilian Portuguese",
  tr: "Turkish",
  uk: "Ukrainian",
  ja: "Japanese",
  ko: "Korean",
  "zh-CN": "Simplified Chinese",
  "zh-TW": "Traditional Chinese",
  ar: "Arabic",
  he: "Hebrew",
};

export const COLONY_LANGUAGES = Object.keys(LANGUAGE_NAMES);

/**
 * Coerce anything a caller sends into a language we can name.
 *
 * Unknown, absent and malformed all collapse to English rather than failing:
 * a preference about prose is not worth refusing a colony over.
 */
export function normalizeLanguage(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "en";
  const raw = value.trim();
  if (Object.hasOwn(LANGUAGE_NAMES, raw)) return raw;
  const normalized = raw.toLowerCase().replace(/_/g, "-");
  // Script subtags a platform may send instead of a region: `zh-hans` is
  // Simplified and `zh-hant` Traditional, the same two the list already has.
  const script = normalized === "zh-hans" ? "zh-cn" : normalized === "zh-hant" ? "zh-tw" : "";
  if (script) return Object.keys(LANGUAGE_NAMES).find((tag) => tag.toLowerCase() === script) ?? "en";
  const exact = Object.keys(LANGUAGE_NAMES).find((tag) => tag.toLowerCase() === normalized);
  if (exact) return exact;
  const prefixed = Object.keys(LANGUAGE_NAMES).find((tag) => tag.toLowerCase().startsWith(`${normalized}-`));
  if (prefixed) return prefixed;
  const base = normalized.split("-")[0];
  const baseMatch = Object.keys(LANGUAGE_NAMES).find((tag) => tag.toLowerCase() === base);
  return baseMatch ?? "en";
}

/** English name of a normalized tag, for the prompt. */
export function languageName(language: string): string {
  return LANGUAGE_NAMES[normalizeLanguage(language)] ?? "English";
}

/**
 * The name a speaker of that language recognises, for the picker.
 *
 * A selector that lists "Japanese" to someone reading Japanese is a selector
 * written for the wrong person. The prompt keeps the English name, because the
 * system prompt it joins is English.
 */
const LANGUAGE_LABELS: Record<string, string> = {
  en: "English",
  es: "Español",
  de: "Deutsch",
  fr: "Français",
  nl: "Nederlands",
  pl: "Polski",
  "pt-BR": "Português (BR)",
  tr: "Türkçe",
  uk: "Українська",
  ja: "日本語",
  ko: "한국어",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  ar: "العربية",
  he: "עברית",
};

export function languageLabel(language: string): string {
  const tag = normalizeLanguage(language);
  return LANGUAGE_LABELS[tag] ?? LANGUAGE_NAMES[tag] ?? "English";
}

/**
 * The instruction appended to an agent's context.
 *
 * English returns an empty string: the system prompts are already English, and
 * an instruction to write English in an English prompt is noise.
 */
export function languageInstruction(language: string): string {
  const tag = normalizeLanguage(language);
  if (tag === "en") return "";
  const name = languageName(tag);
  return [
    `Write all prose in ${name}: board posts, reports, questions, plan titles and anything the user reads.`,
    "Keep task ids (TASK-xxxxxx), statuses, JSON keys, file paths, code, shell commands and tool names exactly as they are, in English; they are data, not prose.",
  ].join(" ");
}
