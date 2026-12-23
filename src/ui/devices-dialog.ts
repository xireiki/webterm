import type { DeviceSettings } from "../domain/devices";
import type { AudioInState, CameraState } from "../services/kernel";
import { bindDialog, createDialogHeader } from "./dialog";

export interface DeviceStates {
  microphone?: AudioInState;
  camera?: CameraState;
}

export interface DevicesDialogOptions {
  settings: DeviceSettings;
  states: () => DeviceStates;
  onSave: (settings: DeviceSettings) => void;
  onRetryMicrophone: () => void;
  onRetryCamera: () => void;
  subscribe: (listener: () => void) => () => void;
}

const LABELS: readonly [keyof DeviceSettings, string][] = [
  ["display", "Display"],
  ["gl", "Guest GL"],
  ["vk", "Guest Vulkan"],
  ["sound", "Sound"],
  ["microphone", "Microphone"],
  ["camera", "Camera"],
];

function microphoneLabel(state: AudioInState | undefined): string {
  switch (state) {
    case "asking":
      return "等待授权";
    case "waiting":
      return "已授权，点击页面后开始录音";
    case "running":
      return "正在录音";
    case "denied":
      return "授权被拒绝，可在浏览器设置中允许后重试";
    case "unavailable":
      return "不可用（浏览器不支持或无麦克风）";
    case "closed":
      return "已关闭";
    case "idle":
      return "未使用";
    default:
      return "未启用";
  }
}

function cameraLabel(state: CameraState | undefined): string {
  switch (state) {
    case "asking":
      return "等待授权";
    case "running":
      return "正在取流";
    case "denied":
      return "授权被拒绝，可在浏览器设置中允许后重试";
    case "unavailable":
      return "不可用（浏览器不支持或无摄像头）";
    case "closed":
      return "已关闭";
    case "idle":
      return "未使用";
    default:
      return "未启用";
  }
}

function checkboxField(label: string, checked: boolean, disabled = false): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = document.createElement("label");
  wrap.className = "fm-check";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  input.disabled = disabled;
  const span = document.createElement("span");
  span.textContent = label;
  wrap.append(input, span);
  return { wrap, input };
}

export function openDevicesDialog(options: DevicesDialogOptions): void {
  const dialog = document.querySelector<HTMLDialogElement>("#devices-op")!;
  if (dialog.open) return;

  const current: DeviceSettings = { ...options.settings };
  const headers = createDialogHeader("设备");
  const body = document.createElement("div");
  body.className = "fm-form-fields";

  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent = "缺少的浏览器权限会在 guest 首次使用设备时请求。设备开关保存后页面会重新加载以重启内核。";

  const inputs = new Map<keyof DeviceSettings, HTMLInputElement>();
  for (const [key, label] of LABELS) {
    const field = checkboxField(label, current[key]);
    inputs.set(key, field.input);
    body.append(field.wrap);
  }

  const status = document.createElement("div");
  status.className = "device-status";

  const micRow = document.createElement("div");
  micRow.className = "device-status-row";
  const micText = document.createElement("span");
  const micRetry = document.createElement("button");
  micRetry.type = "button";
  micRetry.textContent = "重试授权";
  micRetry.addEventListener("click", () => options.onRetryMicrophone());
  micRow.append(micText, micRetry);

  const camRow = document.createElement("div");
  camRow.className = "device-status-row";
  const camText = document.createElement("span");
  const camRetry = document.createElement("button");
  camRetry.type = "button";
  camRetry.textContent = "重试授权";
  camRetry.addEventListener("click", () => options.onRetryCamera());
  camRow.append(camText, camRetry);

  status.append(micRow, camRow);

  const renderStatus = (): void => {
    const states = options.states();
    const micState = states.microphone;
    const camState = states.camera;
    micText.textContent = `Microphone：${microphoneLabel(micState)}`;
    camText.textContent = `Camera：${cameraLabel(camState)}`;
    micRetry.hidden = micState !== "denied" && micState !== "unavailable";
    camRetry.hidden = camState !== "denied" && camState !== "unavailable";
    micText.title = micState ?? "";
    camText.title = camState ?? "";
  };
  renderStatus();

  const unsubscribe = options.subscribe(renderStatus);
  dialog.addEventListener(
    "close",
    () => {
      unsubscribe();
    },
    { once: true },
  );

  const actions = document.createElement("div");
  actions.className = "fm-form-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "取消";
  cancel.addEventListener("click", () => dialog.close());
  const save = document.createElement("button");
  save.type = "button";
  save.className = "primary";
  save.textContent = "保存并重启";
  save.addEventListener("click", () => {
    for (const [key, input] of inputs) current[key] = input.checked;
    options.onSave({ ...current });
    location.reload();
  });
  actions.append(cancel, save);

  const form = document.createElement("div");
  form.className = "fm-form";
  form.append(headers, body, hint, status, actions);
  dialog.replaceChildren(form);
  bindDialog(dialog);
  dialog.showModal();
}
