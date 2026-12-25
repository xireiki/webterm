import { autoMemoryMiB, webCpuBlocker, webUsbBlocker } from "unkernel";
import type { AudioSettings } from "./domain/audio";
import { t } from "./domain/i18n";
import { defaultConfigText } from "./domain/keys-config";
import { loadAudioSettings, saveAudioSettings } from "./services/audio";
import { exportBackup, importBackup } from "./services/backup";
import { isBrowserKey, loadBrowserKeys, saveBrowserKeys } from "./services/browser-keys";
import { prepareDataDisk } from "./services/data-disk";
import { loadDeviceSettings, saveDeviceSettings } from "./services/devices";
import { loadKeysConfig, saveKeysConfig } from "./services/guest-config";
import { HostMountService } from "./services/host-mounts";
import { KernelSession, type TailscaleBoot } from "./services/kernel";
import { loadLocale, saveLocale } from "./services/locale";
import { loadMachineSettings, saveMachineSettings } from "./services/machine";
import { registerServiceWorker } from "./services/pwa";
import { buildTailscaleSpec, loadTailscaleSettings, recordTailscaleState } from "./services/tailscale";
import { loadWispServers } from "./services/wisp";
import { openAboutDialog } from "./ui/about";
import { openAudioDialog } from "./ui/audio-dialog";
import { BootScreen } from "./ui/boot";
import { bindDialog } from "./ui/dialog";
import { closeDialog } from "./ui/motion";
import { openDevicesDialog } from "./ui/devices-dialog";
import { GraphicsView } from "./ui/display";
import { initFiles, openDiskBrowser } from "./ui/files";
import { initI18n, openLocaleDialog } from "./ui/i18n";
import { openHostMountsDialog } from "./ui/host-mounts";
import { applyInputModifiers, applyShortcutConfig, initShortcutBar } from "./ui/keys";
import { openKeyboardPanel } from "./ui/keyboard-panel";
import { initMachinePanel } from "./ui/machine-panel";
import { openStatusDialog } from "./ui/status-panel";
import { renderReadyStatus, setAudioStatus, setStatus, setStatusError } from "./ui/status";
import { setTailscaleAuthURL, setTailscaleStatus, setTailscaleUnavailable } from "./ui/tailscale";
import { TerminalTabs } from "./ui/tabs";
import { openUsbDialog } from "./ui/usb-dialog";
import { openWispDialog } from "./ui/wisp-dialog";
import "./style.css";

initI18n(loadLocale(), saveLocale);

