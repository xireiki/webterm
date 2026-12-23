import { probeDistro, type BlockDevice } from "unkernel";
import {
  CachedDistroBlockDevice,
  DISTRO_CACHE_META_KEY,
  DISTRO_CACHE_VERSION,
  makeDistroFileName,
  parseDistroCacheMeta,
  shouldUpdateDistroCache,
  type DistroCacheMeta,
} from "../domain/distro-cache";

const CACHE_DIR = "webterm-distro";
const CACHE_LOCK = "webterm-distro-cache";
const HEAD_BYTES = 65536;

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

async function openCacheDir(create: boolean): Promise<FileSystemDirectoryHandle | null> {
  if (typeof navigator === "undefined" || typeof navigator.storage?.getDirectory !== "function") return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(CACHE_DIR, { create });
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

async function withCacheLock<T>(task: () => Promise<T>, wait: boolean): Promise<T | undefined> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) return task();
  if (wait) return locks.request(CACHE_LOCK, task);
  let ran = false;
  let result: T | undefined;
  await locks.request(CACHE_LOCK, { ifAvailable: true }, async (lock) => {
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

async function cleanupStaleFiles(dir: FileSystemDirectoryHandle, keep: string): Promise<void> {
  await withCacheLock(async () => {
    if (readMeta()?.fileName !== keep) return;
    await removeOtherFiles(dir, keep);
  }, false);
}

export async function openCachedDistro(): Promise<{ disk: BlockDevice; file: File; meta: DistroCacheMeta } | null> {
  const meta = readMeta();
  if (!meta) return null;
  try {
    const dir = await openCacheDir(false);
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
    void cleanupStaleFiles(dir, meta.fileName).catch(() => {});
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
  const dir = await openCacheDir(false).catch(() => null);
  if (dir) await dir.removeEntry(meta.fileName).catch(() => {});
}

async function downloadDistroImage(latest: { tag: string; url: string }): Promise<void> {
  const dir = await openCacheDir(true);
  if (!dir) return;
  const fileName = makeDistroFileName(crypto.randomUUID().replace(/-/g, ""));
  const response = await fetch(latest.url, { cache: "no-store" });
  if (!response.ok) throw new Error(`failed to download distro image (${response.status})`);
  if (!response.body) throw new Error("failed to download distro image: empty response body");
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
      if (head.byteLength < HEAD_BYTES) {
        const need = Math.min(HEAD_BYTES - head.byteLength, value.byteLength);
        const next = new Uint8Array(head.byteLength + need);
        next.set(head);
        next.set(value.subarray(0, need), head.byteLength);
        head = next;
        if (head.byteLength === HEAD_BYTES) validateHead(head);
      }
      await writable.write(value);
      total += value.byteLength;
    }
    if (head.byteLength < HEAD_BYTES) throw new Error("distro image is too small");
    validateHead(head);
    if (total % 512 !== 0) throw new Error("distro image size is not aligned to 512 bytes");
    if (expectedSize !== null && Number.isFinite(expectedSize) && expectedSize !== total) {
      throw new Error(`distro image size mismatch (expected ${expectedSize}, got ${total})`);
    }
    await writable.close();
    const file = await handle.getFile();
    if (file.size !== total) {
      throw new Error(`saved distro image size mismatch (expected ${total}, got ${file.size})`);
    }
    const meta: DistroCacheMeta = {
      version: DISTRO_CACHE_VERSION,
      tag: latest.tag,
      url: latest.url,
      fileName,
      size: total,
      updatedAt: Date.now(),
    };
    localStorage.setItem(DISTRO_CACHE_META_KEY, JSON.stringify(meta));
    await removeOtherFiles(dir, fileName).catch(() => {});
  } catch (err) {
    await reader?.cancel().catch(() => {});
    await writable?.abort().catch(() => {});
    await dir.removeEntry(fileName).catch(() => {});
    throw err;
  }
}

export async function refreshDistroCache(
  resolveLatest: () => Promise<{ tag: string; url: string }>,
  knownLatest?: { tag: string; url: string },
): Promise<void> {
  await withCacheLock(async () => {
    const latest = knownLatest ?? (await resolveLatest());
    const meta = readMeta();
    // shortcut: update only when the release tag changes; asset changes under the same tag are ignored
    if (meta && !shouldUpdateDistroCache(meta.tag, latest.tag)) return;
    await downloadDistroImage(latest);
  }, true);
}
