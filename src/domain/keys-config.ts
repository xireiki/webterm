// @ts-expect-error Node tests load TS directly and require explicit extensions
import { t } from "./i18n.ts";

export const DEFAULT_ROWS = [
  ["ESC", "/", "-", "HOME", "UP", "END", "PGUP"],
  ["TAB", "CTRL", "ALT", "LEFT", "DOWN", "RIGHT", "PGDN"],
];

export function defaultConfigText(): string {
  return `${t("keys.configComment1")}
${t("keys.configComment2")}
extra-keys = [['ESC','/','-','HOME','UP','END','PGUP'],
              ['TAB','CTRL','ALT','LEFT','DOWN','RIGHT','PGDN']]
`;
}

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

export const MODIFIERS = new Set(["CTRL", "ALT"]);

function isValidKey(key: unknown): key is string {
  if (typeof key !== "string" || !key) return false;
  if (MODIFIERS.has(key)) return true;
  if (key in NAMED_KEYS) return true;
  return key.length === 1;
}

export function keyToData(key: string, ctrl: boolean, alt: boolean): string {
  let data: string;
  if (key in NAMED_KEYS) {
    data = ctrl && key in CTRL_KEYS ? CTRL_KEYS[key] : NAMED_KEYS[key];
  } else {
    data = ctrl ? String.fromCharCode(key.charCodeAt(0) & 0x1f) : key;
  }
  if (alt) data = `\x1b${data}`;
  return data;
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

export function parseConfig(text: string): { ok: true; rows: string[][] } | { ok: false; error: string } {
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
  if (!rows) return { ok: false, error: t("keys.invalidConfig") };
  return { ok: true, rows };
}
