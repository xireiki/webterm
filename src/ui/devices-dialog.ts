import type { DeviceSettings } from "../domain/devices";
import { t, type MessageKey } from "../domain/i18n";
import type { AudioInState, CameraState } from "../services/kernel";
import { bindDialog, createDialogHeader } from "./dialog";
import { closeDialog } from "./motion";
import { switchField } from "./form";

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

const LABEL_KEYS: readonly [keyof DeviceSettings, MessageKey][] = [
  ["display", "devices.display"],
  ["gl", "devices.gl"],
  ["vk", "devices.vk"],
  ["sound", "devices.sound"],
  ["microphone", "devices.microphone"],
  ["camera", "devices.camera"],
];

function microphoneLabel(state: AudioInState | undefined): string {
  switch (state) {
    case "asking":
      return t("devices.mic.asking");
    case "waiting":
      return t("devices.mic.waiting");
    case "running":
      return t("devices.mic.running");
    case "denied":
      return t("devices.mic.denied");
    case "unavailable":
      return t("devices.mic.unavailable");
    case "closed":
      return t("devices.closed");
    case "idle":
      return t("devices.idle");
    default:
      return t("devices.disabled");
  }
}

function cameraLabel(state: CameraState | undefined): string {
  switch (state) {
    case "asking":
      return t("devices.mic.asking");
    case "running":
      return t("devices.cam.running");
    case "denied":
      return t("devices.mic.denied");
    case "unavailable":
      return t("devices.cam.unavailable");
    case "closed":
      return t("devices.closed");
    case "idle":
      return t("devices.idle");
    default:
      return t("devices.disabled");
  }
}

export function openDevicesDialog(options: DevicesDialogOptions): void {
  const dialog = document.querySelector<HTMLDialogElement>("#devices-op")!;
  if (dialog.open) return;

  const current: DeviceSettings = { ...options.settings };
  const headers = createDialogHeader(t("devices.title"), t("devices.hint"));
  const body = document.createElement("div");
  body.className = "fm-form-fields";

  const inputs = new Map<keyof DeviceSettings, HTMLInputElement>();
  for (const [key, labelKey] of LABEL_KEYS) {
    const field = switchField(t(labelKey), current[key]);
    field.input.addEventListener("change", () => {
      current[key] = field.input.checked;
      options.onSave({ ...current });
    });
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
  micRetry.textContent = t("devices.retry");
  micRetry.addEventListener("click", () => options.onRetryMicrophone());
  micRow.append(micText, micRetry);

  const camRow = document.createElement("div");
  camRow.className = "device-status-row";
  const camText = document.createElement("span");
  const camRetry = document.createElement("button");
  camRetry.type = "button";
  camRetry.textContent = t("devices.retry");
  camRetry.addEventListener("click", () => options.onRetryCamera());
  camRow.append(camText, camRetry);

  status.append(micRow, camRow);
  body.append(status);

  const renderStatus = (): void => {
    const states = options.states();
    const micState = states.microphone;
    const camState = states.camera;
    micText.textContent = t("devices.micStatus", { state: microphoneLabel(micState) });
    camText.textContent = t("devices.camStatus", { state: cameraLabel(camState) });
    micRetry.hidden = micState !== "denied" && micState !== "unavailable";
    camRetry.hidden = camState !== "denied" && camState !== "unavailable";
    micText.title = micState ?? "";
    camText.title = camState ?? "";
    const showMic = !!micState && micState !== "idle" && micState !== "closed";
    const showCam = !!camState && camState !== "idle" && camState !== "closed";
    micRow.hidden = !showMic;
    camRow.hidden = !showCam;
    status.hidden = !showMic && !showCam;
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
  cancel.textContent = t("common.close");
  cancel.addEventListener("click", () => closeDialog(dialog));
  const save = document.createElement("button");
  save.type = "button";
  save.className = "primary";
  save.textContent = t("devices.restart");
  save.addEventListener("click", () => {
    for (const [key, input] of inputs) current[key] = input.checked;
    options.onSave({ ...current });
    location.reload();
  });
  actions.append(cancel, save);

  const form = document.createElement("div");
  form.className = "fm-form";
  form.append(headers, body, actions);
  dialog.replaceChildren(form);
  bindDialog(dialog);
  dialog.showModal();
}
