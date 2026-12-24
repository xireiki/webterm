import { probeDistro, type BlockDevice } from "unkernel";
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
  type DistroCacheMeta,
  type KernelCacheMeta,
} from "../domain/distro-cache";

const CACHE_DIR = "webterm-distro";
const CACHE_LOCK = "webterm-distro-cache";
const KERNEL_CACHE_DIR = "webterm-kernel";
const KERNEL_CACHE_LOCK = "webterm-kernel-cache";
const HEAD_BYTES = 65536;
const KERNEL_HEAD_BYTES = 8;

interface BlobLike {
  readonly size: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

function readMeta(): DistroCacheMeta | null {
  try {
    return parseDistroCacheMeta(localStorage.getItem(DISTRO_CACHE_META_KEY));
  } catch {
    return null;
  }
}

function clearMeta(): void {
  try {
    localStorage.removeItem(DISTRO_CACHE_META_KEY);
  } catch {}
}

function readKernelMeta(): KernelCacheMeta | null {
  try {
    return parseKernelCacheMeta(localStorage.getItem(KERNEL_CACHE_META_KEY));
  } catch {
    return null;
  }
}

function clearKernelMeta(): void {
  try {
    localStorage.removeItem(KERNEL_CACHE_META_KEY);
  } catch {}
}

async function openCacheDir(dirName: string, create: boolean): Promise<FileSystemDirectoryHandle | null> {
  if (typeof navigator === "undefined" || typeof navigator.storage?.getDirectory !== "function") return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(dirName, { create });
  } catch (err) {
    if (!create && (err as DOMException | undefined)?.name === "NotFoundError") return null;
    throw err;
  }
}

function validateHead(head: Uint8Array): void {
  const info = probeDistro(head);
  if (!info || info.fs !== "erofs" || info.label !== "kwroot") {
    throw new Error("image is not a kwroot erofs image");
  }
}

function validateKernelHead(head: Uint8Array): void {
  if (
    head.byteLength < KERNEL_HEAD_BYTES ||
    head[0] !== 0x00 ||
    head[1] !== 0x61 ||
    head[2] !== 0x73 ||
    head[3] !== 0x6d ||
    head[4] !== 0x01 ||
    head[5] !== 0x00 ||
    head[6] !== 0x00 ||
    head[7] !== 0x00
  ) {
    throw new Error("kernel is not a wasm module");
  }
}

async function isValidImage(source: BlobLike, size: number): Promise<boolean> {
  if (size < HEAD_BYTES || size % 512 !== 0) return false;
  const head = new Uint8Array(await source.slice(0, HEAD_BYTES).arrayBuffer());
  const info = probeDistro(head);
  return info?.fs === "erofs" && info.label === "kwroot";
}

async function listFiles(dir: FileSystemDirectoryHandle): Promise<string[]> {
  const keys = (dir as unknown as { keys(): AsyncIterable<string> }).keys();
  const names: string[] = [];
  for await (const name of keys) names.push(name);
  return names;
}

async function withCacheLock<T>(lockName: string, task: () => Promise<T>, wait: boolean): Promise<T | undefined> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) return task();
  if (wait) return locks.request(lockName, task);
  let ran = false;
  let result: T | undefined;
  await locks.request(lockName, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    ran = true;
    result = await task();
  });
  return ran ? result : undefined;
}

async function removeOtherFiles(dir: FileSystemDirectoryHandle, keep: string): Promise<void> {
  for (const name of await listFiles(dir)) {
    if (name !== keep) await dir.removeEntry(name).catch(() => {});
  }
}

async function cleanupStaleFiles(
  dir: FileSystemDirectoryHandle,
  lockName: string,
  keep: string,
  currentFileName: () => string | null,
): Promise<void> {
  await withCacheLock(lockName, async () => {
    if (currentFileName() !== keep) return;
    await removeOtherFiles(dir, keep);
  }, false);
}

export async function openCachedDistro(): Promise<{ disk: BlockDevice; file: File; meta: DistroCacheMeta } | null> {
  const meta = readMeta();
  if (!meta) return null;
  try {
    const dir = await openCacheDir(CACHE_DIR, false);
    if (!dir) {
      clearMeta();
      return null;
    }
    const handle = await dir.getFileHandle(meta.fileName);
    const file = await handle.getFile();
    if (file.size !== meta.size || !(await isValidImage(file, file.size))) {
      await invalidateDistroCache();
      return null;
    }
    void cleanupStaleFiles(dir, CACHE_LOCK, meta.fileName, () => readMeta()?.fileName ?? null).catch(() => {});
    return { disk: new CachedDistroBlockDevice(file), file, meta };
  } catch (err) {
    console.warn("[webterm] cached distro image is unusable, falling back to network:", err);
    await invalidateDistroCache().catch(() => {});
    return null;
  }
}

export async function invalidateDistroCache(): Promise<void> {
  const meta = readMeta();
  clearMeta();
  if (!meta) return;
  const dir = await openCacheDir(CACHE_DIR, false).catch(() => null);
  if (dir) await dir.removeEntry(meta.fileName).catch(() => {});
}

export async function openCachedKernel(): Promise<{ bytes: Uint8Array; meta: KernelCacheMeta } | null> {
  const meta = readKernelMeta();
  if (!meta) return null;
  try {
    const dir = await openCacheDir(KERNEL_CACHE_DIR, false);
    if (!dir) {
      clearKernelMeta();
      return null;
    }
    const handle = await dir.getFileHandle(meta.fileName);
    const file = await handle.getFile();
    if (file.size !== meta.size) {
      await invalidateKernelCache();
      return null;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      validateKernelHead(bytes);
    } catch {
      await invalidateKernelCache();
      return null;
    }
    void cleanupStaleFiles(dir, KERNEL_CACHE_LOCK, meta.fileName, () => readKernelMeta()?.fileName ?? null).catch(() => {});
    return { bytes, meta };
  } catch (err) {
    console.warn("[webterm] cached kernel is unusable, falling back to bundled kernel:", err);
    await invalidateKernelCache().catch(() => {});
    return null;
  }
}

