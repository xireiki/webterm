// @ts-expect-error Node tests load TS directly and require explicit extensions
import { t } from "./i18n.ts";

export const BACKUP_MAGIC = "WEBTERM_BACKUP_V1\n";
export const BACKUP_FORMAT = "webterm-backup";
export const BACKUP_VERSION = 1;

export interface BackupHeader {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  settings: Record<string, string>;
}

export interface ParsedBackup {
  header: BackupHeader;
  disk: Uint8Array;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function buildBackupBlob(header: BackupHeader, disk: Blob): Blob {
  const magic = encoder.encode(BACKUP_MAGIC);
  const headerBytes = encoder.encode(JSON.stringify(header));
  const prefix = new Uint8Array(magic.length + 4 + headerBytes.length);
  prefix.set(magic, 0);
  new DataView(prefix.buffer).setUint32(magic.length, headerBytes.length, true);
  prefix.set(headerBytes, magic.length + 4);
  return new Blob([prefix, disk], { type: "application/octet-stream" });
}

function invalid(reason: string): Error {
  return new Error(t("backup.invalid", { reason }));
}

export function parseBackup(bytes: Uint8Array): ParsedBackup {
  const magic = encoder.encode(BACKUP_MAGIC);
  if (bytes.length < magic.length + 4) throw invalid(t("backup.tooShort"));
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic[i]) throw invalid(t("backup.badMagic"));
  }
  const headerLen = new DataView(bytes.buffer, bytes.byteOffset + magic.length, 4).getUint32(0, true);
  const headerStart = magic.length + 4;
  const diskStart = headerStart + headerLen;
  if (bytes.length <= diskStart) throw invalid(t("backup.truncated"));

  let raw: unknown;
  try {
    raw = JSON.parse(decoder.decode(bytes.subarray(headerStart, diskStart)));
  } catch {
    throw invalid(t("backup.badJson"));
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid(t("backup.badHeader"));
  const obj = raw as Record<string, unknown>;
  if (obj.format !== BACKUP_FORMAT) throw invalid(t("backup.badMagic"));
  if (obj.version !== BACKUP_VERSION) {
    throw invalid(t("backup.unsupportedVersion", { version: String(obj.version) }));
  }
  if (!obj.settings || typeof obj.settings !== "object" || Array.isArray(obj.settings)) {
    throw invalid(t("backup.badSettings"));
  }
  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj.settings as Record<string, unknown>)) {
    if (!key.startsWith("webterm.") || typeof value !== "string") throw invalid(t("backup.badSettings"));
    settings[key] = value;
  }
  return {
    header: { format: BACKUP_FORMAT, version: BACKUP_VERSION, settings },
    disk: bytes.subarray(diskStart),
  };
}
