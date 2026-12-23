import type { AudioOutState } from "../services/kernel";

const statusEl = document.querySelector<HTMLElement>("#status")!;
export type TailscaleIconKind = "off" | "pending" | "ok" | "attention" | "error";
let wispTitle = "";
let tailscaleKind: TailscaleIconKind = "off";
let tailscaleTitle = "";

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

export function setAudioStatus(state: AudioOutState, muted: boolean): void {
  const button = document.querySelector<HTMLButtonElement>(".status-audio");
  if (!button) return;
  const label =
    state === "unavailable"
      ? "Audio unavailable"
      : state === "closed"
        ? "Audio closed"
        : muted
          ? "Muted (click to unmute)"
          : state === "waiting"
            ? "Click to play audio"
            : state === "running"
              ? "Audio playing (click to mute)"
              : "Audio ready";
  button.disabled = state === "unavailable" || state === "closed";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.classList.toggle("audio-waiting", state === "waiting");
  button.classList.toggle("audio-running", state === "running" && !muted);
  button.classList.toggle("muted", muted);
}

export function renderReadyStatus(
  wispServers: string[],
  onWisp: () => void,
  onDisk: () => void,
  onAudio: () => void,
  onUsb: () => void,
  usbUnavailable?: string,
): void {
  statusEl.removeAttribute("title");
  statusEl.innerHTML = '<span class="status-dot" title="alpine ready"></span><span class="status-text"></span>';
  const wispBtn = document.querySelector<HTMLButtonElement>(".status-wisp")!;
  wispTitle = `Wisp: ${wispServers.join(", ")}`;
  wispBtn.disabled = false;
  wispBtn.addEventListener("click", onWisp);
  const diskBtn = document.querySelector<HTMLButtonElement>(".status-disk")!;
  diskBtn.disabled = false;
  diskBtn.addEventListener("click", onDisk);
  const audioBtn = document.querySelector<HTMLButtonElement>(".status-audio")!;
  audioBtn.disabled = false;
  audioBtn.addEventListener("click", onAudio);
  const usbBtn = document.querySelector<HTMLButtonElement>(".status-usb")!;
  usbBtn.disabled = false;
  usbBtn.addEventListener("click", onUsb);
  if (usbUnavailable) {
    usbBtn.disabled = true;
    usbBtn.title = `USB unavailable: ${usbUnavailable}`;
  }
  applyWispIcon();
}
