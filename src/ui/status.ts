const statusEl = document.querySelector<HTMLElement>("#status")!;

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

export function renderReadyStatus(wispServers: string[], onWisp: () => void, onDisk: () => void): void {
  statusEl.removeAttribute("title");
  statusEl.innerHTML =
    '<span class="status-dot" title="alpine ready"></span>' +
    '<span class="status-text"></span>' +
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
  wispBtn.title = `Wisp: ${wispServers.join(", ")}`;
  wispBtn.addEventListener("click", onWisp);
  statusEl.querySelector<HTMLButtonElement>(".status-disk")!.addEventListener("click", onDisk);
}
