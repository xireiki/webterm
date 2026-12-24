import assert from "node:assert/strict";
import test from "node:test";
import { KEYBOARD_ROWS, SELECTABLE_KEY_CODES, normalizeBrowserKeys } from "../src/domain/browser-keys.ts";

test("keyboard layout includes function keys and keeps consistent row widths", () => {
  for (let i = 1; i <= 12; i++) {
    assert.equal(SELECTABLE_KEY_CODES.has(`F${i}`), true);
  }
  for (const row of KEYBOARD_ROWS) {
    const width = row.reduce((sum, entry) => sum + ("spacer" in entry ? entry.spacer : (entry.width ?? 1)), 0);
    assert.equal(width, 15);
  }
});

test("normalizeBrowserKeys filters unknown values and removes duplicates", () => {
  assert.deepEqual(normalizeBrowserKeys(null), []);
  assert.deepEqual(normalizeBrowserKeys("F12"), []);
  assert.deepEqual(normalizeBrowserKeys(["F12", "F1", "F12", "Unknown", 3]), ["F12", "F1"]);
  assert.deepEqual(normalizeBrowserKeys(["KeyA", "Space"]), ["KeyA", "Space"]);
});
