import type { TailscaleControlState as ControlState, TailscaleSpec } from "unkernel";

const CONFIG_KEY = "webterm.tailscale.config";
const SECRET_KEY = "webterm.tailscale";
const PRIVKEY = /^privkey:[0-9a-f]{64}$/i;

export interface TailscaleSettings {
  enabled: boolean;
  controlURL: string;
  controlPublicKey: string;
  hostname: string;
  acceptRoutes: boolean;
}

interface SavedSecrets {
  nodes: Record<string, ControlState>;
  authKey?: { server: string; key: string };
  exitNodes: Record<string, string>;
}

export const DEFAULT_TAILSCALE_SETTINGS: TailscaleSettings = {
  enabled: false,
  controlURL: "",
  controlPublicKey: "",
  hostname: "",
  acceptRoutes: false,
};

export function tailscaleServerOrigin(server: string): string {
  const value = server.trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.origin;
  } catch {
    return value;
  }
}

export function isTailscaleServer(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function loginURL(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function isTailscaleState(value: unknown): value is ControlState {
  if (!value || typeof value !== "object") return false;
  const state = value as Record<string, unknown>;
  const keysValid = [state.machineKey, state.nodeKey, state.discoKey].every(
    (key) => typeof key === "string" && PRIVKEY.test(key),
  );
  if (!keysValid) return false;
  return (
    state.oldNodeKey === undefined ||
    (typeof state.oldNodeKey === "string" && PRIVKEY.test(state.oldNodeKey))
  );
}

export function loadTailscaleSettings(): TailscaleSettings {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "{}");
    if (!raw || typeof raw !== "object") return { ...DEFAULT_TAILSCALE_SETTINGS };
    const value = raw as Record<string, unknown>;
    return {
      enabled: value.enabled === true,
      controlURL: typeof value.controlURL === "string" ? value.controlURL : "",
      controlPublicKey: typeof value.controlPublicKey === "string" ? value.controlPublicKey : "",
      hostname: typeof value.hostname === "string" ? value.hostname : "",
      acceptRoutes: value.acceptRoutes === true,
    };
  } catch {
    return { ...DEFAULT_TAILSCALE_SETTINGS };
  }
}

function readSecrets(): SavedSecrets {
  const out: SavedSecrets = { nodes: {}, exitNodes: {} };
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SECRET_KEY) ?? "{}");
    if (!raw || typeof raw !== "object") return out;
    const value = raw as Record<string, unknown>;
    if (value.nodes && typeof value.nodes === "object") {
      for (const [server, state] of Object.entries(value.nodes as Record<string, unknown>)) {
        if (isTailscaleState(state)) out.nodes[server] = state;
      }
    }
    const auth = value.authKey as Record<string, unknown> | undefined;
    if (auth && typeof auth.server === "string" && typeof auth.key === "string" && auth.key) {
      out.authKey = { server: auth.server, key: auth.key };
    }
    if (value.exitNodes && typeof value.exitNodes === "object") {
      for (const [server, choice] of Object.entries(value.exitNodes as Record<string, unknown>)) {
        if (typeof choice === "string" && choice.trim()) out.exitNodes[server] = choice.trim();
      }
    }
  } catch {}
  return out;
}

function writeSecrets(secrets: SavedSecrets): void {
  try {
    const out = {
      ...(Object.keys(secrets.nodes).length ? { nodes: secrets.nodes } : {}),
      ...(secrets.authKey ? { authKey: secrets.authKey } : {}),
      ...(Object.keys(secrets.exitNodes).length ? { exitNodes: secrets.exitNodes } : {}),
    };
    if (Object.keys(out).length) localStorage.setItem(SECRET_KEY, JSON.stringify(out));
    else localStorage.removeItem(SECRET_KEY);
  } catch {}
}

function updateSecrets(update: (secrets: SavedSecrets) => void): void {
  const secrets = readSecrets();
  update(secrets);
  writeSecrets(secrets);
}

export function hasSavedTailscaleAuthKey(server: string): boolean {
  const origin = tailscaleServerOrigin(server);
  return readSecrets().authKey?.server === origin;
}

export function savedTailscaleExitNode(server: string): string {
  return readSecrets().exitNodes[tailscaleServerOrigin(server)] ?? "";
}

export function saveTailscaleSettings(
  settings: TailscaleSettings,
  options: { authKey: string; exitNode: string; forgetDevice: boolean },
): void {
  const clean: TailscaleSettings = {
    enabled: settings.enabled,
    controlURL: settings.controlURL.trim(),
    controlPublicKey: settings.controlPublicKey.trim(),
    hostname: settings.hostname.trim(),
    acceptRoutes: settings.acceptRoutes,
  };
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(clean));
  } catch {}
  const origin = tailscaleServerOrigin(clean.controlURL);
  const authKey = options.authKey.trim();
  const exitNode = options.exitNode.trim();
  updateSecrets((secrets) => {
    if (options.forgetDevice) {
      delete secrets.nodes[origin];
      if (secrets.authKey?.server === origin) delete secrets.authKey;
    }
    if (clean.enabled && authKey) secrets.authKey = { server: origin, key: authKey };
    else if (!clean.enabled || secrets.authKey?.server !== origin) delete secrets.authKey;
    if (exitNode) secrets.exitNodes[origin] = exitNode;
    else delete secrets.exitNodes[origin];
  });
}

export function buildTailscaleSpec(settings: TailscaleSettings): TailscaleSpec | null {
  if (!settings.enabled) return null;
  const origin = tailscaleServerOrigin(settings.controlURL);
  const secrets = readSecrets();
  const state = secrets.nodes[origin];
  let authKey = secrets.authKey?.server === origin ? secrets.authKey.key : undefined;
  if (state?.authorized && authKey) {
    authKey = undefined;
    updateSecrets((saved) => {
      if (saved.authKey?.server === origin) delete saved.authKey;
    });
  }
  const exitNode = secrets.exitNodes[origin];
  const spec: TailscaleSpec = {
    hostname: settings.hostname.trim() || "webterm",
  };
  if (settings.controlURL.trim()) spec.controlURL = settings.controlURL.trim();
  if (settings.controlPublicKey.trim()) spec.controlPublicKey = settings.controlPublicKey.trim();
  if (settings.acceptRoutes) spec.acceptRoutes = true;
  if (state) spec.state = state;
  if (!state?.authorized && authKey) spec.authKey = authKey;
  if (exitNode) spec.exitNode = exitNode;
  return spec;
}

export function recordTailscaleState(server: string, state: ControlState): void {
  const origin = tailscaleServerOrigin(server);
  updateSecrets((secrets) => {
    secrets.nodes[origin] = state;
    if (state.authorized && secrets.authKey?.server === origin) delete secrets.authKey;
  });
}
