import { dataDiskInfo, dataDiskStore, encodeKwsparse, gzipBlob, importDataDisk } from "unkernel";
import { BACKUP_FORMAT, BACKUP_VERSION, buildBackupBlob, parseBackup, type BackupHeader } from "../domain/backup";
import type { KernelSession } from "./kernel";

const SETTINGS_PREFIX = "webterm.";
const BLOCK_SIZE = 4096;

function collectSettings(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(SETTINGS_PREFIX)) continue;
    const value = localStorage.getItem(key);
    if (value !== null) out[key] = value;
  }
  return out;
}

export async function exportBackup(session: KernelSession): Promise<Blob> {
  await session.sync();
  const info = await dataDiskInfo();
  if (!info.exists || !info.complete || info.fenced || !info.identity || info.size === undefined) {
    throw new Error("没有可备份的终端数据盘");
  }
  const { store } = dataDiskStore(info.size);
  try {
    const index = await store.open(info.identity, { onMismatch: "refuse", write: false });
    if (index.mismatch) throw new Error("终端数据盘格式不匹配");
    const blocks = await store.readAll();
    const image = encodeKwsparse({ size: info.size, blockSize: BLOCK_SIZE, blocks });
    const disk = await gzipBlob([image.slice()]);
    const header: BackupHeader = { format: BACKUP_FORMAT, version: BACKUP_VERSION, settings: collectSettings() };
    return buildBackupBlob(header, disk);
  } finally {
    await store.close();
  }
}

export async function importBackup(session: KernelSession, bytes: Uint8Array): Promise<void> {
  const { header, disk } = parseBackup(bytes);
  await session.stop();
  await importDataDisk(disk);
  for (const key of Object.keys(collectSettings())) localStorage.removeItem(key);
  for (const [key, value] of Object.entries(header.settings)) localStorage.setItem(key, value);
}
