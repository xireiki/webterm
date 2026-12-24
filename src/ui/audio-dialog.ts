import type { AudioSettings } from "../domain/audio";
import { t } from "../domain/i18n";
import type { AudioOutState } from "../services/kernel";
import { saveAudioSettings } from "../services/audio";
import { bindDialog, createDialogHeader } from "./dialog";
import { rangeProgress, sliderField } from "./form";

export interface AudioDialogOptions {
  settings: AudioSettings;
  state: AudioOutState;
  onApply: (settings: AudioSettings) => void;
}

function stateLabel(state: AudioOutState, muted: boolean): string {
  if (state === "unavailable") return t("audio.unavailable");
  if (state === "closed") return t("audio.closed");
  if (muted) return t("audio.mutedState");
  if (state === "waiting") return t("audio.waiting");
  if (state === "running") return t("audio.running");
  return t("audio.ready");
}

function muteButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "audio-mute-btn";
  button.innerHTML =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6h2.5l3-2.5v9L5 10H2.5z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path class="audio-waves" d="M10 5.5a3.5 3.5 0 0 1 0 5M12 3.6a6 6 0 0 1 0 8.8" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path class="audio-mute" d="M10 5.5l4 5M14 5.5l-4 5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';
  return button;
}

export function openAudioDialog(options: AudioDialogOptions): void {
  const dialog = document.querySelector<HTMLDialogElement>("#audio-op")!;
  if (dialog.open) return;

  const current: AudioSettings = { ...options.settings };
  const form = document.createElement("div");
  form.className = "fm-form";
  const body = document.createElement("div");
  body.className = "fm-form-fields";

  const volume = Math.round(current.volume * 100);
  const field = sliderField(t("audio.volume"), { min: 0, max: 100, value: volume, output: `${volume}%` });
  field.input.setAttribute("aria-valuetext", `${volume}%`);
  const muteBtn = muteButton();
  field.row.prepend(muteBtn);

  const syncMute = (): void => {
    const label = current.muted ? t("audio.unmute") : t("audio.mute");
    muteBtn.title = label;
    muteBtn.setAttribute("aria-label", label);
    muteBtn.setAttribute("aria-pressed", String(current.muted));
    muteBtn.classList.toggle("muted", current.muted);
  };
  syncMute();

  const status = document.createElement("p");
  status.className = "fm-hint audio-status";
  const renderStatus = (): void => {
    status.textContent = stateLabel(options.state, current.muted);
  };
  renderStatus();

  const apply = (): void => {
    options.onApply({ ...current });
    saveAudioSettings(current);
    renderStatus();
  };

  field.input.addEventListener("input", () => {
    const value = Number(field.input.value);
    current.volume = value / 100;
    field.output.textContent = `${value}%`;
    field.input.setAttribute("aria-valuetext", `${value}%`);
    rangeProgress(field.input, value / 100);
    apply();
  });
  muteBtn.addEventListener("click", () => {
    current.muted = !current.muted;
    syncMute();
    apply();
  });

  body.append(field.wrap, status);
  form.append(createDialogHeader(t("common.audioSettings"), t("audio.hint")), body);
  dialog.replaceChildren(form);
  bindDialog(dialog);
  dialog.showModal();
}
