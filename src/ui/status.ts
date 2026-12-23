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
  const button = statusEl.querySelector<HTMLButtonElement>(".status-wisp");
  if (!button) return;
  const parts = [wispTitle];
  if (tailscaleTitle) parts.push(`Tailscale: ${tailscaleTitle}`);
  button.title = parts.filter(Boolean).join("\n");
  button.classList.remove("tailscale-pending", "tailscale-ok", "tailscale-attention", "tailscale-error");
  if (tailscaleKind !== "off") button.classList.add(`tailscale-${tailscaleKind}`);
}

export function setAudioStatus(state: AudioOutState, muted: boolean): void {
  const button = statusEl.querySelector<HTMLButtonElement>(".status-audio");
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
  statusEl.innerHTML =
    '<span class="status-dot" title="alpine ready"></span>' +
    '<span class="status-text"></span>' +
    '<button class="status-audio" type="button" title="Audio" aria-label="Audio">' +
    '<svg viewBox="0 0 16 16" aria-hidden="true">' +
    '<path d="M2.5 6h2.5l3-2.5v9L5 10H2.5z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<path class="audio-waves" d="M10 5.5a3.5 3.5 0 0 1 0 5M12 3.6a6 6 0 0 1 0 8.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>' +
    '<path class="audio-mute" d="M10 5.5l4 5M14 5.5l-4 5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>' +
    "</svg></button>" +
    '<button class="status-usb" type="button" title="USB devices" aria-label="USB devices">' +
    '<svg viewBox="0 0 16 16" aria-hidden="true">' +
    '<path d="M8 13V3M8 5l-2.5-2V1.5M8 7l2.5-2V3.5M8 9l-2.5 2v1.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<rect x="6.5" y="1" width="3" height="2" rx="0.5" fill="currentColor"/>' +
    '<circle cx="8" cy="13" r="1.2" fill="currentColor"/>' +
    "</svg></button>" +
    '<button class="status-wisp" type="button" aria-label="Wisp servers">' +
    '<svg viewBox="0 0 16 16" aria-hidden="true">' +
    '<circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    '<path d="M2 8h12M8 2c2 1.8 2.8 3.8 2.8 6S10 12.2 8 14M8 2c-2 1.8-2.8 3.8-2.8 6S6 12.2 8 14" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    "</svg></button>" +
    '<button class="status-disk" type="button" title="disk persisted" aria-label="Browse disk files">' +
    '<svg viewBox="0 0 16 16" aria-hidden="true">' +
    '<rect x="1.5" y="1.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    '<path d="M4.5 1.5v4h7v-4M4.5 14.5v-5h7v5" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    "</svg></button>";
  const wispBtn = statusEl.querySelector<HTMLButtonElement>(".status-wisp")!;
  wispTitle = `Wisp: ${wispServers.join(", ")}`;
  wispBtn.addEventListener("click", onWisp);
  statusEl.querySelector<HTMLButtonElement>(".status-disk")!.addEventListener("click", onDisk);
  statusEl.querySelector<HTMLButtonElement>(".status-audio")!.addEventListener("click", onAudio);
  const usbBtn = statusEl.querySelector<HTMLButtonElement>(".status-usb")!;
  usbBtn.addEventListener("click", onUsb);
  if (usbUnavailable) {
    usbBtn.disabled = true;
    usbBtn.title = `USB unavailable: ${usbUnavailable}`;
  }
  applyWispIcon();
}
