import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_MACHINE_SETTINGS,
  formatMemoryMiB,
  memorySettingLabel,
  memoryStops,
  normalizeMachineSettings,
  resolveMemoryMiB,
} from "../src/domain/machine.ts";

test("normalizeMachineSettings defaults when absent or invalid", () => {
  assert.deepEqual(normalizeMachineSettings(null), DEFAULT_MACHINE_SETTINGS);
  assert.deepEqual(normalizeMachineSettings(undefined), DEFAULT_MACHINE_SETTINGS);
  assert.deepEqual(normalizeMachineSettings([]), DEFAULT_MACHINE_SETTINGS);
  assert.deepEqual(normalizeMachineSettings("machine"), DEFAULT_MACHINE_SETTINGS);
  assert.equal(DEFAULT_MACHINE_SETTINGS.autoUpdate, false);
});

test("normalizeMachineSettings clamps CPUs and always enables worker", () => {
  assert.equal(normalizeMachineSettings({ cpus: 0 }).cpus, 1);
  assert.equal(normalizeMachineSettings({ cpus: 99 }).cpus, 8);
  assert.equal(normalizeMachineSettings({ cpus: 2.6 }).cpus, 3);
  assert.equal(normalizeMachineSettings({ cpus: "4" }).cpus, DEFAULT_MACHINE_SETTINGS.cpus);
  assert.equal(normalizeMachineSettings({ cpus: 4, worker: false }).worker, true);
  assert.equal(normalizeMachineSettings({ cpus: 1, worker: false }).worker, true);
  assert.equal(normalizeMachineSettings({ cpus: 1 }).worker, true);
});

test("normalizeMachineSettings validates memory, swap, flags and cmdline", () => {
  assert.equal(normalizeMachineSettings({ memoryMiB: 512 }).memoryMiB, 512);
  assert.equal(normalizeMachineSettings({ memoryMiB: 2048 }).memoryMiB, 2048);
  assert.equal(normalizeMachineSettings({ memoryMiB: 300 }).memoryMiB, "auto");
  assert.equal(normalizeMachineSettings({ memoryMiB: "2G" }).memoryMiB, "auto");
  assert.equal(normalizeMachineSettings({ swap: "zram" }).swap, "zram");
  assert.equal(normalizeMachineSettings({ swap: "zswap" }).swap, "zswap");
  assert.equal(normalizeMachineSettings({ swap: "disk" }).swap, "off");
  assert.equal(normalizeMachineSettings({ jit: false, verbose: true }).jit, false);
  assert.equal(normalizeMachineSettings({ verbose: true }).verbose, true);
  assert.equal(normalizeMachineSettings({ autoUpdate: true }).autoUpdate, true);
  assert.equal(normalizeMachineSettings({ autoUpdate: "true" }).autoUpdate, false);
  assert.equal(normalizeMachineSettings({ cmdline: "  console=hvc0\n\tquiet  " }).cmdline, "console=hvc0 quiet");
  assert.equal(normalizeMachineSettings({ cmdline: "\u0000\t " }).cmdline, DEFAULT_MACHINE_SETTINGS.cmdline);
});

test("memory helpers resolve auto and format stops", () => {
  assert.equal(resolveMemoryMiB({ memoryMiB: "auto" }, 2048), 2048);
  assert.equal(resolveMemoryMiB({ memoryMiB: 512 }, 2048), 512);
  assert.deepEqual(memoryStops(2048), [64, 128, 256, 512, 1024, 2048, 4096]);
  assert.deepEqual(memoryStops(384), [64, 128, 256, 384, 512, 1024, 2048, 4096]);
  assert.deepEqual(memoryStops(2048).map(formatMemoryMiB), ["64", "128", "256", "512", "1G", "2G", "4G"]);
  assert.equal(memorySettingLabel({ memoryMiB: "auto" }, 2048), "自动（2 GiB）");
  assert.equal(memorySettingLabel({ memoryMiB: "auto" }, 512), "自动（512 MiB）");
  assert.equal(memorySettingLabel({ memoryMiB: 1024 }, 2048), "1G");
});
