import type { Fs, FsAttr, FsDirEntry, FsFile, FsOpenFlags, FsSetAttr } from "unkernel";

const FILE_MODE = 0o644;
const DIR_MODE = 0o755;
const OWNER = 1000;

interface HostWritable {
  write(chunk: { type: "write"; position: number; data: Uint8Array }): Promise<void>;
  truncate(size: number): Promise<void>;
  close(): Promise<void>;
}

interface HostHandleExtras {
  move?: (destination: FileSystemDirectoryHandle, name?: string) => Promise<void>;
}

export function fsError(code: string, message?: string): Error & { code: string } {
  return Object.assign(new Error(message ?? code), { code });
}

function errorName(err: unknown): string {
  const name = (err as { name?: unknown } | null)?.name;
  return typeof name === "string" ? name : "";
}

function errorCode(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "";
}

function mapError(err: unknown, fallback = "EIO"): Error {
  if (err && typeof err === "object") {
    const code = errorCode(err);
    if (/^E[A-Z0-9]+$/.test(code)) return err as Error;
    const message = (err as { message?: unknown }).message;
    switch (errorName(err)) {
      case "NotFoundError":
        return fsError("ENOENT", typeof message === "string" ? message : undefined);
      case "NotAllowedError":
      case "SecurityError":
        return fsError("EACCES", typeof message === "string" ? message : undefined);
      case "TypeMismatchError":
        return fsError(fallback, typeof message === "string" ? message : undefined);
      case "InvalidModificationError":
        return fsError(fallback === "EIO" ? "ENOTEMPTY" : fallback, typeof message === "string" ? message : undefined);
      case "NoModificationAllowedError":
        return fsError("EBUSY", typeof message === "string" ? message : undefined);
      case "QuotaExceededError":
        return fsError("ENOSPC", typeof message === "string" ? message : undefined);
    }
    if (err instanceof Error) return err;
  }
  return fsError(fallback, String(err));
}

function isMissing(err: unknown): boolean {
  return errorName(err) === "NotFoundError" || errorCode(err) === "ENOENT";
}

function isWrongKind(err: unknown): boolean {
  const name = errorName(err);
  const code = errorCode(err);
  return name === "TypeMismatchError" || name === "NotFoundError" || code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR";
}

function splitPath(path: string): string[] {
  if (typeof path !== "string" || !path.startsWith("/")) throw fsError("EINVAL", `invalid path: ${path}`);
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === ".." || part.includes("\0")) throw fsError("EINVAL", `invalid path: ${path}`);
    parts.push(part);
  }
  return parts;
}

type Lookup = { kind: "dir"; handle: FileSystemDirectoryHandle } | { kind: "file"; handle: FileSystemFileHandle };

async function resolveDir(root: FileSystemDirectoryHandle, parts: readonly string[]): Promise<FileSystemDirectoryHandle> {
  let dir = root;
  for (const name of parts) {
    try {
      dir = await dir.getDirectoryHandle(name);
    } catch (err) {
      throw mapError(err, "ENOTDIR");
    }
  }
  return dir;
}

async function lookup(root: FileSystemDirectoryHandle, parts: readonly string[]): Promise<Lookup | null> {
  if (!parts.length) return { kind: "dir", handle: root };
  const parent = await resolveDir(root, parts.slice(0, -1));
  const name = parts[parts.length - 1]!;
  try {
    return { kind: "dir", handle: await parent.getDirectoryHandle(name) };
  } catch (err) {
    if (!isWrongKind(err)) throw mapError(err, "ENOENT");
  }
  try {
    return { kind: "file", handle: await parent.getFileHandle(name) };
  } catch (err) {
    if (isMissing(err)) return null;
    throw mapError(err, "ENOENT");
  }
}

