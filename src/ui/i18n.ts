import { getLocale, LOCALES, setLocale, t, type Locale, type MessageKey } from "../domain/i18n";
import { bindDialog, createDialogHeader } from "./dialog";
import { segmentedField } from "./form";

type Listener = () => void;
const listeners = new Set<Listener>();
let persistLocale: (locale: Locale) => void = () => {};

export function onLocaleChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function syncDocumentLang(): void {
  document.documentElement.lang = getLocale() === "zh" ? "zh-CN" : "en";
}

export function applyI18n(root: ParentNode = document): void {
  for (const el of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n as MessageKey);
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    el.title = t(el.dataset.i18nTitle as MessageKey);
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-i18n-aria-label]")) {
    el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel as MessageKey));
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]")) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.placeholder = t(el.dataset.i18nPlaceholder as MessageKey);
    }
  }
}

export function initI18n(locale: Locale, persist: (locale: Locale) => void): Locale {
  persistLocale = persist;
  setLocale(locale);
  syncDocumentLang();
  applyI18n();
  return locale;
}

export function changeLocale(locale: Locale): void {
  setLocale(locale);
  persistLocale(locale);
  syncDocumentLang();
  applyI18n();
  for (const listener of listeners) listener();
}

export function openLocaleDialog(): void {
  const dialog = document.querySelector<HTMLDialogElement>("#locale-op");
  if (!dialog) return;
  const render = (): void => {
    const body = document.createElement("div");
    body.className = "fm-form-fields";
    const options = LOCALES.map((locale) => ({
      label: t(locale === "zh" ? "locale.zh" : "locale.en"),
    }));
    const field = segmentedField(t("locale.field"), options, LOCALES.indexOf(getLocale()));
    field.control.addEventListener("change", () => {
      const next = LOCALES[field.value()];
      if (!next || next === getLocale()) return;
      changeLocale(next);
      render();
    });
    body.append(field.wrap);
    const form = document.createElement("div");
    form.className = "fm-form";
    form.append(createDialogHeader(t("locale.title"), t("locale.hint")), body);
    dialog.replaceChildren(form);
  };
  bindDialog(dialog);
  render();
  if (!dialog.open) dialog.showModal();
}
