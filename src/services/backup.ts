import { gzipBlob } from "unkernel";
import { BACKUP_FORMAT, BACKUP_VERSION, buildBackupBlob, parseBackup, type BackupHeader } from "../domain/backup";
import { t } from "../domain/i18n";
import { importDataDiskToActiveBackend } from "./data-disk";
import type { KernelSession } from "./kernel";

const SETTINGS_PREFIX = "webterm.";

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
  const disk = await session.exportDataDisk();
  if (!disk.blocks) throw new Error(t("backup.noDisk"));
  const blob = await gzipBlob(disk.parts);
  const header: BackupHeader = { format: BACKUP_FORMAT, version: BACKUP_VERSION, settings: collectSettings() };
  return buildBackupBlob(header, blob);
}

export async function importBackup(session: KernelSession, bytes: Uint8Array): Promise<void> {
  const { header, disk } = parseBackup(bytes);
  await session.stop();
  await importDataDiskToActiveBackend(disk);
  for (const key of Object.keys(collectSettings())) localStorage.removeItem(key);
  for (const [key, value] of Object.entries(header.settings)) localStorage.setItem(key, value);
}
