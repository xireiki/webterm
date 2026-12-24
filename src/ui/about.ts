import { t } from "../domain/i18n";
import { APP_VERSION } from "../domain/version";
import { bindDialog, createDialogHeader } from "./dialog";

const GITHUB_URL = "https://github.com/xireiki/webterm";

export function openAboutDialog(): void {
  const dialog = document.querySelector<HTMLDialogElement>("#about-op");
  if (!dialog || dialog.open) return;

  const body = document.createElement("div");
  body.className = "fm-form-fields about-fields";

  const description = document.createElement("p");
  description.className = "fm-hint about-desc";
  description.textContent = t("about.description");

  const list = document.createElement("dl");
  list.className = "about-list";
  const addRow = (label: string, value: string | Node): void => {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    if (typeof value === "string") dd.textContent = value;
    else dd.append(value);
    list.append(dt, dd);
  };
  addRow(t("about.project"), "webterm");
  addRow(t("about.version"), `v${APP_VERSION}`);
  addRow(t("about.license"), "GPL-3.0-only");
  const link = document.createElement("a");
  link.href = GITHUB_URL;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "github.com/xireiki/webterm";
  addRow(t("about.github"), link);

  body.append(description, list);
  const form = document.createElement("div");
  form.className = "fm-form";
  form.append(createDialogHeader(t("about.title")), body);
  dialog.replaceChildren(form);
  bindDialog(dialog);
  dialog.showModal();
}
