import type { BlockDevice } from "unkernel";

export const DISTRO_CACHE_META_KEY = "distro-cache.v1";
export const DISTRO_CACHE_VERSION = 1;
export const KERNEL_CACHE_META_KEY = "kernel-cache.v1";
export const KERNEL_CACHE_VERSION = 1;

const FILE_NAME_RE = /^alpine-[a-f0-9]{32}\.erofs$/;
const KERNEL_FILE_NAME_RE = /^unkernel-[a-f0-9]{32}\.wasm$/;

export interface DistroCacheMeta {
  version: typeof DISTRO_CACHE_VERSION;
  tag: string;
  url: string;
  fileName: string;
  size: number;
  updatedAt: number;
}

export interface KernelCacheMeta {
  version: typeof KERNEL_CACHE_VERSION;
  tag: string;
  url: string;
  fileName: string;
  size: number;
  updatedAt: number;
}

interface BlobLike {
  readonly size: number;
  slice(start?: number, end?: number): { arrayBuffer(): Promise<ArrayBuffer> };
}

export class CachedDistroBlockDevice implements BlockDevice {
  readonly readOnly = true;
  readonly flags = 1;
  readonly size: number;
  private readonly source: BlobLike;

  constructor(source: BlobLike) {
    this.source = source;
    this.size = source.size;
  }

  async read(off: number, views: Uint8Array[]): Promise<void> {
    const len = views.reduce((sum, view) => sum + view.byteLength, 0);
    if (off < 0 || off + len > this.size) throw new Error("cached distro read out of range");
    if (len === 0) return;
    const data = new Uint8Array(await this.source.slice(off, off + len).arrayBuffer());
    if (data.byteLength !== len) throw new Error("cached distro image is truncated");
    let pos = 0;
    for (const view of views) {
      view.set(data.subarray(pos, pos + view.byteLength));
      pos += view.byteLength;
    }
  }

  write(): never {
    throw new Error("the distro image is read-only");
  }
}

export function makeDistroFileName(generation: string): string {
  return `alpine-${generation}.erofs`;
}

export function makeKernelFileName(generation: string): string {
  return `unkernel-${generation}.wasm`;
}

export function parseDistroCacheMeta(raw: string | null | undefined): DistroCacheMeta | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const meta = value as Record<string, unknown>;
  if (meta.version !== DISTRO_CACHE_VERSION) return null;
  if (typeof meta.tag !== "string" || !meta.tag) return null;
  if (typeof meta.url !== "string" || !/^https?:\/\//i.test(meta.url)) return null;
  if (typeof meta.fileName !== "string" || !FILE_NAME_RE.test(meta.fileName)) return null;
  if (typeof meta.size !== "number" || !Number.isSafeInteger(meta.size) || meta.size < 65536 || meta.size % 512 !== 0) {
    return null;
  }
  if (typeof meta.updatedAt !== "number" || !Number.isFinite(meta.updatedAt)) return null;
  return {
    version: DISTRO_CACHE_VERSION,
    tag: meta.tag,
    url: meta.url,
    fileName: meta.fileName,
    size: meta.size,
    updatedAt: meta.updatedAt,
  };
}

export function shouldUpdateDistroCache(cachedTag: string | null | undefined, latestTag: string): boolean {
  return cachedTag !== latestTag;
}

export function parseKernelCacheMeta(raw: string | null | undefined): KernelCacheMeta | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const meta = value as Record<string, unknown>;
  if (meta.version !== KERNEL_CACHE_VERSION) return null;
  if (typeof meta.tag !== "string" || !meta.tag) return null;
  if (typeof meta.url !== "string" || !/^https?:\/\//i.test(meta.url)) return null;
  if (typeof meta.fileName !== "string" || !KERNEL_FILE_NAME_RE.test(meta.fileName)) return null;
  if (typeof meta.size !== "number" || !Number.isSafeInteger(meta.size) || meta.size < 8) return null;
  if (typeof meta.updatedAt !== "number" || !Number.isFinite(meta.updatedAt)) return null;
  return {
    version: KERNEL_CACHE_VERSION,
    tag: meta.tag,
    url: meta.url,
    fileName: meta.fileName,
    size: meta.size,
    updatedAt: meta.updatedAt,
  };
}

export function shouldUpdateKernelCache(cachedTag: string | null | undefined, latestTag: string): boolean {
  return cachedTag !== latestTag;
}
