import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { detectLocale, getLocale, normalizeLocale, setLocale, t } from "../src/domain/i18n.ts";
import { parseBackup, buildBackupBlob, BACKUP_FORMAT, BACKUP_VERSION } from "../src/domain/backup.ts";

test("locale normalization and detection", () => {
  assert.equal(normalizeLocale("zh"), "zh");
  assert.equal(normalizeLocale("en"), "en");
  assert.equal(normalizeLocale("fr"), null);
  assert.equal(normalizeLocale(null), null);
  assert.equal(detectLocale("zh-CN"), "zh");
  assert.equal(detectLocale("zh-TW"), "zh");
  assert.equal(detectLocale("en-US"), "en");
  assert.equal(detectLocale(undefined), "en");
});

test("translations switch between Chinese and English with interpolation", () => {
  setLocale("zh");
  assert.equal(getLocale(), "zh");
  assert.equal(t("boot.downloading", { percent: 42 }), "正在下载内核 42%");
  assert.equal(t("status.cpuCores", { count: 4 }), "4 核");
  setLocale("en");
  assert.equal(getLocale(), "en");
  assert.equal(t("boot.downloading", { percent: 42 }), "downloading kernel 42%");
  assert.equal(t("status.cpuCores", { count: 4 }), "4 cores");
  assert.equal(t("missing.key"), undefined);
  setLocale("zh");
});

test("domain errors use the active locale", () => {
  setLocale("en");
  try {
    const header = { format: BACKUP_FORMAT, version: BACKUP_VERSION, settings: {} };
    void buildBackupBlob(header, new Blob([new Uint8Array([1])]));
    assert.throws(() => parseBackup(new Uint8Array([0])), /Invalid backup file/);
  } finally {
    setLocale("zh");
  }
});

test("all static data-i18n keys in index.html resolve in both locales", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const keys = new Set();
  for (const m of html.matchAll(/data-i18n(?:-title|-aria-label|-placeholder)?="([^"]+)"/g)) {
    keys.add(m[1]);
  }
  assert.ok(keys.size > 0);
  for (const locale of ["zh", "en"]) {
    setLocale(locale);
    for (const key of keys) {
      assert.equal(typeof t(key), "string", `missing ${locale} translation for ${key}`);
      assert.ok(t(key).length > 0, `empty ${locale} translation for ${key}`);
    }
  }
  setLocale("zh");
});
