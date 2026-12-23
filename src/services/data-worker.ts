import { clearMovedDataDisk, importDataDisk, migrateDataDisk } from "unkernel";

export type DataJob =
  | { op: "migrate" }
  | { op: "import"; bytes: Uint8Array }
  | { op: "clear-moved" };

export type DataJobMessage =
  | { t: "progress"; done: number; total: number }
  | { t: "done"; value: unknown }
  | { t: "error"; name: string; message: string };

const scope = globalThis as unknown as {
  postMessage(msg: DataJobMessage): void;
  addEventListener(type: "message", fn: (e: MessageEvent<DataJob>) => void): void;
};

async function run(job: DataJob): Promise<unknown> {
  const onProgress = (done: number, total: number) => scope.postMessage({ t: "progress", done, total });
  if (job.op === "migrate") {
    return migrateDataDisk({ onProgress: ({ done, total }) => onProgress(done, total) });
  }
  if (job.op === "clear-moved") {
    return clearMovedDataDisk({
      batch: 16384,
      pauseMs: 0,
      onProgress: (removed) => onProgress(removed, 0),
    });
  }
  return importDataDisk(job.bytes, { backend: "opfs" });
}

scope.addEventListener("message", (e) => {
  run(e.data).then(
    (value) => scope.postMessage({ t: "done", value }),
    (err: unknown) => {
      const x = err as Error | undefined;
      scope.postMessage({ t: "error", name: x?.name ?? "Error", message: x?.message ?? String(err) });
    },
  );
});
