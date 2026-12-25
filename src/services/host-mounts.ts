import type { HostCommandContext, Mount } from "unkernel";
import { errorText } from "../domain/format";
import { defaultMountTarget, hasTargetConflict, normalizeMountTarget, type HostMountConfig } from "../domain/host-mounts";
import { t } from "../domain/i18n";
import { createHostFs } from "./host-fs";
import type { KernelSession } from "./kernel";

const DB_NAME = "webterm-host-mounts";
const STORE = "mounts";

type PermissionMode = "read" | "readwrite";

interface HostDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor: { mode: PermissionMode }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: PermissionMode }) => Promise<PermissionState>;
}

interface PickerWindow extends Window {
  showDirectoryPicker?: (options?: { mode?: PermissionMode }) => Promise<FileSystemDirectoryHandle>;
}

export interface HostMountRecord extends HostMountConfig {
  handle: FileSystemDirectoryHandle;
}

export type HostMountStatus = "mounted" | "unmounted" | "needs-permission" | "pending" | "error";

export interface HostMountView extends HostMountConfig {
  status: HostMountStatus;
  message?: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("failed to open host mount store"));
    };
  });
  return dbPromise;
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("host mount transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("host mount transaction aborted"));
  });
}

async function loadRecords(): Promise<HostMountRecord[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readonly");
  const request = tx.objectStore(STORE).getAll();
  const done = transactionDone(tx);
  const result = await new Promise<unknown[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as unknown[]);
    request.onerror = () => reject(request.error ?? new Error("failed to load host mounts"));
  });
  await done;
  return result as HostMountRecord[];
}

async function saveRecord(record: HostMountRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(record);
  await transactionDone(tx);
}

async function deleteRecord(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(id);
  await transactionDone(tx);
}

function isAbort(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name === "AbortError";
}

export class HostMountService {
  private session: KernelSession | null = null;
  private readonly records = new Map<string, HostMountRecord>();
  private readonly mounts = new Map<string, Mount>();
  private readonly statuses = new Map<string, { status: HostMountStatus; message?: string }>();
  private readonly listeners = new Set<() => void>();
  private loadPromise: Promise<void> | null = null;

