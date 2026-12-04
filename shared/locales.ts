/**
 * The languages OpenChamber offers. The panel inherits the host's language, so
 * every locale the host can show has to exist here: a missing key is not a
 * fallback, it is a string in English sitting in a French interface.
 *
 * Keys match shared/i18n.ts exactly; the i18n test fails on any drift.
 */
import type { LocaleMessages } from "./i18n.ts";

export const LOCALES = ["en", "de", "fr", "nl", "zh-CN", "zh-TW", "uk", "es", "pt-BR", "ko", "pl", "ja", "tr", "ar", "he"] as const;
export type Locale = (typeof LOCALES)[number];
