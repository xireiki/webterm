import { KEYBOARD_ROWS } from "../domain/browser-keys";
import { t } from "../domain/i18n";
import { bindDialog, createDialogHeader } from "./dialog";

export interface KeyboardPanelOptions {
  getKeys: () => string[];
  setKeys: (keys: readonly string[]) => void;
}

export function openKeyboardPanel(options: KeyboardPanelOptions): void {
  const dialog = document.querySelector<HTMLDialogElement>("#keyboard-op");
  if (!dialog || dialog.open) return;

  const selected = new Set(options.getKeys());
  const body = document.createElement("div");
  body.className = "fm-form-fields kb-wrap";
  const board = document.createElement("div");
  board.className = "kb-board";

  for (const row of KEYBOARD_ROWS) {
    const rowEl = document.createElement("div");
    rowEl.className = "kb-row";
    for (const entry of row) {
      if ("spacer" in entry) {
        const gap = document.createElement("span");
        gap.className = "kb-spacer";
        gap.style.setProperty("--w", String(entry.spacer));
        rowEl.append(gap);
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "kb-key";
      button.dataset.code = entry.code;
      button.textContent = entry.label;
      button.title = entry.code;
      button.style.setProperty("--w", String(entry.width ?? 1));
      const sync = (): void => {
        button.setAttribute("aria-pressed", String(selected.has(entry.code)));
      };
      sync();
      button.addEventListener("click", () => {
        if (selected.has(entry.code)) selected.delete(entry.code);
        else selected.add(entry.code);
        options.setKeys([...selected]);
        sync();
      });
      rowEl.append(button);
    }
    board.append(rowEl);
  }

  body.append(board);
  const form = document.createElement("div");
  form.className = "fm-form";
  form.append(createDialogHeader(t("keyboard.title"), t("keyboard.hint")), body);
  dialog.replaceChildren(form);
  bindDialog(dialog);
  dialog.showModal();
}
