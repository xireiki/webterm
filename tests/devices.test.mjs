import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DEVICE_SETTINGS, normalizeDeviceSettings } from "../src/domain/devices.ts";

test("normalizeDeviceSettings defaults when absent or invalid", () => {
  assert.deepEqual(normalizeDeviceSettings(null), DEFAULT_DEVICE_SETTINGS);
  assert.deepEqual(normalizeDeviceSettings(undefined), DEFAULT_DEVICE_SETTINGS);
  assert.deepEqual(normalizeDeviceSettings([]), DEFAULT_DEVICE_SETTINGS);
  assert.deepEqual(normalizeDeviceSettings("devices"), DEFAULT_DEVICE_SETTINGS);
});

test("normalizeDeviceSettings merges booleans and ignores invalid values", () => {
  assert.deepEqual(normalizeDeviceSettings({ vk: false, camera: false }), {
    ...DEFAULT_DEVICE_SETTINGS,
    vk: false,
    camera: false,
  });
  assert.deepEqual(normalizeDeviceSettings({ display: 0, gl: "yes", sound: null, microphone: true }), {
    ...DEFAULT_DEVICE_SETTINGS,
    microphone: true,
  });
  assert.deepEqual(normalizeDeviceSettings({ extra: false }), DEFAULT_DEVICE_SETTINGS);
});
