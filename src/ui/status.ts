import { t } from "../domain/i18n";
import type { AudioOutState } from "../services/kernel";
import { onLocaleChange } from "./i18n";

const statusEl = document.querySelector<HTMLButtonElement>("#status")!;
export type TailscaleIconKind = "off" | "pending" | "ok" | "attention" | "error";
let wispTitle = "";
let tailscaleKind: TailscaleIconKind = "off";
let tailscaleTitle = "";
let lastAudio: { state: AudioOutState; muted: boolean } | null = null;
let readyInfo: { wispServers: string[]; usbUnavailable?: string } | null = null;

export function setStatus(text: string, title = text): void {
  statusEl.textContent = text;
  statusEl.title = title;
}

export function setStatusError(text: string): void {
  const textEl = statusEl.querySelector<HTMLElement>(".status-text");
  if (!textEl) {
    setStatus(text);
    return;
  }
  textEl.textContent = text;
  textEl.title = text;
  statusEl.title = text;
}

export function setTailscaleIcon(kind: TailscaleIconKind, title: string): void {
  tailscaleKind = kind;
  tailscaleTitle = title;
  applyWispIcon();
}

function applyWispIcon(): void {
  const button = document.querySelector<HTMLButtonElement>(".status-wisp");
  if (!button) return;
  const parts = [wispTitle];
  if (tailscaleTitle) parts.push(`Tailscale: ${tailscaleTitle}`);
  button.title = parts.filter(Boolean).join("\n");
  button.classList.remove("tailscale-pending", "tailscale-ok", "tailscale-attention", "tailscale-error");
  if (tailscaleKind !== "off") button.classList.add(`tailscale-${tailscaleKind}`);
}

function audioLabel(state: AudioOutState, muted: boolean): string {
  if (state === "unavailable") return t("status.audioUnavailable");
  if (state === "closed") return t("status.audioClosed");
  if (muted) return t("status.audioMuted");
  if (state === "waiting") return t("status.audioWaiting");
  if (state === "running") return t("status.audioPlaying");
  return t("status.audioReady");
}

function applyAudioLabels(state: AudioOutState, muted: boolean): void {
  const label = audioLabel(state, muted);
  for (const button of document.querySelectorAll<HTMLButtonElement>(".status-audio")) {
    const inSettings = button.closest("#settings-op") !== null;
    button.disabled = state === "unavailable" || state === "closed";
    button.title = inSettings ? t("status.audioSettingsLabel", { label }) : label;
    button.setAttribute("aria-label", inSettings ? t("common.audioSettings") : label);
    button.classList.toggle("audio-waiting", state === "waiting");
    button.classList.toggle("audio-running", state === "running" && !muted);
    button.classList.toggle("muted", muted);
  }
}

export function setAudioStatus(state: AudioOutState, muted: boolean): void {
  lastAudio = { state, muted };
  applyAudioLabels(state, muted);
}

function applyReadyLabels(info: { wispServers: string[]; usbUnavailable?: string }): void {
  statusEl.title = t("common.machineStatus");
  const dot = statusEl.querySelector<HTMLElement>(".status-dot");
  if (dot) dot.title = t("boot.ready");
  wispTitle = `Wisp: ${info.wispServers.join(", ")}`;
  applyWispIcon();
  const usbBtn = document.querySelector<HTMLButtonElement>(".status-usb");
  if (usbBtn && info.usbUnavailable) {
    usbBtn.disabled = true;
    usbBtn.title = t("status.usbUnavailable", { reason: info.usbUnavailable });
  }
}

export function renderReadyStatus(
  wispServers: string[],
  onWisp: () => void,
  onDisk: () => void,
  onAudio: () => void,
  onAudioSettings: () => void,
  onUsb: () => void,
  onStatus: () => void,
  usbUnavailable?: string,
): void {
  readyInfo = { wispServers, usbUnavailable };
  statusEl.removeAttribute("title");
  statusEl.innerHTML = `<span class="status-dot" title="${t("boot.ready")}"></span><span class="status-text"></span>`;
  statusEl.disabled = false;
  statusEl.onclick = onStatus;
  const wispBtn = document.querySelector<HTMLButtonElement>(".status-wisp")!;
  wispBtn.disabled = false;
  wispBtn.onclick = onWisp;
  const diskBtn = document.querySelector<HTMLButtonElement>(".status-disk")!;
  diskBtn.disabled = false;
  diskBtn.onclick = onDisk;
  for (const audioBtn of document.querySelectorAll<HTMLButtonElement>(".status-audio")) {
    audioBtn.disabled = false;
    audioBtn.onclick = audioBtn.closest("#settings-op") ? onAudioSettings : onAudio;
  }
  const usbBtn = document.querySelector<HTMLButtonElement>(".status-usb")!;
  usbBtn.disabled = false;
  usbBtn.onclick = onUsb;
  applyReadyLabels(readyInfo);
}

onLocaleChange(() => {
  if (readyInfo) applyReadyLabels(readyInfo);
  if (lastAudio) applyAudioLabels(lastAudio.state, lastAudio.muted);
});
