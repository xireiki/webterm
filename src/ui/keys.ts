import { errorText } from "../domain/format";
import { t } from "../domain/i18n";
import { DEFAULT_ROWS, MODIFIERS, defaultConfigText, keyToData, parseConfig } from "../domain/keys-config";
import { openDialogForm, textAreaField } from "./form";

const DISPLAY_KEYS: Record<string, string> = {
  UP: "↑",
  DOWN: "↓",
  LEFT: "←",
  RIGHT: "→",
};

export interface ShortcutStorage {
  loadText(): Promise<string | null>;
  saveText(text: string): Promise<void>;
}

export function applyInputModifiers(data: string): string {
  if ((!ctrl && !alt) || data.length !== 1) return data;
  const out = keyToData(data, ctrl, alt);
  ctrl = false;
  alt = false;
  updateModifiers();
  return out;
}

let rows = DEFAULT_ROWS;
let ctrl = false;
let alt = false;
let sendData: (data: string) => void = () => {};
let storage: ShortcutStorage | null = null;

const barEl = document.querySelector<HTMLElement>("#extra-keys")!;
const keysBtn = document.querySelector<HTMLButtonElement>("#keys-btn")!;
const dialog = document.querySelector<HTMLDialogElement>("#keys-op")!;

function press(key: string): void {
  if (MODIFIERS.has(key)) {
    if (key === "CTRL") ctrl = !ctrl;
    else alt = !alt;
    updateModifiers();
    return;
  }
  const data = keyToData(key, ctrl, alt);
  ctrl = false;
  alt = false;
  updateModifiers();
  sendData(data);
}

function updateModifiers(): void {
  for (const btn of barEl.querySelectorAll<HTMLButtonElement>(".ek-key")) {
    const key = btn.dataset.key;
    if (key === "CTRL") btn.classList.toggle("active", ctrl);
    else if (key === "ALT") btn.classList.toggle("active", alt);
  }
}

function renderBar(): void {
  barEl.replaceChildren(
    ...rows.map((row) => {
      const rowEl = document.createElement("div");
      rowEl.className = "ek-row";
      for (const key of row) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ek-key";
        btn.textContent = DISPLAY_KEYS[key] ?? key;
        btn.dataset.key = key;
        btn.title = key;
        btn.addEventListener("pointerdown", (e) => e.preventDefault());
        btn.addEventListener("click", () => press(key));
        rowEl.append(btn);
      }
      return rowEl;
    }),
  );
  updateModifiers();
}

async function openKeysDialog(): Promise<void> {
  let current: string | null = null;
  if (storage) {
    try {
      current = await storage.loadText();
    } catch {}
  }
  const field = textAreaField("~/.webterm/webterm.properties", current ?? defaultConfigText());
  const body = document.createElement("div");
  body.className = "fm-form-fields";
  body.append(field.wrap);
  openDialogForm(dialog, t("common.shortcutKeys"), body, t("common.save"), async () => {
    const parsed = parseConfig(field.input.value);
    if (!parsed.ok) throw new Error(parsed.error);
    if (!storage) throw new Error(t("keys.notStarted"));
    try {
      await storage.saveText(field.input.value);
    } catch (err) {
      throw new Error(t("keys.saveFailed", { error: errorText(err) }));
    }
    rows = parsed.rows;
    renderBar();
  }, t("keys.hint"));
}

export function applyShortcutConfig(text: string): void {
  const parsed = parseConfig(text);
  if (!parsed.ok) {
    console.warn(`[webterm] ~/.webterm/webterm.properties: ${parsed.error}`);
    return;
  }
  rows = parsed.rows;
  renderBar();
}

export function initShortcutBar(send: (data: string) => void, store: ShortcutStorage): void {
  sendData = send;
  storage = store;
  renderBar();
  keysBtn.addEventListener("click", () => void openKeysDialog());
}