function dirEntries(dir: FileSystemDirectoryHandle): AsyncIterable<[string, FileSystemHandle]> {
  return (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries();
}

async function fileAttr(handle: FileSystemFileHandle): Promise<FsAttr> {
  const file = await handle.getFile();
  const time = file.lastModified || undefined;
  return {
    type: "file",
    mode: FILE_MODE,
    size: file.size,
    uid: OWNER,
    gid: OWNER,
    atimeMs: time,
    mtimeMs: time,
    ctimeMs: time,
  };
}

function openHostFile(handle: FileSystemFileHandle, flags: FsOpenFlags, initialSize: number, readOnly: boolean): FsFile {
  if (flags.write && readOnly) throw fsError("EROFS");
  let stream: HostWritable | null = null;
  let truncatePending = flags.write && flags.truncate;
  let size = truncatePending ? 0 : initialSize;
  let closed = false;

  const ensureOpen = (): void => {
    if (closed) throw fsError("EBADF");
  };

  const ensureStream = async (): Promise<HostWritable> => {
    if (!stream) {
      let writable: FileSystemWritableFileStream;
      try {
        writable = await handle.createWritable({ keepExistingData: !truncatePending });
      } catch (err) {
        throw mapError(err, "EACCES");
      }
      stream = writable as unknown as HostWritable;
      truncatePending = false;
    }
    return stream;
  };

  const flush = async (): Promise<void> => {
    if (!stream) {
      if (!truncatePending) return;
      await ensureStream();
    }
    const current = stream;
    stream = null;
    try {
      await current!.close();
    } catch (err) {
      throw mapError(err);
    }
  };

  return {
    async read(offset, length) {
      ensureOpen();
      if (offset < 0 || length < 0) throw fsError("EINVAL");
      if (!length) return new Uint8Array(0);
      if (stream) await flush();
      let file: File;
      try {
        file = await handle.getFile();
      } catch (err) {
        throw mapError(err);
      }
      const buf = await file.slice(offset, offset + length).arrayBuffer();
      return new Uint8Array(buf);
    },
    async write(offset, data) {
      ensureOpen();
      if (!flags.write) throw fsError("EACCES");
      if (readOnly) throw fsError("EROFS");
      if (offset < 0) throw fsError("EINVAL");
      if (!data.length) return 0;
      const writable = await ensureStream();
      try {
        await writable.write({ type: "write", position: offset, data });
      } catch (err) {
        throw mapError(err);
      }
      size = Math.max(size, offset + data.length);
      return data.length;
    },
    async getattr() {
      ensureOpen();
      if (stream || truncatePending) {
        return { type: "file", mode: FILE_MODE, size, uid: OWNER, gid: OWNER };
      }
      try {
        const attr = await fileAttr(handle);
        size = attr.size ?? size;
        return attr;
      } catch (err) {
        throw mapError(err);
      }
    },
    async setattr(attr: FsSetAttr) {
      ensureOpen();
      if (readOnly) throw fsError("EROFS");
      if (attr.size === undefined) return;
      if (attr.size < 0) throw fsError("EINVAL");
      if (!flags.write) throw fsError("EACCES");
      const writable = await ensureStream();
      try {
        await writable.truncate(attr.size);
      } catch (err) {
        throw mapError(err);
      }
      size = attr.size;
    },
    async fsync() {
      ensureOpen();
      await flush();
    },
    async close() {
      if (closed) return;
      await flush();
      closed = true;
    },
  };
}

export function createHostFs(root: FileSystemDirectoryHandle, options: { readOnly?: boolean } = {}): Fs {
  const readOnly = !!options.readOnly;

  const requireWritable = (): void => {
    if (readOnly) throw fsError("EROFS", "read-only mount");
  };

  return {
    async getattr(path) {
      const parts = splitPath(path);
      if (!parts.length) return { type: "dir", mode: DIR_MODE, uid: OWNER, gid: OWNER, nlink: 2 };
      const entry = await lookup(root, parts);
      if (!entry) throw fsError("ENOENT", path);
      if (entry.kind === "dir") return { type: "dir", mode: DIR_MODE, uid: OWNER, gid: OWNER, nlink: 2 };
      try {
        return await fileAttr(entry.handle);
      } catch (err) {
        throw mapError(err);
      }
    },

    async readdir(path) {
      const entry = await lookup(root, splitPath(path));
      if (!entry) throw fsError("ENOENT", path);
      if (entry.kind === "file") throw fsError("ENOTDIR", path);
      const result: FsDirEntry[] = [];
      try {
        for await (const [name, handle] of dirEntries(entry.handle)) {
          result.push({ name, type: handle.kind === "directory" ? "dir" : "file" });
        }
      } catch (err) {
        throw mapError(err);
      }
      return result;
    },

    async open(path, flags) {
      const entry = await lookup(root, splitPath(path));
      if (!entry) throw fsError("ENOENT", path);
      if (entry.kind === "dir") throw fsError("EISDIR", path);
      let file: File;
      try {
        file = await entry.handle.getFile();
      } catch (err) {
        throw mapError(err);
      }
      return openHostFile(entry.handle, flags, file.size, readOnly);
    },

    async create(path) {
      requireWritable();
      const parts = splitPath(path);
      if (!parts.length) throw fsError("EEXIST", path);
      if (await lookup(root, parts)) throw fsError("EEXIST", path);
      const parent = await resolveDir(root, parts.slice(0, -1));
      let handle: FileSystemFileHandle;
      try {
        handle = await parent.getFileHandle(parts[parts.length - 1]!, { create: true });
      } catch (err) {
        throw mapError(err, "EACCES");
      }
      return openHostFile(handle, { read: true, write: true, truncate: true, append: false }, 0, readOnly);
    },

    async mkdir(path) {
      requireWritable();
      const parts = splitPath(path);
      if (!parts.length) throw fsError("EEXIST", path);
      if (await lookup(root, parts)) throw fsError("EEXIST", path);
      const parent = await resolveDir(root, parts.slice(0, -1));
      try {
        await parent.getDirectoryHandle(parts[parts.length - 1]!, { create: true });
      } catch (err) {
        throw mapError(err, "EACCES");
      }
    },

    async remove(path, dir) {
      requireWritable();
      const parts = splitPath(path);
      if (!parts.length) throw fsError("EINVAL", path);
      const entry = await lookup(root, parts);
      if (!entry) throw fsError("ENOENT", path);
      if (dir && entry.kind !== "dir") throw fsError("ENOTDIR", path);
      if (!dir && entry.kind === "dir") throw fsError("EISDIR", path);
      const parent = await resolveDir(root, parts.slice(0, -1));
      try {
        await parent.removeEntry(parts[parts.length - 1]!, { recursive: false });
      } catch (err) {
        throw mapError(err, dir ? "ENOTEMPTY" : "EACCES");
      }
    },

    async rename(from, to) {
      requireWritable();
      const fromParts = splitPath(from);
      const toParts = splitPath(to);
      if (!fromParts.length || !toParts.length) throw fsError("EINVAL");
      if (from === to) return;
      const entry = await lookup(root, fromParts);
      if (!entry) throw fsError("ENOENT", from);
      const target = await lookup(root, toParts);
      if (target) {
        if (entry.kind === "dir" && target.kind !== "dir") throw fsError("ENOTDIR", to);
        if (entry.kind === "file" && target.kind === "dir") throw fsError("EISDIR", to);
      }
      const move = (entry.handle as unknown as HostHandleExtras).move;
      if (typeof move !== "function") throw fsError("EOPNOTSUPP", "rename is not supported in this browser");
      const toParent = await resolveDir(root, toParts.slice(0, -1));
      try {
        await move.call(entry.handle, toParent, toParts[toParts.length - 1]);
      } catch (err) {
        throw mapError(err, "EACCES");
      }
    },

    async setattr(path, attr) {
      requireWritable();
      const parts = splitPath(path);
      if (!parts.length) {
        if (attr.size !== undefined) throw fsError("EISDIR", path);
        return;
      }
      const entry = await lookup(root, parts);
      if (!entry) throw fsError("ENOENT", path);
      if (attr.size === undefined) return;
      if (entry.kind !== "file") throw fsError("EISDIR", path);
      if (attr.size < 0) throw fsError("EINVAL");
      try {
        const writable = (await entry.handle.createWritable({ keepExistingData: true })) as unknown as HostWritable;
        await writable.truncate(attr.size);
        await writable.close();
      } catch (err) {
        throw mapError(err, "EACCES");
      }
    },
  };
}