  get supported(): boolean {
    return typeof window !== "undefined" && typeof (window as PickerWindow).showDirectoryPicker === "function";
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loadPromise) {
      this.loadPromise = this.load().catch((err) => {
        this.loadPromise = null;
        console.warn("[webterm] failed to load host mounts:", err);
      });
    }
    return this.loadPromise;
  }

  private async load(): Promise<void> {
    const records = await loadRecords();
    this.records.clear();
    for (const raw of records) {
      if (!raw || typeof raw.id !== "string" || !raw.handle) continue;
      const target = normalizeMountTarget(raw.target);
      if (!target) continue;
      const record: HostMountRecord = {
        id: raw.id,
        name: typeof raw.name === "string" && raw.name ? raw.name : "host",
        target,
        readOnly: !!raw.readOnly,
        handle: raw.handle,
      };
      this.records.set(record.id, record);
    }
    for (const record of this.records.values()) {
      const permission = await this.queryPermission(record);
      if (permission === "granted") {
        this.statuses.set(record.id, { status: this.session ? "unmounted" : "pending" });
      } else {
        this.statuses.set(record.id, { status: "needs-permission", message: t("hostMounts.needsPermission") });
      }
    }
  }

  private permissionMode(record: HostMountRecord): PermissionMode {
    return record.readOnly ? "read" : "readwrite";
  }

  private async queryPermission(record: HostMountRecord): Promise<PermissionState> {
    const handle = record.handle as HostDirectoryHandle;
    if (typeof handle.queryPermission !== "function") return "granted";
    try {
      return await handle.queryPermission({ mode: this.permissionMode(record) });
    } catch {
      return "prompt";
    }
  }

  private async requestPermission(record: HostMountRecord): Promise<PermissionState> {
    const handle = record.handle as HostDirectoryHandle;
    if (typeof handle.requestPermission !== "function") return "granted";
    try {
      return await handle.requestPermission({ mode: this.permissionMode(record) });
    } catch {
      return "denied";
    }
  }

  private syncMountState(): void {
    for (const [id, mount] of this.mounts) {
      if (mount.mounted) continue;
      this.mounts.delete(id);
      if (this.statuses.get(id)?.status === "mounted") {
        this.statuses.set(id, { status: this.session ? "unmounted" : "pending" });
      }
    }
  }

  private setStatus(id: string, status: HostMountStatus, message?: string): void {
    this.statuses.set(id, message ? { status, message } : { status });
    this.notify();
  }

  private snapshot(record: HostMountRecord): HostMountView {
    this.syncMountState();
    const state = this.statuses.get(record.id) ?? { status: this.session ? "unmounted" : "pending" };
    return {
      id: record.id,
      name: record.name,
      target: record.target,
      readOnly: record.readOnly,
      status: state.status,
      ...(state.message ? { message: state.message } : {}),
    };
  }

  async list(): Promise<HostMountView[]> {
    await this.ensureLoaded();
    const records = [...this.records.values()].sort((a, b) => a.target.localeCompare(b.target));
    return records.map((record) => this.snapshot(record));
  }

  async add(targetInput: string, readOnly: boolean): Promise<HostMountView | null> {
    const trimmed = targetInput.trim();
    let explicitTarget: string | null = null;
    if (trimmed) {
      explicitTarget = normalizeMountTarget(trimmed);
      if (!explicitTarget) throw new Error(t("hostMounts.invalidTarget"));
    }
    const picker = (window as PickerWindow).showDirectoryPicker;
    if (typeof picker !== "function") throw new Error(t("hostMounts.notSupported"));
    let handle: FileSystemDirectoryHandle | null;
    try {
      handle = await picker.call(window, { mode: readOnly ? "read" : "readwrite" });
    } catch (err) {
      if (isAbort(err)) return null;
      throw err;
    }
    if (!handle) return null;
    await this.ensureLoaded();
    const target = explicitTarget ?? defaultMountTarget(handle.name || "host");
    const record: HostMountRecord = {
      id: crypto.randomUUID(),
      name: handle.name || "host",
      target,
      readOnly,
      handle,
    };
    if (hasTargetConflict([...this.records.values()], record.id, target)) {
      throw new Error(t("hostMounts.targetExists", { target }));
    }
    await saveRecord(record);
    this.records.set(record.id, record);
    this.statuses.set(record.id, {
      status: this.session ? "unmounted" : "pending",
    });
    this.notify();
    if (this.session) return this.mount(record.id);
    return this.snapshot(record);
  }

  async authorize(id: string): Promise<HostMountView> {
    await this.ensureLoaded();
    const record = this.records.get(id);
    if (!record) throw new Error(t("kwmount.notFound", { target: id }));
    const permission = await this.requestPermission(record);
    if (permission !== "granted") {
      this.setStatus(id, "needs-permission", t("hostMounts.permissionDenied"));
      return this.snapshot(record);
    }
    this.setStatus(id, this.session ? "unmounted" : "pending");
    if (this.session) return this.mount(id);
    return this.snapshot(record);
  }

  async mount(id: string): Promise<HostMountView> {
    await this.ensureLoaded();
    const record = this.records.get(id);
    if (!record) throw new Error(t("kwmount.notFound", { target: id }));
    this.syncMountState();
    if (this.mounts.get(id)?.mounted) {
      this.setStatus(id, "mounted");
      return this.snapshot(record);
    }
    if (!this.session) {
      this.setStatus(id, "pending");
      return this.snapshot(record);
    }
    const permission = await this.queryPermission(record);
    if (permission !== "granted") {
      this.setStatus(id, "needs-permission", t("hostMounts.needsPermission"));
      return this.snapshot(record);
    }
    try {
      const res = await this.session.exec("mkdir", ["-p", record.target], { user: "root" });
      if (res.exitCode !== 0) throw new Error(res.stderr.trim() || `mkdir exited ${res.exitCode}`);
      const mount = await this.session.mount(record.target, createHostFs(record.handle, { readOnly: record.readOnly }), {
        readOnly: record.readOnly,
      });
      this.mounts.set(id, mount);
      this.setStatus(id, "mounted");
    } catch (err) {
      this.setStatus(id, "error", errorText(err));
    }
    return this.snapshot(record);
  }

  async unmount(id: string): Promise<HostMountView> {
    await this.ensureLoaded();
    const record = this.records.get(id);
    if (!record) throw new Error(t("kwmount.notFound", { target: id }));
    this.syncMountState();
    const mount = this.mounts.get(id);
    if (!mount) {
      this.setStatus(id, this.session ? "unmounted" : "pending");
      return this.snapshot(record);
    }
    try {
      await mount.unmount();
      this.mounts.delete(id);
      this.setStatus(id, this.session ? "unmounted" : "pending");
    } catch (err) {
      this.setStatus(id, "mounted", errorText(err));
    }
    return this.snapshot(record);
  }

  async remove(id: string): Promise<void> {
    await this.ensureLoaded();
    const record = this.records.get(id);
    if (!record) return;
    this.syncMountState();
    if (this.mounts.has(id)) {
      const view = await this.unmount(id);
      if (this.mounts.has(id) || view.status === "mounted") {
        throw new Error(t("hostMounts.busy", { target: record.target }));
      }
    }
    await deleteRecord(id);
    this.records.delete(id);
    this.statuses.delete(id);
    this.notify();
  }

  async attach(session: KernelSession): Promise<void> {
    this.session = session;
    await this.ensureLoaded();
    try {
      await session.addCommand("kwmount", (ctx) => this.runCommand(ctx));
    } catch (err) {
      console.warn("[webterm] failed to register kwmount command:", err);
    }
    void session.exited.then(() => {
      if (this.session !== session) return;
      this.mounts.clear();
      for (const [id, state] of this.statuses) {
        if (state.status === "mounted") this.statuses.set(id, { status: "unmounted" });
      }
      this.notify();
    });
    for (const id of [...this.records.keys()]) {
      await this.mount(id);
    }
  }

  private statusLabel(status: HostMountStatus): string {
    switch (status) {
      case "mounted":
        return t("hostMounts.statusMounted");
      case "unmounted":
        return t("hostMounts.statusUnmounted");
      case "needs-permission":
        return t("hostMounts.statusNeedsPermission");
      case "pending":
        return t("hostMounts.statusPending");
      default:
        return t("hostMounts.statusError");
    }
  }

  private async runCommand(ctx: HostCommandContext): Promise<string> {
    const args = ctx.args;
    const cmd = args[0] ?? "list";
    if (cmd === "help" || cmd === "--help" || cmd === "-h") return `${t("kwmount.usage")}\n`;
    if (cmd === "list" && args.length <= 1) {
      const entries = await this.list();
      if (!entries.length) return `${t("kwmount.empty")}\n`;
      const lines = [t("kwmount.header")];
      for (const entry of entries) {
        const message = entry.message ? `\t${entry.message}` : "";
        lines.push(
          `${entry.target}\t${entry.readOnly ? "ro" : "rw"}\t${this.statusLabel(entry.status)}\t${entry.name}${message}`,
        );
      }
      return `${lines.join("\n")}\n`;
    }
    if (cmd === "mount" && args.length === 2) {
      const arg = args[1]!;
      const normalized = normalizeMountTarget(arg);
      const entries = await this.list();
      const entry = entries.find((item) => (normalized && item.target === normalized) || item.name === arg);
      if (!entry) throw new Error(t("kwmount.notFound", { target: arg }));
      const view = await this.mount(entry.id);
      if (view.status !== "mounted") throw new Error(view.message || this.statusLabel(view.status));
      return `${t("kwmount.mountOk", { target: view.target })}\n`;
    }
    if (cmd === "unmount" && args.length === 2) {
      const arg = args[1]!;
      const normalized = normalizeMountTarget(arg);
      const entries = await this.list();
      const entry = entries.find((item) => (normalized && item.target === normalized) || item.name === arg);
      if (!entry) throw new Error(t("kwmount.notFound", { target: arg }));
      const view = await this.unmount(entry.id);
      if (view.status === "mounted") throw new Error(view.message || this.statusLabel(view.status));
      return `${t("kwmount.unmountOk", { target: view.target })}\n`;
    }
    if (cmd === "add") throw new Error(t("kwmount.addUnsupported"));
    throw new Error(t("kwmount.usage"));
  }
}