const newTabBtn = document.querySelector<HTMLButtonElement>("#new-tab")!;
const clearDataBtn = document.querySelector<HTMLButtonElement>("#clear-data")!;
const keysBtn = document.querySelector<HTMLButtonElement>("#keys-btn")!;
const keyboardBtn = document.querySelector<HTMLButtonElement>("#keyboard-btn")!;
const displayBtn = document.querySelector<HTMLButtonElement>("#display-btn")!;
const settingsDisplayBtn = document.querySelector<HTMLButtonElement>("#settings-display-btn")!;
const settingsDevicesBtn = document.querySelector<HTMLButtonElement>("#settings-devices-btn")!;
const audioBtn = document.querySelector<HTMLButtonElement>("#audio-btn")!;
const settingsBtn = document.querySelector<HTMLButtonElement>("#settings-btn")!;
const settingsMachineBtn = document.querySelector<HTMLButtonElement>("#settings-machine-btn")!;
const settingsHostMountsBtn = document.querySelector<HTMLButtonElement>("#settings-host-mounts-btn")!;
const settingsLocaleBtn = document.querySelector<HTMLButtonElement>("#settings-locale-btn")!;
const aboutBtn = document.querySelector<HTMLButtonElement>("#about-btn")!;
const settingsDialog = document.querySelector<HTMLDialogElement>("#settings-op")!;
const backupMenuBtn = document.querySelector<HTMLButtonElement>("#backup-menu-btn")!;
const backupDialog = document.querySelector<HTMLDialogElement>("#backup-op")!;
const backupBtn = document.querySelector<HTMLButtonElement>("#backup-btn")!;
const importBtn = document.querySelector<HTMLButtonElement>("#import-btn")!;
const backupFile = document.querySelector<HTMLInputElement>("#backup-file")!;
const settingsMsg = document.querySelector<HTMLElement>("#settings-msg")!;
const bootScreen = new BootScreen(() => void boot());
let session: KernelSession | null = null;
let tabs: TerminalTabs | null = null;
const graphics = new GraphicsView(() => tabs?.focusActive(), (event) => isBrowserKey(event.code));
const hostMounts = new HostMountService();
const machinePanel = initMachinePanel({
  settings: loadMachineSettings(),
  autoMemoryMiB: autoMemoryMiB().mib,
  cpuBlocker: webCpuBlocker({ worker: true }),
  runtime: () =>
    session
      ? {
          cpus: session.cpus,
          cpuLimit: session.cpuLimit,
          memoryMiB: session.memoryMiB,
          cmdline: session.cmdline,
        }
      : null,
  onSave: saveMachineSettings,
});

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
  if (!settingsDialog.open) {
    setSettingsMsg("");
    settingsDialog.showModal();
  }
});
settingsMachineBtn.addEventListener("click", () => machinePanel.open());
settingsHostMountsBtn.addEventListener("click", () => openHostMountsDialog(hostMounts));
settingsLocaleBtn.addEventListener("click", openLocaleDialog);
aboutBtn.addEventListener("click", openAboutDialog);
keyboardBtn.addEventListener("click", () =>
  openKeyboardPanel({ getKeys: loadBrowserKeys, setKeys: saveBrowserKeys }),
);
settingsDialog.addEventListener(
  "click",
  (e) => {
    const btn = (e.target as Element).closest("button");
    if (!btn || !btn.matches("#settings-display-btn, #clear-data")) return;
    closeDialog(settingsDialog);
  },
  true,
);

bindDialog(backupDialog);
backupMenuBtn.addEventListener("click", () => {
  if (!session) return;
  setSettingsMsg("");
  if (!backupDialog.open) backupDialog.showModal();
});

function setSettingsMsg(text: string, error = false): void {
  settingsMsg.textContent = text;
  settingsMsg.classList.toggle("error", error);
}

function setBackupBusy(busy: boolean): void {
  backupBtn.disabled = busy;
  importBtn.disabled = busy;
}

function backupFilename(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `webterm-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.webterm`;
}

backupBtn.addEventListener("click", () => {
  if (!session) return;
  const active = session;
  setBackupBusy(true);
  setSettingsMsg(t("main.backupBusy"));
  void (async () => {
    try {
      const blob = await exportBackup(active);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = backupFilename();
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSettingsMsg(t("main.backupDone"));
    } catch (err) {
      setSettingsMsg(t("main.backupFailed", { error: (err as Error).message }), true);
    } finally {
      setBackupBusy(false);
    }
  })();
});

importBtn.addEventListener("click", () => {
  if (!session) return;
  backupFile.value = "";
  backupFile.click();
});

backupFile.addEventListener("change", () => {
  const file = backupFile.files?.[0];
  if (!file || !session) return;
  const active = session;
  setBackupBusy(true);
  void (async () => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!confirm(t("main.importConfirm"))) {
        setBackupBusy(false);
        return;
      }
      setSettingsMsg(t("main.importBusy"));
      await importBackup(active, bytes);
      location.reload();
    } catch (err) {
      setSettingsMsg(t("main.importFailed", { error: (err as Error).message }), true);
      setBackupBusy(false);
    }
  })();
});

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

