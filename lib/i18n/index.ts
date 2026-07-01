import { ru, type TranslationKey } from "./ru";
import { kz } from "./kz";
import { en } from "./en";

export type Locale = "ru" | "kz" | "en";
export type { TranslationKey };

const DICTS: Record<Locale, Partial<Record<TranslationKey, string>>> = {
  ru,
  kz,
  en,
};

const DEFAULT_LOCALE: Locale = "ru";

/**
 * Translate a key for the given locale, falling back to ru, then the key.
 * Use only inside component/runtime scope — never in module-level constants,
 * object keys, or default params (causes TS/i18n-lint issues — lesson #23).
 */
export function t(key: TranslationKey, locale: Locale = DEFAULT_LOCALE): string {
  return DICTS[locale][key] ?? ru[key] ?? key;
}
