import assert from "node:assert/strict";
import test from "node:test";
import { BACKUP_FORMAT, BACKUP_VERSION, buildBackupBlob, parseBackup } from "../src/domain/backup.ts";

test("backup blob round-trips header and disk", async () => {
  const header = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    settings: { "webterm.wisp": "wss://wisp.example/" },
  };
  const disk = new Uint8Array([1, 2, 3, 4]);
  const blob = buildBackupBlob(header, new Blob([disk]));
  const parsed = parseBackup(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(parsed.header, header);
  assert.deepEqual(parsed.disk, disk);
});

test("parseBackup rejects malformed containers", async () => {
  const header = { format: BACKUP_FORMAT, version: BACKUP_VERSION, settings: {} };
  const valid = new Uint8Array(await buildBackupBlob(header, new Blob([new Uint8Array([1])])).arrayBuffer());

  const badMagic = valid.slice();
  badMagic[0] = 0;
  assert.throws(() => parseBackup(badMagic), /格式标识不匹配/);
  assert.throws(() => parseBackup(valid.slice(0, 10)), /文件过短/);
  assert.throws(() => parseBackup(valid.slice(0, valid.length - 1)), /文件已被截断/);

  const badVersion = new Uint8Array(
    await buildBackupBlob({ format: BACKUP_FORMAT, version: 2, settings: {} }, new Blob([new Uint8Array([1])])).arrayBuffer(),
  );
  assert.throws(() => parseBackup(badVersion), /不支持的版本/);

  const badSettings = new Uint8Array(
    await buildBackupBlob(
      { format: BACKUP_FORMAT, version: BACKUP_VERSION, settings: { other: "value" } },
      new Blob([new Uint8Array([1])]),
    ).arrayBuffer(),
  );
  assert.throws(() => parseBackup(badSettings), /配置数据格式错误/);
});
