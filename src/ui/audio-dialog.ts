import type { AudioSettings } from "../domain/audio";
import type { AudioOutState } from "../services/kernel";
import { saveAudioSettings } from "../services/audio";
import { bindDialog, createDialogHeader } from "./dialog";

export interface AudioDialogOptions {
  settings: AudioSettings;
  state: AudioOutState;
  onApply: (settings: AudioSettings) => void;
}

function stateLabel(state: AudioOutState, muted: boolean): string {
  if (state === "unavailable") return "此浏览器不支持音频";
  if (state === "closed") return "音频已关闭";
  if (muted) return "已静音（播放时不会有声音）";
  if (state === "waiting") return "有声音待播放，点击页面或顶栏音频按钮后开始";
  if (state === "running") return "正在播放";
  return "音频就绪，等待 guest 播放声音";
}

function volumeField(volume: number): {
  wrap: HTMLElement;
  row: HTMLElement;
  input: HTMLInputElement;
  output: HTMLOutputElement;
} {
  const wrap = document.createElement("label");
  wrap.className = "fm-field";
  const span = document.createElement("span");
  span.textContent = "音量";
  const row = document.createElement("div");
  row.className = "audio-volume-row";
  const input = document.createElement("input");
  input.type = "range";
  input.min = "0";
  input.max = "100";
  input.step = "1";
  input.value = String(Math.round(volume * 100));
  const output = document.createElement("output");
  output.textContent = `${input.value}%`;
  wrap.style.setProperty("--audio-volume", `${input.value}%`);
  row.append(input, output);
  wrap.append(span, row);
  return { wrap, row, input, output };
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

  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent = "修改立即生效并保存到当前浏览器。";

  const field = volumeField(current.volume);
  const muteBtn = muteButton();
  field.row.prepend(muteBtn);

  const syncMute = (): void => {
    const label = current.muted ? "取消静音" : "静音";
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
    current.volume = Number(field.input.value) / 100;
    field.output.textContent = `${field.input.value}%`;
    field.wrap.style.setProperty("--audio-volume", `${field.input.value}%`);
    apply();
  });
  muteBtn.addEventListener("click", () => {
    current.muted = !current.muted;
    syncMute();
    apply();
  });

  body.append(hint, field.wrap, status);
  form.append(createDialogHeader("音频设置"), body);
  dialog.replaceChildren(form);
  bindDialog(dialog);
  dialog.showModal();
}
