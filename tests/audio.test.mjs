import assert from "node:assert/strict";
import test from "node:test";
import { clampVolume, DEFAULT_AUDIO_SETTINGS, normalizeAudioSettings, scalePcm } from "../src/domain/audio.ts";

test("normalizeAudioSettings defaults and clamps values", () => {
  assert.deepEqual(normalizeAudioSettings(null), DEFAULT_AUDIO_SETTINGS);
  assert.deepEqual(normalizeAudioSettings({ volume: 0.5, muted: true }), { volume: 0.5, muted: true });
  assert.deepEqual(normalizeAudioSettings({ volume: 2, muted: "yes" }), { volume: 1, muted: false });
  assert.deepEqual(normalizeAudioSettings({ volume: -1 }), { volume: 0, muted: false });
  assert.equal(clampVolume(Number.NaN), 1);
  assert.equal(clampVolume(0.25), 0.25);
});

test("scalePcm scales s16le samples and keeps them in range", () => {
  const data = new Uint8Array(8);
  const view = new DataView(data.buffer);
  view.setInt16(0, 1000, true);
  view.setInt16(2, -1000, true);
  view.setInt16(4, 30000, true);
  view.setInt16(6, -32768, true);
  scalePcm(data, "s16le", 0.5);
  assert.equal(view.getInt16(0, true), 500);
  assert.equal(view.getInt16(2, true), -500);
  assert.equal(view.getInt16(4, true), 15000);
  assert.equal(view.getInt16(6, true), -16384);
  scalePcm(data, "s16le", 0);
  assert.deepEqual(data, new Uint8Array(8));
  scalePcm(data, "s16le", 1);
  assert.deepEqual(data, new Uint8Array(8));
});

test("scalePcm scales u8 samples around silence", () => {
  const data = new Uint8Array([128, 228, 28, 255, 0]);
  scalePcm(data, "u8", 0.5);
  assert.deepEqual([...data], [128, 178, 78, 192, 64]);
  scalePcm(data, "u8", 0);
  assert.deepEqual([...data], [128, 128, 128, 128, 128]);
});
