import { errorText } from "../domain/format";
import { DEFAULT_CONFIG, DEFAULT_ROWS, MODIFIERS, keyToData, parseConfig } from "../domain/keys-config";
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
  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent =
    "配置文件 ~/.webterm/webterm.properties，格式与 Termux extra-keys 相同：每行一个 key = value，# 开头为注释。保存后立即生效；在终端或文件管理器中编辑后刷新页面生效。";
  const field = textAreaField("~/.webterm/webterm.properties", current ?? DEFAULT_CONFIG);
  const body = document.createElement("div");
  body.className = "fm-form-fields";
  body.append(hint, field.wrap);
  openDialogForm(dialog, "快捷按键", body, "保存", async () => {
    const parsed = parseConfig(field.input.value);
    if (!parsed.ok) throw new Error(parsed.error);
    if (!storage) throw new Error("内核未启动");
    try {
      await storage.saveText(field.input.value);
    } catch (err) {
      throw new Error(`保存失败: ${errorText(err)}`);
    }
    rows = parsed.rows;
    renderBar();
  });
}

export function initShortcutBar(send: (data: string) => void, store: ShortcutStorage): void {
  sendData = send;
  storage = store;
  renderBar();
  keysBtn.addEventListener("click", () => void openKeysDialog());
  void store
    .loadText()
    .then((text) => {
      if (text === null) return;
      const parsed = parseConfig(text);
      if (!parsed.ok) {
        console.warn(`[webterm] ~/.webterm/webterm.properties: ${parsed.error}`);
        return;
      }
      rows = parsed.rows;
      renderBar();
    })
    .catch((err) => console.warn("[webterm] could not read ~/.webterm/webterm.properties:", err));
}
