import { t } from "../domain/i18n";
import { animateDialogOpen, closeDialog } from "./motion";

const bound = new WeakSet<HTMLDialogElement>();

export function createDialogHeader(title: string, hint?: string): HTMLElement {
  const header = document.createElement("header");
  header.className = "dialog-head";
  const h = document.createElement("h3");
  h.textContent = title;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "dialog-close";
  close.title = t("common.close");
  close.setAttribute("aria-label", t("common.close"));
  close.textContent = "×";
  if (!hint) {
    header.append(h, close);
    return header;
  }
  header.classList.add("has-hint");
  const row = document.createElement("div");
  row.className = "dialog-head-row";
  row.append(h, close);
  const p = document.createElement("p");
  p.className = "dialog-hint";
  p.textContent = hint;
  header.append(row, p);
  return header;
}

export function bindDialog(dialog: HTMLDialogElement): void {
  if (bound.has(dialog)) return;
  bound.add(dialog);
  dialog.addEventListener("toggle", () => {
    if (dialog.open) animateDialogOpen(dialog);
  });
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    closeDialog(dialog);
  });
  dialog.addEventListener("click", (e) => {
    const target = e.target as Element;
    if (target === dialog || target.closest(".dialog-close")) closeDialog(dialog);
  });
}
