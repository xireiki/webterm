import { errorText } from "../domain/format";
import { bindDialog, createDialogHeader } from "./dialog";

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
): void {
  const form = document.createElement("form");
  form.className = "fm-form";
  form.method = "dialog";
  const header = createDialogHeader(title);
  const error = document.createElement("p");
  error.className = "fm-form-error";
  const actions = document.createElement("div");
  actions.className = "fm-form-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "取消";
  cancel.addEventListener("click", () => dialog.close());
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
        dialog.close();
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
