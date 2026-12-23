export const DEFAULT_WISP_SERVERS = ["wss://wisp.mercurywork.shop/", "wss://wisp.unkernel.dev:6680/"];
const WISP_STORAGE_KEY = "webterm.wisp";

export function loadWispServers(): string[] {
  try {
    const saved = localStorage.getItem(WISP_STORAGE_KEY);
    const list = saved?.split(/\s+/).filter(Boolean) ?? [];
    if (list.length) return list;
  } catch {}
  return DEFAULT_WISP_SERVERS;
}

export function saveWispServers(servers: string[]): void {
  if (servers.length) localStorage.setItem(WISP_STORAGE_KEY, servers.join("\n"));
  else localStorage.removeItem(WISP_STORAGE_KEY);
}

export function isWispAddress(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "ws:" || u.protocol === "wss:";
  } catch {
    return false;
  }
}
