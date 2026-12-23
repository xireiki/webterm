import { webUsbBlocker } from "unkernel";
import { DEFAULT_CONFIG } from "./domain/keys-config";
import { loadKeysConfig, saveKeysConfig } from "./services/guest-config";
import { KernelSession, type TailscaleBoot } from "./services/kernel";
import { registerServiceWorker } from "./services/pwa";
import { buildTailscaleSpec, loadTailscaleSettings, recordTailscaleState } from "./services/tailscale";
import { loadWispServers } from "./services/wisp";
import { BootScreen } from "./ui/boot";
import { initFiles, openDiskBrowser } from "./ui/files";
import { applyInputModifiers, applyShortcutConfig, initShortcutBar } from "./ui/keys";
import { renderReadyStatus, setAudioStatus, setStatus, setStatusError } from "./ui/status";
import { setTailscaleAuthURL, setTailscaleStatus, setTailscaleUnavailable } from "./ui/tailscale";
import { TerminalTabs } from "./ui/tabs";
import { openUsbDialog } from "./ui/usb-dialog";
import { openWispDialog } from "./ui/wisp-dialog";
import "./style.css";

const newTabBtn = document.querySelector<HTMLButtonElement>("#new-tab")!;
const clearDataBtn = document.querySelector<HTMLButtonElement>("#clear-data")!;
const keysBtn = document.querySelector<HTMLButtonElement>("#keys-btn")!;
const bootScreen = new BootScreen(() => void boot());
let session: KernelSession | null = null;
let tabs: TerminalTabs | null = null;

let appHeight = -1;
function syncAppHeight(): void {
  const viewport = Math.min(window.innerHeight, window.visualViewport?.height ?? window.innerHeight);
  const height = Math.max(0, Math.round(viewport));
  if (height === appHeight) return;
  appHeight = height;
  document.documentElement.style.setProperty("--app-height", `${height}px`);
}

function isEditable(el: Element | null): boolean {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);
}

let pollTimer: number | undefined;
document.addEventListener("focusin", (e) => {
  syncAppHeight();
  if (isEditable(e.target as Element | null) && pollTimer === undefined) {
    pollTimer = window.setInterval(syncAppHeight, 150);
  }
});
document.addEventListener("focusout", () => {
  syncAppHeight();
  if (!isEditable(document.activeElement) && pollTimer !== undefined) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }
});

window.visualViewport?.addEventListener("resize", syncAppHeight);
window.visualViewport?.addEventListener("scroll", syncAppHeight);
window.addEventListener("resize", syncAppHeight);
syncAppHeight();

newTabBtn.addEventListener("click", () => {
  if (tabs) void tabs.createTab();
});

clearDataBtn.addEventListener("click", () => {
  if (!confirm("Clear terminal data? Saved files and changes in the terminal disk will be deleted, and the page will reload.")) return;
  clearDataBtn.disabled = true;
  void (async () => {
    try {
      await session?.stopAndResetData();
      location.reload();
    } catch (err) {
      console.error(err);
      setStatusError(`failed to clear data: ${(err as Error).message}`);
      clearDataBtn.disabled = false;
    }
  })();
});

initFiles();
initShortcutBar(
  (data) => tabs?.sendActiveInput(data),
  {
    loadText: () => loadKeysConfig(session),
    saveText: (text) => saveKeysConfig(session, text),
  },
);

async function boot(): Promise<void> {
  try {
    const tsSettings = loadTailscaleSettings();
    const tsSpec = buildTailscaleSpec(tsSettings);
    const tailscale: TailscaleBoot | undefined = tsSpec
      ? {
          spec: tsSpec,
          onEvent: (event) => {
            if (event.type === "state") recordTailscaleState(tsSettings.controlURL, event.state);
            else if (event.type === "authurl") setTailscaleAuthURL(event.url);
            else setTailscaleStatus(event.status);
          },
          onUnavailable: setTailscaleUnavailable,
        }
      : undefined;
    const s = await KernelSession.boot(loadWispServers(), (p) => bootScreen.describe(p), tailscale, {
      onChange: () => {
        if (session) setAudioStatus(session.audio.state, session.audio.muted);
      },
    });
    session = s;
    try {
      let config = await loadKeysConfig(session);
      if (config === null) {
        await saveKeysConfig(session, DEFAULT_CONFIG);
        config = DEFAULT_CONFIG;
      }
      applyShortcutConfig(config);
    } catch (err) {
      console.warn("[webterm] could not initialize ~/.webterm/webterm.properties:", err);
    }
    void session.exited.then((res) => {
      setStatus(`kernel exited (${res.kind}, code ${res.code})`);
      newTabBtn.disabled = true;
    });
    renderReadyStatus(
      loadWispServers(),
      openWispDialog,
      () => {
        if (session) void openDiskBrowser(session, `/home/${session.guestUser ?? "user"}`);
      },
      () => {
        const audio = session?.audio;
        if (!audio) return;
        if (audio.state === "idle" || audio.state === "waiting") {
          audio.muted = false;
          audio.resume();
        } else {
          audio.muted = !audio.muted;
        }
        setAudioStatus(audio.state, audio.muted);
      },
      () => {
        if (session) openUsbDialog(session);
      },
      webUsbBlocker(),
    );
    setAudioStatus(s.audio.state, s.audio.muted);
    newTabBtn.disabled = false;
    clearDataBtn.disabled = false;
    keysBtn.disabled = false;
    bootScreen.done();
    tabs = new TerminalTabs(session, applyInputModifiers);
    await tabs.createTab();
  } catch (err) {
    console.error(err);
    const msg = `boot failed: ${(err as Error).message}`;
    bootScreen.fail(msg);
    setStatus(msg);
  }
}

registerServiceWorker();
void boot();
