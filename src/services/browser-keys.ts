import { normalizeBrowserKeys } from "../domain/browser-keys";

const STORAGE_KEY = "webterm.browserKeys";

let current = new Set<string>();
let loaded = false;

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    current = new Set(normalizeBrowserKeys(saved ? JSON.parse(saved) : null));
  } catch {
    current = new Set();
  }
}

export function loadBrowserKeys(): string[] {
  loaded = false;
  ensureLoaded();
  return [...current];
}

export function saveBrowserKeys(keys: readonly string[]): string[] {
  const normalized = normalizeBrowserKeys(keys);
  loaded = true;
  current = new Set(normalized);
  try {
    if (normalized.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {}
  return normalized;
}

export function isBrowserKey(code: string): boolean {
  ensureLoaded();
  return current.has(code);
}
