import { usbDeviceLabel, webUsb, webUsbBackend, webUsbBlocker, type UsbPortState } from "unkernel";
import { errorText } from "../domain/format";
import { t } from "../domain/i18n";
import type { KernelSession } from "../services/kernel";
import { bindDialog, createDialogHeader } from "./dialog";

function portLabel(state: UsbPortState): string {
  const info = state.info;
  if (info?.label) return info.label;
  if (info?.vendorId !== undefined) {
    return usbDeviceLabel({ vendorId: info.vendorId, productId: info.productId ?? 0, productName: info.productName });
  }
  return t("usb.port", { port: state.slot + 1 });
}

function portStatus(state: UsbPortState): string {
  if (state.phase === "opening") return t("usb.opening");
  if (state.error) return t("usb.error", { error: state.error });
  return state.phase === "connected" ? t("usb.connected") : t("usb.disconnected");
}

export function openUsbDialog(session: KernelSession): void {
  const dialog = document.querySelector<HTMLDialogElement>("#usb-op")!;
  if (dialog.open) return;

  const blocker = webUsbBlocker();
  const usb = session.usb;

  const form = document.createElement("div");
  form.className = "fm-form";
  const body = document.createElement("div");
  body.className = "fm-form-fields";
  const message = document.createElement("p");
  message.className = "usb-msg";
  const list = document.createElement("div");
  list.className = "usb-list";
  body.append(message, list);

  const actions = document.createElement("div");
  actions.className = "fm-form-actions";
  const connect = document.createElement("button");
  connect.type = "button";
  connect.className = "primary";
  connect.textContent = t("usb.connect");
  connect.disabled = !!blocker || !usb;
  actions.append(connect);

  form.append(
    createDialogHeader(t("usb.title"), t("usb.hint")),
    body,
    actions,
  );

  const setMessage = (text: string, isError = false): void => {
    message.textContent = text;
    message.classList.toggle("error", isError);
  };

  const render = (): void => {
    list.replaceChildren();
    const states = usb?.states.filter((s) => s.attached) ?? [];
    if (!states.length) {
      const empty = document.createElement("p");
      empty.className = "fm-hint";
      empty.textContent = t("usb.empty");
      list.append(empty);
      return;
    }
    for (const state of states) {
      const row = document.createElement("div");
      row.className = "usb-row";
      const text = document.createElement("div");
      text.className = "usb-row-text";
      const name = document.createElement("span");
      name.textContent = portLabel(state);
      const status = document.createElement("span");
      status.className = state.error ? "usb-status error" : "usb-status";
      status.textContent = portStatus(state);
      text.append(name, status);
      const detach = document.createElement("button");
      detach.type = "button";
      detach.textContent = t("usb.detach");
      detach.disabled = !usb;
      detach.addEventListener("click", () => {
        if (!usb) return;
        detach.disabled = true;
        void usb.detach(state.slot).catch((err) => setMessage(errorText(err), true));
      });
      row.append(text, detach);
      list.append(row);
    }
  };

  if (blocker) setMessage(t("usb.unsupported", { blocker }), true);
  else if (!usb) setMessage(t("usb.noController"), true);

  connect.addEventListener("click", () => {
    const api = webUsb();
    if (!api) {
      setMessage(blocker ?? t("usb.webusbUnsupported"), true);
      return;
    }
    if (!usb) {
      setMessage(t("usb.noController"), true);
      return;
    }
    setMessage("");
    connect.disabled = true;
    void (async () => {
      try {
        const device = await api.requestDevice({ filters: [] });
        await usb.attach(webUsbBackend(device));
        setMessage(t("usb.attached", { device: usbDeviceLabel(device) }));
      } catch (err) {
        if ((err as Error | undefined)?.name !== "NotFoundError") setMessage(errorText(err), true);
      } finally {
        connect.disabled = !!blocker;
        render();
      }
    })();
  });

  const off = usb?.onChange(() => render());
  dialog.addEventListener(
    "close",
    () => {
      off?.();
    },
    { once: true },
  );

  render();
  dialog.replaceChildren(form);
  bindDialog(dialog);
  dialog.showModal();
}
