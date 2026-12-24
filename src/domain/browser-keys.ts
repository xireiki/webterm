export interface KeyboardKey {
  code: string;
  label: string;
  width?: number;
}

export interface KeyboardSpacer {
  spacer: number;
}

export type KeyboardEntry = KeyboardKey | KeyboardSpacer;

const key = (code: string, label: string, width = 1): KeyboardKey => ({ code, label, width });
const spacer = (width: number): KeyboardSpacer => ({ spacer: width });

export const KEYBOARD_ROWS: readonly (readonly KeyboardEntry[])[] = [
  [
    key("Escape", "Esc", 1.5),
    spacer(1.5),
    ...Array.from({ length: 12 }, (_, i) => key(`F${i + 1}`, `F${i + 1}`)),
  ],
  [
    key("Backquote", "`"),
    key("Digit1", "1"),
    key("Digit2", "2"),
    key("Digit3", "3"),
    key("Digit4", "4"),
    key("Digit5", "5"),
    key("Digit6", "6"),
    key("Digit7", "7"),
    key("Digit8", "8"),
    key("Digit9", "9"),
    key("Digit0", "0"),
    key("Minus", "-"),
    key("Equal", "="),
    key("Backspace", "Backspace", 2),
  ],
  [
    key("Tab", "Tab", 1.5),
    key("KeyQ", "Q"),
    key("KeyW", "W"),
    key("KeyE", "E"),
    key("KeyR", "R"),
    key("KeyT", "T"),
    key("KeyY", "Y"),
    key("KeyU", "U"),
    key("KeyI", "I"),
    key("KeyO", "O"),
    key("KeyP", "P"),
    key("BracketLeft", "["),
    key("BracketRight", "]"),
    key("Backslash", "\\", 1.5),
  ],
  [
    key("CapsLock", "Caps", 1.75),
    key("KeyA", "A"),
    key("KeyS", "S"),
    key("KeyD", "D"),
    key("KeyF", "F"),
    key("KeyG", "G"),
    key("KeyH", "H"),
    key("KeyJ", "J"),
    key("KeyK", "K"),
    key("KeyL", "L"),
    key("Semicolon", ";"),
    key("Quote", "'"),
    key("Enter", "Enter", 2.25),
  ],
  [
    key("ShiftLeft", "Shift", 2.25),
    key("KeyZ", "Z"),
    key("KeyX", "X"),
    key("KeyC", "C"),
    key("KeyV", "V"),
    key("KeyB", "B"),
    key("KeyN", "N"),
    key("KeyM", "M"),
    key("Comma", ","),
    key("Period", "."),
    key("Slash", "/"),
    key("ShiftRight", "Shift", 2.75),
  ],
  [
    key("ControlLeft", "Ctrl", 1.25),
    key("MetaLeft", "Win", 1.25),
    key("AltLeft", "Alt", 1.25),
    key("Space", "Space", 6.25),
    key("AltRight", "Alt", 1.25),
    key("MetaRight", "Win", 1.25),
    key("ContextMenu", "Menu", 1.25),
    key("ControlRight", "Ctrl", 1.25),
  ],
  [
    spacer(11),
    key("ArrowLeft", "←"),
    key("ArrowUp", "↑"),
    key("ArrowDown", "↓"),
    key("ArrowRight", "→"),
  ],
];

export const SELECTABLE_KEY_CODES: ReadonlySet<string> = new Set(
  KEYBOARD_ROWS.flatMap((row) => row.filter((entry): entry is KeyboardKey => "code" in entry).map((entry) => entry.code)),
);

export function normalizeBrowserKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || !SELECTABLE_KEY_CODES.has(item) || seen.has(item)) continue;
    seen.add(item);
    result.push(item);
  }
  return result;
}
