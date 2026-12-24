import { detectLocale, normalizeLocale, type Locale } from "../domain/i18n";

const STORAGE_KEY = "webterm.locale";

export function loadLocale(): Locale {
  try {
    const saved = normalizeLocale(localStorage.getItem(STORAGE_KEY));
    if (saved) return saved;
  } catch {}
  return detectLocale(typeof navigator === "undefined" ? undefined : navigator.language);
}

export function saveLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {}
}
