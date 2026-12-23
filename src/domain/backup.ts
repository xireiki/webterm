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
  return new Error(`无效的备份文件：${reason}`);
}

export function parseBackup(bytes: Uint8Array): ParsedBackup {
  const magic = encoder.encode(BACKUP_MAGIC);
  if (bytes.length < magic.length + 4) throw invalid("文件过短");
  for (let i = 0; i < magic.length; i++) {
    if (bytes[i] !== magic[i]) throw invalid("格式标识不匹配");
  }
  const headerLen = new DataView(bytes.buffer, bytes.byteOffset + magic.length, 4).getUint32(0, true);
  const headerStart = magic.length + 4;
  const diskStart = headerStart + headerLen;
  if (bytes.length <= diskStart) throw invalid("文件已被截断");

  let raw: unknown;
  try {
    raw = JSON.parse(decoder.decode(bytes.subarray(headerStart, diskStart)));
  } catch {
    throw invalid("头部不是有效的 JSON");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw invalid("头部格式错误");
  const obj = raw as Record<string, unknown>;
  if (obj.format !== BACKUP_FORMAT) throw invalid("格式标识不匹配");
  if (obj.version !== BACKUP_VERSION) throw invalid(`不支持的版本：${String(obj.version)}`);
  if (!obj.settings || typeof obj.settings !== "object" || Array.isArray(obj.settings)) {
    throw invalid("配置数据格式错误");
  }
  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj.settings as Record<string, unknown>)) {
    if (!key.startsWith("webterm.") || typeof value !== "string") throw invalid("配置数据格式错误");
    settings[key] = value;
  }
  return {
    header: { format: BACKUP_FORMAT, version: BACKUP_VERSION, settings },
    disk: bytes.subarray(diskStart),
  };
}
