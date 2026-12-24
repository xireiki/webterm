import {
  dataDiskInfo,
  importDataDisk,
  opfsAvailable,
  resetDataDisk,
  type DataDiskBackend,
  type DataDiskInfo,
} from "unkernel";
import { t } from "../domain/i18n";
import type { DataJob, DataJobMessage } from "./data-worker";

export type { DataDiskBackend };

export interface DataJobOptions {
  onProgress?: (done: number, total: number) => void;
}

function runDataJob<T>(job: DataJob, { onProgress }: DataJobOptions = {}): Promise<T> {
  const worker = new Worker(new URL("./data-worker.ts", import.meta.url), {
    type: "module",
    name: "webterm-data",
  });
  return new Promise<T>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<DataJobMessage>) => {
      const m = e.data;
      if (m.t === "progress") onProgress?.(m.done, m.total);
      else if (m.t === "done") resolve(m.value as T);
      else reject(Object.assign(new Error(m.message), { name: m.name }));
    };
    worker.onerror = (e) => reject(new Error(e.message || t("dataDisk.jobFailed")));
    if (job.op === "import") {
      const copy = job.bytes.slice();
      worker.postMessage({ ...job, bytes: copy }, [copy.buffer]);
    } else {
      worker.postMessage(job);
    }
  }).finally(() => worker.terminate());
}

async function opfsSupported(): Promise<boolean> {
  return opfsAvailable();
}

async function diskState(): Promise<{ idb: DataDiskInfo; opfs: DataDiskInfo | null }> {
  if (!(await opfsSupported())) return { idb: await dataDiskInfo({ backend: "idb" }), opfs: null };
  const [idb, opfs] = await Promise.all([
    dataDiskInfo({ backend: "idb" }),
    dataDiskInfo({ backend: "opfs" }),
  ]);
  return { idb, opfs };
}

function clearMovedInBackground(): void {
  void runDataJob({ op: "clear-moved" }).catch((err) => {
    console.warn("[webterm] failed to clear moved data disk blocks:", err);
  });
}

export async function resolveDataDiskBackend(): Promise<DataDiskBackend> {
  return (await opfsSupported()) ? "opfs" : "idb";
}

// OPFS is primary: migrate an existing IndexedDB disk automatically, and keep
// IndexedDB only as the fallback when OPFS is unavailable.
export async function prepareDataDisk(options: DataJobOptions = {}): Promise<DataDiskBackend> {
  const { idb, opfs } = await diskState();
  if (!opfs) return "idb";
  if (opfs.complete) {
    if (idb.fenced && (idb.blocks ?? 0) > 0) clearMovedInBackground();
    return "opfs";
  }
  if (idb.exists && idb.complete && !idb.fenced) {
    try {
      await runDataJob({ op: "migrate" }, options);
    } catch (err) {
      if ((err as Error)?.name === "OpfsUnavailableError") return "idb";
      throw err;
    }
    clearMovedInBackground();
    return "opfs";
  }
  if (idb.fenced && (idb.blocks ?? 0) > 0) clearMovedInBackground();
  return "opfs";
}

export async function importDataDiskToActiveBackend(bytes: Uint8Array): Promise<DataDiskBackend> {
  const backend = await resolveDataDiskBackend();
  if (backend === "opfs") {
    try {
      await runDataJob({ op: "import", bytes });
      await resetDataDisk({ backend: "idb" });
      return "opfs";
    } catch (err) {
      if ((err as Error)?.name !== "OpfsUnavailableError") throw err;
    }
  }
  await importDataDisk(bytes, { backend: "idb" });
  return "idb";
}

export async function resetAllDataDisks(): Promise<void> {
  const errors: unknown[] = [];
  if (await opfsSupported()) {
    try {
      await resetDataDisk({ backend: "opfs" });
    } catch (err) {
      errors.push(err);
    }
  }
  try {
    await resetDataDisk({ backend: "idb" });
  } catch (err) {
    errors.push(err);
  }
  if (errors.length) throw errors[0];
}
