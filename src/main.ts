import { DEFAULT_CONFIG } from "./domain/keys-config";
import { loadKeysConfig, saveKeysConfig } from "./services/guest-config";
import { KernelSession } from "./services/kernel";
import { registerServiceWorker } from "./services/pwa";
import { loadWispServers } from "./services/wisp";
import { BootScreen } from "./ui/boot";
import { initFiles, openDiskBrowser } from "./ui/files";
import { initShortcutBar } from "./ui/keys";
import { renderReadyStatus, setStatus } from "./ui/status";
import { TerminalTabs } from "./ui/tabs";
import { openWispDialog } from "./ui/wisp-dialog";
import "./style.css";

const newTabBtn = document.querySelector<HTMLButtonElement>("#new-tab")!;
const clearDataBtn = document.querySelector<HTMLButtonElement>("#clear-data")!;
const keysBtn = document.querySelector<HTMLButtonElement>("#keys-btn")!;
const bootScreen = new BootScreen();
let session: KernelSession | null = null;
let tabs: TerminalTabs | null = null;

type VirtualKeyboard = EventTarget & { overlaysContent: boolean; boundingRect: DOMRectReadOnly };

const vk = (navigator as Navigator & { virtualKeyboard?: VirtualKeyboard }).virtualKeyboard;
if (vk) {
  vk.overlaysContent = true;
  vk.addEventListener("geometrychange", syncAppHeight);
}

function syncAppHeight(): void {
  const viewport = Math.min(window.innerHeight, window.visualViewport?.height ?? window.innerHeight);
  const keyboard = vk ? Math.max(0, vk.boundingRect.height) : 0;
  const height = Math.max(0, Math.round(viewport - keyboard));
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
      setStatus(`failed to clear data: ${(err as Error).message}`);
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
    const s = await KernelSession.boot(loadWispServers(), (p) => bootScreen.describe(p));
    session = s;
    try {
      if ((await loadKeysConfig(session)) === null) await saveKeysConfig(session, DEFAULT_CONFIG);
    } catch (err) {
      console.warn("[webterm] could not initialize ~/.webterm/webterm.properties:", err);
    }
    void session.exited.then((res) => {
      setStatus(`kernel exited (${res.kind}, code ${res.code})`);
      newTabBtn.disabled = true;
    });
    renderReadyStatus(loadWispServers(), openWispDialog, () => {
      if (session) void openDiskBrowser(session, `/home/${session.guestUser ?? "user"}`);
    });
    newTabBtn.disabled = false;
    clearDataBtn.disabled = false;
    keysBtn.disabled = false;
    bootScreen.done();
    tabs = new TerminalTabs(session);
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
