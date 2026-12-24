import assert from "node:assert/strict";
import test from "node:test";
import {
  CachedDistroBlockDevice,
  DISTRO_CACHE_META_KEY,
  DISTRO_CACHE_VERSION,
  KERNEL_CACHE_META_KEY,
  KERNEL_CACHE_VERSION,
  makeDistroFileName,
  makeKernelFileName,
  parseDistroCacheMeta,
  parseKernelCacheMeta,
  shouldUpdateDistroCache,
  shouldUpdateKernelCache,
} from "../src/domain/distro-cache.ts";

const file = makeDistroFileName("0123456789abcdef0123456789abcdef");
const meta = {
  version: DISTRO_CACHE_VERSION,
  tag: "v1.0.0",
  url: "https://example.com/alpine.erofs",
  fileName: file,
  size: 65536,
  updatedAt: 123,
};

test("parseDistroCacheMeta accepts a valid record", () => {
  assert.equal(DISTRO_CACHE_META_KEY, "distro-cache.v1");
  assert.deepEqual(parseDistroCacheMeta(JSON.stringify(meta)), meta);
});

test("parseDistroCacheMeta rejects malformed records", () => {
  assert.equal(parseDistroCacheMeta(null), null);
  assert.equal(parseDistroCacheMeta("not json"), null);
  assert.equal(parseDistroCacheMeta("[]"), null);
  assert.equal(parseDistroCacheMeta(JSON.stringify({ ...meta, version: 2 })), null);
  assert.equal(parseDistroCacheMeta(JSON.stringify({ ...meta, tag: "" })), null);
  assert.equal(parseDistroCacheMeta(JSON.stringify({ ...meta, url: "file:///tmp/x" })), null);
  assert.equal(parseDistroCacheMeta(JSON.stringify({ ...meta, fileName: "../x.erofs" })), null);
  assert.equal(parseDistroCacheMeta(JSON.stringify({ ...meta, size: 60000 })), null);
  assert.equal(parseDistroCacheMeta(JSON.stringify({ ...meta, size: 65537 })), null);
  assert.equal(parseDistroCacheMeta(JSON.stringify({ ...meta, updatedAt: "now" })), null);
});

test("shouldUpdateDistroCache compares tags", () => {
  assert.equal(shouldUpdateDistroCache("v1", "v1"), false);
  assert.equal(shouldUpdateDistroCache("v1", "v2"), true);
  assert.equal(shouldUpdateDistroCache(null, "v2"), true);
  assert.equal(shouldUpdateDistroCache(undefined, "v2"), true);
});

const kernelFile = makeKernelFileName("0123456789abcdef0123456789abcdef");
const kernelMeta = {
  version: KERNEL_CACHE_VERSION,
  tag: "v1.0.0",
  url: "https://example.com/unkernel.wasm",
  fileName: kernelFile,
  size: 13346400,
  updatedAt: 123,
};

test("parseKernelCacheMeta accepts a valid record", () => {
  assert.equal(KERNEL_CACHE_META_KEY, "kernel-cache.v1");
  assert.deepEqual(parseKernelCacheMeta(JSON.stringify(kernelMeta)), kernelMeta);
});

test("parseKernelCacheMeta rejects malformed records", () => {
  assert.equal(parseKernelCacheMeta(null), null);
  assert.equal(parseKernelCacheMeta("not json"), null);
  assert.equal(parseKernelCacheMeta("[]"), null);
  assert.equal(parseKernelCacheMeta(JSON.stringify({ ...kernelMeta, version: 2 })), null);
  assert.equal(parseKernelCacheMeta(JSON.stringify({ ...kernelMeta, tag: "" })), null);
  assert.equal(parseKernelCacheMeta(JSON.stringify({ ...kernelMeta, url: "file:///tmp/x" })), null);
  assert.equal(parseKernelCacheMeta(JSON.stringify({ ...kernelMeta, fileName: "../x.wasm" })), null);
  assert.equal(parseKernelCacheMeta(JSON.stringify({ ...kernelMeta, size: 4 })), null);
  assert.equal(parseKernelCacheMeta(JSON.stringify({ ...kernelMeta, updatedAt: "now" })), null);
});

test("shouldUpdateKernelCache compares tags", () => {
  assert.equal(shouldUpdateKernelCache("v1", "v1"), false);
  assert.equal(shouldUpdateKernelCache("v1", "v2"), true);
  assert.equal(shouldUpdateKernelCache(null, "v2"), true);
  assert.equal(shouldUpdateKernelCache(undefined, "v2"), true);
});

test("CachedDistroBlockDevice fills views across offsets", async () => {
  const source = Uint8Array.from({ length: 4096 }, (_, i) => i & 0xff);
  const blob = {
    size: source.length,
    slice(start = 0, end = source.length) {
      return { async arrayBuffer() { return source.slice(start, end).buffer; } };
    },
  };
  const disk = new CachedDistroBlockDevice(blob);
  assert.equal(disk.size, source.length);
  assert.equal(disk.readOnly, true);

  const a = new Uint8Array(10);
  const b = new Uint8Array(20);
  const c = new Uint8Array(5);
  await disk.read(100, [a, b, c]);
  assert.deepEqual(a, source.slice(100, 110));
  assert.deepEqual(b, source.slice(110, 130));
  assert.deepEqual(c, source.slice(130, 135));
  assert.throws(() => disk.write(), /read-only/);
  await assert.rejects(() => disk.read(4090, [new Uint8Array(10)]), /out of range/);
});

test("CachedDistroBlockDevice rejects short reads", async () => {
  const disk = new CachedDistroBlockDevice({
    size: 200,
    slice() {
      return { async arrayBuffer() { return new Uint8Array(10).buffer; } };
    },
  });
  await assert.rejects(() => disk.read(0, [new Uint8Array(20)]), /truncated/);
});