export async function invalidateKernelCache(): Promise<void> {
  const meta = readKernelMeta();
  clearKernelMeta();
  if (!meta) return;
  const dir = await openCacheDir(KERNEL_CACHE_DIR, false).catch(() => null);
  if (dir) await dir.removeEntry(meta.fileName).catch(() => {});
}

async function downloadCachedFile(options: {
  dirName: string;
  fileName: string;
  url: string;
  what: string;
  headBytes: number;
  validateHead: (head: Uint8Array) => void;
  validateSize: (total: number) => void;
  saveMeta: (fileName: string, size: number) => void;
}): Promise<void> {
  const { dirName, fileName, url, what, headBytes, validateHead, validateSize, saveMeta } = options;
  const dir = await openCacheDir(dirName, true);
  if (!dir) return;
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`failed to download ${what} (${response.status})`);
  if (!response.body) throw new Error(`failed to download ${what}: empty response body`);
  const contentLength = response.headers.get("content-length");
  const expectedSize = contentLength ? Number(contentLength) : null;
  let writable: FileSystemWritableFileStream | undefined;
  let reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>> | undefined;
  let total = 0;
  let head = new Uint8Array(0);
  try {
    const handle = await dir.getFileHandle(fileName, { create: true });
    writable = await handle.createWritable();
    reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      if (head.byteLength < headBytes) {
        const need = Math.min(headBytes - head.byteLength, value.byteLength);
        const next = new Uint8Array(head.byteLength + need);
        next.set(head);
        next.set(value.subarray(0, need), head.byteLength);
        head = next;
        if (head.byteLength === headBytes) validateHead(head);
      }
      await writable.write(value);
      total += value.byteLength;
    }
    if (head.byteLength < headBytes) throw new Error(`${what} is too small`);
    validateHead(head);
    validateSize(total);
    if (expectedSize !== null && Number.isFinite(expectedSize) && expectedSize !== total) {
      throw new Error(`${what} size mismatch (expected ${expectedSize}, got ${total})`);
    }
    await writable.close();
    const file = await handle.getFile();
    if (file.size !== total) {
      throw new Error(`saved ${what} size mismatch (expected ${total}, got ${file.size})`);
    }
    saveMeta(fileName, total);
    await removeOtherFiles(dir, fileName).catch(() => {});
  } catch (err) {
    await reader?.cancel().catch(() => {});
    await writable?.abort().catch(() => {});
    await dir.removeEntry(fileName).catch(() => {});
    throw err;
  }
}

async function downloadDistroImage(latest: { tag: string; url: string }): Promise<void> {
  const fileName = makeDistroFileName(crypto.randomUUID().replace(/-/g, ""));
  await downloadCachedFile({
    dirName: CACHE_DIR,
    fileName,
    url: latest.url,
    what: "distro image",
    headBytes: HEAD_BYTES,
    validateHead,
    validateSize: (total) => {
      if (total % 512 !== 0) throw new Error("distro image size is not aligned to 512 bytes");
    },
    saveMeta: (savedName, total) => {
      const meta: DistroCacheMeta = {
        version: DISTRO_CACHE_VERSION,
        tag: latest.tag,
        url: latest.url,
        fileName: savedName,
        size: total,
        updatedAt: Date.now(),
      };
      localStorage.setItem(DISTRO_CACHE_META_KEY, JSON.stringify(meta));
    },
  });
}

async function downloadKernelImage(latest: { tag: string; url: string }): Promise<void> {
  const fileName = makeKernelFileName(crypto.randomUUID().replace(/-/g, ""));
  await downloadCachedFile({
    dirName: KERNEL_CACHE_DIR,
    fileName,
    url: latest.url,
    what: "kernel",
    headBytes: KERNEL_HEAD_BYTES,
    validateHead: validateKernelHead,
    validateSize: () => {},
    saveMeta: (savedName, total) => {
      const meta: KernelCacheMeta = {
        version: KERNEL_CACHE_VERSION,
        tag: latest.tag,
        url: latest.url,
        fileName: savedName,
        size: total,
        updatedAt: Date.now(),
      };
      localStorage.setItem(KERNEL_CACHE_META_KEY, JSON.stringify(meta));
    },
  });
}

export async function refreshDistroCache(
  resolveLatest: () => Promise<{ tag: string; url: string }>,
  knownLatest?: { tag: string; url: string },
): Promise<void> {
  await withCacheLock(CACHE_LOCK, async () => {
    const latest = knownLatest ?? (await resolveLatest());
    const meta = readMeta();
    // shortcut: update only when the release tag changes; asset changes under the same tag are ignored
    if (meta && !shouldUpdateDistroCache(meta.tag, latest.tag)) return;
    await downloadDistroImage(latest);
  }, true);
}

export async function refreshKernelCache(
  resolveLatest: () => Promise<{ tag: string; url: string }>,
  knownLatest?: { tag: string; url: string },
): Promise<void> {
  await withCacheLock(KERNEL_CACHE_LOCK, async () => {
    const latest = knownLatest ?? (await resolveLatest());
    const meta = readKernelMeta();
    // shortcut: update only when the release tag changes; asset changes under the same tag are ignored
    if (meta && !shouldUpdateKernelCache(meta.tag, latest.tag)) return;
    await downloadKernelImage(latest);
  }, true);
}
