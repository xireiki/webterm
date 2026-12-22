const DEFAULT_ROWS = [
  ["ESC", "/", "-", "HOME", "UP", "END", "PGUP"],
  ["TAB", "CTRL", "ALT", "LEFT", "DOWN", "RIGHT", "PGDN"],
];

export const DEFAULT_CONFIG = `# webterm 快捷按键配置，格式与 Termux extra-keys 相同
# 键名可用 ESC TAB ENTER BACKSPACE HOME END PGUP PGDN UP DOWN LEFT RIGHT CTRL ALT，其余单个字符按字面输入
extra-keys = [['ESC','/','-','HOME','UP','END','PGUP'],
              ['TAB','CTRL','ALT','LEFT','DOWN','RIGHT','PGDN']]
`;

const NAMED_KEYS: Record<string, string> = {
  ESC: "\x1b",
  TAB: "\t",
  ENTER: "\r",
  BACKSPACE: "\x7f",
  HOME: "\x1b[H",
  END: "\x1b[F",
  PGUP: "\x1b[5~",
  PGDN: "\x1b[6~",
  UP: "\x1b[A",
  DOWN: "\x1b[B",
  LEFT: "\x1b[D",
  RIGHT: "\x1b[C",
};

const CTRL_KEYS: Record<string, string> = {
  UP: "\x1b[1;5A",
  DOWN: "\x1b[1;5B",
  RIGHT: "\x1b[1;5C",
  LEFT: "\x1b[1;5D",
  HOME: "\x1b[1;5H",
  END: "\x1b[1;5F",
  PGUP: "\x1b[5;5~",
  PGDN: "\x1b[6;5~",
};

const MODIFIERS = new Set(["CTRL", "ALT"]);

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

function isValidKey(key: unknown): key is string {
  if (typeof key !== "string" || !key) return false;
  if (MODIFIERS.has(key)) return true;
  if (key in NAMED_KEYS) return true;
  return key.length === 1;
}

function parseExtraKeys(value: string): string[][] | null {
  const s = value;
  let i = 0;
  const skipWs = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };
  skipWs();
  if (s[i] !== "[") return null;
  i++;
  const rows: string[][] = [];
  skipWs();
  if (s[i] === "]") return null;
  while (true) {
    skipWs();
    if (s[i] !== "[") return null;
    i++;
    const row: string[] = [];
    skipWs();
    if (s[i] === "]") return null;
    while (true) {
      skipWs();
      const quote = s[i];
      if (quote !== "'" && quote !== '"') return null;
      i++;
      const start = i;
      while (i < s.length && s[i] !== quote) i++;
      if (i >= s.length) return null;
      const key = s.slice(start, i);
      i++;
      if (!isValidKey(key)) return null;
      row.push(key);
      skipWs();
      if (s[i] === ",") {
        i++;
        continue;
      }
      if (s[i] === "]") {
        i++;
        break;
      }
      return null;
    }
    rows.push(row);
    skipWs();
    if (s[i] === ",") {
      i++;
      continue;
    }
    if (s[i] === "]") {
      i++;
      break;
    }
    return null;
  }
  skipWs();
  return i === s.length ? rows : null;
}

function valueComplete(value: string): boolean {
  let depth = 0;
  let quote = "";
  for (const ch of value) {
    if (quote) {
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "[") depth++;
    else if (ch === "]") depth--;
  }
  return quote === "" && depth <= 0;
}

function parseConfig(text: string): { ok: true; rows: string[][] } | { ok: false; error: string } {
  const lines = text.split(/\r?\n/);
  let value: string | null = null;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    if (line.slice(0, eq).trim() !== "extra-keys") continue;
    value = line.slice(eq + 1).trim();
    while (n + 1 < lines.length && !valueComplete(value)) {
      n++;
      value += ` ${lines[n].trim()}`;
    }
    break;
  }
  if (value === null) return { ok: true, rows: DEFAULT_ROWS };
  const rows = parseExtraKeys(value);
  if (!rows) return { ok: false, error: "extra-keys 格式无效：需为按键行组成的数组，且只能包含有效键名或单个字符" };
  return { ok: true, rows };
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
  let data: string;
  if (key in NAMED_KEYS) {
    data = ctrl && key in CTRL_KEYS ? CTRL_KEYS[key] : NAMED_KEYS[key];
  } else {
    data = ctrl ? String.fromCharCode(key.charCodeAt(0) & 0x1f) : key;
  }
  if (alt) data = `\x1b${data}`;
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

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function openKeysDialog(): Promise<void> {
  let current: string | null = null;
  if (storage) {
    try {
      current = await storage.loadText();
    } catch {}
  }
  const form = document.createElement("form");
  form.className = "fm-form";
  const title = document.createElement("h3");
  title.textContent = "快捷按键";
  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent =
    "配置文件 ~/.webterm/webterm.properties，格式与 Termux extra-keys 相同：每行一个 key = value，# 开头为注释。保存后立即生效；在终端或文件管理器中编辑后刷新页面生效。";
  const field = document.createElement("label");
  field.className = "fm-field";
  const label = document.createElement("span");
  label.textContent = "~/.webterm/webterm.properties";
  const input = document.createElement("textarea");
  input.value = current ?? DEFAULT_CONFIG;
  input.spellcheck = false;
  field.append(label, input);
  const error = document.createElement("p");
  error.className = "fm-form-error";
  const actions = document.createElement("div");
  actions.className = "fm-form-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "取消";
  cancel.addEventListener("click", () => dialog.close());
  const save = document.createElement("button");
  save.type = "submit";
  save.className = "primary";
  save.textContent = "保存";
  actions.append(cancel, save);
  form.append(title, hint, field, error, actions);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const parsed = parseConfig(input.value);
    if (!parsed.ok) {
      error.textContent = parsed.error;
      return;
    }
    if (!storage) {
      error.textContent = "内核未启动";
      return;
    }
    try {
      await storage.saveText(input.value);
    } catch (err) {
      error.textContent = `保存失败: ${errorText(err)}`;
      return;
    }
    rows = parsed.rows;
    renderBar();
    dialog.close();
  });
  dialog.replaceChildren(form);
  dialog.showModal();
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
