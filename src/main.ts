import { webUsbBlocker } from "unkernel";
import { DEFAULT_CONFIG } from "./domain/keys-config";
import { loadKeysConfig, saveKeysConfig } from "./services/guest-config";
import { KernelSession, type TailscaleBoot } from "./services/kernel";
import { registerServiceWorker } from "./services/pwa";
import { buildTailscaleSpec, loadTailscaleSettings, recordTailscaleState } from "./services/tailscale";
import { loadWispServers } from "./services/wisp";
import { BootScreen } from "./ui/boot";
import { bindDialog } from "./ui/dialog";
import { GraphicsView } from "./ui/display";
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
const displayBtn = document.querySelector<HTMLButtonElement>("#display-btn")!;
const settingsDisplayBtn = document.querySelector<HTMLButtonElement>("#settings-display-btn")!;
const audioBtn = document.querySelector<HTMLButtonElement>("#audio-btn")!;
const settingsBtn = document.querySelector<HTMLButtonElement>("#settings-btn")!;
const settingsDialog = document.querySelector<HTMLDialogElement>("#settings-op")!;
const bootScreen = new BootScreen(() => void boot());
let session: KernelSession | null = null;
let tabs: TerminalTabs | null = null;
const graphics = new GraphicsView(() => tabs?.focusActive());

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

bindDialog(settingsDialog);
settingsBtn.addEventListener("click", () => {
  if (!settingsDialog.open) settingsDialog.showModal();
});
settingsDialog.addEventListener(
  "click",
  (e) => {
    const btn = (e.target as Element).closest("button");
    if (!btn || btn.classList.contains("dialog-close")) return;
    if (!btn.classList.contains("status-audio")) settingsDialog.close();
  },
  true,
);

function syncDisplayButtons(): void {
  for (const btn of [displayBtn, settingsDisplayBtn]) {
    btn.classList.toggle("active", graphics.isOpen);
    btn.setAttribute("aria-pressed", String(graphics.isOpen));
  }
}

let displayTimer: number | undefined;
function updateDisplayButton(): void {
  const active = graphics.isOpen || !!session?.displaySize();
  displayBtn.classList.toggle("visible", active);
}

function updateAudioButton(): void {
  audioBtn.classList.toggle("visible", session?.audio.state === "running");
}

function toggleDisplay(): void {
  if (!session) return;
  graphics.toggle();
  syncDisplayButtons();
  updateDisplayButton();
}

displayBtn.addEventListener("click", toggleDisplay);
settingsDisplayBtn.addEventListener("click", toggleDisplay);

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
        if (session) {
          setAudioStatus(session.audio.state, session.audio.muted);
          updateAudioButton();
        }
      },
    });
    session = s;
    graphics.attach(s);
    clearInterval(displayTimer);
    displayTimer = window.setInterval(() => {
      updateDisplayButton();
      updateAudioButton();
    }, 250);
    updateDisplayButton();
    updateAudioButton();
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
      displayBtn.disabled = true;
      settingsDisplayBtn.disabled = true;
      clearInterval(displayTimer);
      displayTimer = undefined;
      graphics.detach();
      displayBtn.classList.remove("visible");
      audioBtn.classList.remove("visible");
      syncDisplayButtons();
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
        updateAudioButton();
      },
      () => {
        if (session) openUsbDialog(session);
      },
      webUsbBlocker(),
    );
    setAudioStatus(s.audio.state, s.audio.muted);
    newTabBtn.disabled = false;
    displayBtn.disabled = false;
    settingsDisplayBtn.disabled = false;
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
