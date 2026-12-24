import { errorText } from "../domain/format";
import { t } from "../domain/i18n";
import { bindDialog, createDialogHeader } from "./dialog";
import { closeDialog } from "./motion";

let segmentedId = 0;

export function switchField(label: string, checked = false, disabled = false): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = document.createElement("label");
  wrap.className = "fm-switch";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("role", "switch");
  input.checked = checked;
  input.disabled = disabled;
  const span = document.createElement("span");
  span.className = "fm-switch-label";
  span.textContent = label;
  const track = document.createElement("span");
  track.className = "fm-switch-track";
  track.setAttribute("aria-hidden", "true");
  wrap.append(input, span, track);
  return { wrap, input };
}

export interface SegmentedField {
  wrap: HTMLElement;
  control: HTMLElement;
  inputs: HTMLInputElement[];
  value(): number;
  setValue(index: number): void;
}

export function segmentedField(
  label: string,
  options: readonly { label: string; title?: string }[],
  index: number,
): SegmentedField {
  const wrap = document.createElement("div");
  wrap.className = "fm-field fm-segmented";
  const labelEl = document.createElement("span");
  labelEl.className = "fm-field-label";
  labelEl.textContent = label;
  const side = document.createElement("div");
  side.className = "fm-segmented-side";
  const control = document.createElement("div");
  control.className = "fm-segmented-control";
  control.setAttribute("role", "radiogroup");
  control.setAttribute("aria-label", label);
  control.style.setProperty("--segmented-count", String(options.length));
  const thumb = document.createElement("span");
  thumb.className = "fm-segmented-thumb";
  thumb.setAttribute("aria-hidden", "true");
  control.append(thumb);
  const name = `fm-segmented-${++segmentedId}`;
  const inputs: HTMLInputElement[] = [];
  options.forEach((option, i) => {
    const item = document.createElement("label");
    item.className = "fm-segmented-option";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = name;
    input.value = String(i);
    if (option.title) input.title = option.title;
    const text = document.createElement("span");
    text.textContent = option.label;
    item.append(input, text);
    control.append(item);
    inputs.push(input);
  });
  side.append(control);
  wrap.append(labelEl, side);
  const syncIndex = (): void => {
    const checked = inputs.findIndex((input) => input.checked);
    if (checked >= 0) control.style.setProperty("--segmented-index", String(checked));
  };
  const setValue = (value: number): void => {
    const safe = Math.min(options.length - 1, Math.max(0, value));
    inputs.forEach((input, i) => {
      input.checked = i === safe;
    });
    syncIndex();
  };
  control.addEventListener("change", syncIndex);
  setValue(index);
  return {
    wrap,
    control,
    inputs,
    value: () => inputs.findIndex((input) => input.checked),
    setValue,
  };
}

export function rangeProgress(input: HTMLInputElement, ratio: number): void {
  const value = Math.min(1, Math.max(0, ratio));
  const target =
    input.parentElement?.classList.contains("fm-slider-track-wrap") ? input.parentElement : input;
  target.style.setProperty("--range-progress", `${value * 100}%`);
  target.style.setProperty("--slider-progress", String(value));
}

export interface SliderField {
  wrap: HTMLElement;
  row: HTMLElement;
  input: HTMLInputElement;
  output: HTMLOutputElement;
}

export function sliderField(
  label: string,
  options: { min: number; max: number; step?: number; value: number; output: string },
): SliderField {
  const wrap = document.createElement("label");
  wrap.className = "fm-field fm-slider";
  const span = document.createElement("span");
  span.className = "fm-field-label";
  const text = document.createElement("span");
  text.textContent = label;
  const output = document.createElement("output");
  output.textContent = options.output;
  span.append(text, output);
  const side = document.createElement("div");
  side.className = "fm-slider-side";
  const row = document.createElement("div");
  row.className = "fm-range-row";
  const trackWrap = document.createElement("span");
  trackWrap.className = "fm-slider-track-wrap";
  const track = document.createElement("span");
  track.className = "fm-slider-track";
  track.setAttribute("aria-hidden", "true");
  const knob = document.createElement("span");
  knob.className = "fm-slider-knob";
  track.append(knob);
  const input = document.createElement("input");
  input.type = "range";
  input.className = "fm-slider-input";
  input.min = String(options.min);
  input.max = String(options.max);
  input.step = String(options.step ?? 1);
  input.value = String(options.value);
  trackWrap.append(track, input);
  input.addEventListener("pointerdown", () => {
    trackWrap.classList.add("dragging");
    const stop = (): void => {
      trackWrap.classList.remove("dragging");
      window.removeEventListener("pointerup", stop, true);
      window.removeEventListener("pointercancel", stop, true);
    };
    window.addEventListener("pointerup", stop, true);
    window.addEventListener("pointercancel", stop, true);
  });
  row.append(trackWrap);
  side.append(row);
  wrap.append(span, side);
  rangeProgress(input, options.max > options.min ? (options.value - options.min) / (options.max - options.min) : 0);
  return { wrap, row, input, output };
}

export function textField(label: string, value = "", type = "text", placeholder = ""): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = document.createElement("label");
  wrap.className = "fm-field";
  const span = document.createElement("span");
  span.textContent = label;
  const input = document.createElement("input");
  input.type = type;
  input.value = value;
  input.placeholder = placeholder;
  input.autocomplete = "off";
  wrap.append(span, input);
  return { wrap, input };
}

export function textAreaField(label: string, value = "", placeholder = ""): { wrap: HTMLElement; input: HTMLTextAreaElement } {
  const wrap = document.createElement("label");
  wrap.className = "fm-field";
  const span = document.createElement("span");
  span.textContent = label;
  const input = document.createElement("textarea");
  input.value = value;
  input.placeholder = placeholder;
  input.spellcheck = false;
  wrap.append(span, input);
  return { wrap, input };
}

export function openDialogForm(
  dialog: HTMLDialogElement,
  title: string,
  body: HTMLElement,
  submitLabel: string,
  onSubmit: () => Promise<void>,
  hint?: string,
): void {
  const form = document.createElement("form");
  form.className = "fm-form";
  form.method = "dialog";
  const header = createDialogHeader(title, hint);
  const error = document.createElement("p");
  error.className = "fm-form-error";
  const actions = document.createElement("div");
  actions.className = "fm-form-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = t("common.cancel");
  cancel.addEventListener("click", () => closeDialog(dialog));
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "primary";
  submit.textContent = submitLabel;
  actions.append(cancel, submit);
  form.append(header, body, error, actions);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    error.textContent = "";
    submit.disabled = true;
    cancel.disabled = true;
    void (async () => {
      try {
        await onSubmit();
        closeDialog(dialog);
      } catch (err) {
        error.textContent = errorText(err);
        submit.disabled = false;
        cancel.disabled = false;
      }
    })();
  });
  dialog.replaceChildren(form);
  bindDialog(dialog);
  dialog.showModal();
}