function applyAudioSettings(settings: AudioSettings): void {
  if (!session) return;
  session.volume = settings.volume;
  session.audio.muted = settings.muted;
  setAudioStatus(session.audio.state, session.audio.muted);
  updateAudioButton();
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
  if (!confirm(t("main.clearConfirm"))) return;
  clearDataBtn.disabled = true;
  void (async () => {
    try {
      await session?.stopAndResetData();
      location.reload();
    } catch (err) {
      console.error(err);
      setStatusError(t("main.clearFailed", { error: (err as Error).message }));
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
    const audioSettings = loadAudioSettings();
    const deviceSettings = loadDeviceSettings();
    const machineSettings = loadMachineSettings();
    bootScreen.status(t("main.preparingDisk"));
    const dataDiskBackend = await prepareDataDisk({
      onProgress: (done, total) => {
        if (total > 0) {
          const ratio = done / total;
          bootScreen.status(t("main.migratingDiskPercent", { percent: Math.round(ratio * 100) }), ratio * 100);
        } else {
          bootScreen.status(t("main.migratingDisk"));
        }
      },
    });
    const s = await KernelSession.boot(
      loadWispServers(),
      (p) => bootScreen.describe(p),
      tailscale,
      {
        ...audioSettings,
        onChange: () => {
          if (session) {
            setAudioStatus(session.audio.state, session.audio.muted);
            updateAudioButton();
          }
        },
      },
      deviceSettings,
      machineSettings,
      (line) => bootScreen.log(line),
      dataDiskBackend,
    );
    session = s;
    void hostMounts.attach(s).catch((err) => {
      console.warn("[webterm] failed to initialize host mounts:", err);
    });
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
        const defaultConfig = defaultConfigText();
        await saveKeysConfig(session, defaultConfig);
        config = defaultConfig;
      }
      applyShortcutConfig(config);
    } catch (err) {
      console.warn("[webterm] could not initialize ~/.webterm/webterm.properties:", err);
    }
    void session.exited.then((res) => {
      setStatus(t("main.kernelExited", { kind: res.kind, code: res.code }));
      newTabBtn.disabled = true;
      displayBtn.disabled = true;
      settingsDisplayBtn.disabled = true;
      backupMenuBtn.disabled = true;
      backupBtn.disabled = true;
      importBtn.disabled = true;
      settingsDevicesBtn.disabled = true;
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
        saveAudioSettings({ ...loadAudioSettings(), muted: audio.muted });
        setAudioStatus(audio.state, audio.muted);
        updateAudioButton();
      },
      () => {
        if (!session) return;
        openAudioDialog({
          settings: { volume: session.volume, muted: session.audio.muted },
          state: session.audio.state,
          onApply: applyAudioSettings,
        });
      },
      () => {
        if (session) openUsbDialog(session);
      },
      () => {
        openStatusDialog({
          status: () =>
            session
              ? {
                  stats: session.stats,
                  memoryMiB: session.memoryMiB,
                  cmdline: session.cmdline,
                  displayMode: session.displayMode,
                  audioState: session.audio.state,
                  audioMuted: session.audio.muted,
                }
              : null,
          memoryUsage: () => (session ? session.memoryUsage() : Promise.resolve(null)),
          cpuTimes: () => (session ? session.cpuTimes() : Promise.resolve(null)),
        });
      },
      webUsbBlocker(),
    );
    setAudioStatus(s.audio.state, s.audio.muted);
    newTabBtn.disabled = false;
    displayBtn.disabled = false;
    settingsDisplayBtn.disabled = false;
    backupMenuBtn.disabled = false;
    backupBtn.disabled = false;
    importBtn.disabled = false;
    clearDataBtn.disabled = false;
    keysBtn.disabled = false;
    settingsDevicesBtn.disabled = false;
    settingsDevicesBtn.onclick = () => {
      if (!session) return;
      openDevicesDialog({
        settings: loadDeviceSettings(),
        states: () => ({ microphone: session?.audioIn?.state, camera: session?.camera?.state }),
        onSave: saveDeviceSettings,
        onRetryMicrophone: () => session?.audioIn?.retry(),
        onRetryCamera: () => session?.camera?.retry(),
        subscribe: (listener) => session!.onDeviceChange(listener),
      });
    };
    bootScreen.done();
    tabs = new TerminalTabs(session, applyInputModifiers, (event) => isBrowserKey(event.code));
    await tabs.createTab();
  } catch (err) {
    console.error(err);
    const msg = t("main.bootFailed", { error: (err as Error).message });
    bootScreen.fail(msg);
    setStatus(msg);
  }
}

registerServiceWorker();
void boot();
