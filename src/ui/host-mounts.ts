import { errorText } from "../domain/format";
import { t } from "../domain/i18n";
import type { HostMountStatus, HostMountView } from "../services/host-mounts";
import { bindDialog, createDialogHeader } from "./dialog";
import { switchField, textField } from "./form";

export interface HostMountsController {
  readonly supported: boolean;
  list(): Promise<HostMountView[]>;
  add(target: string, readOnly: boolean): Promise<HostMountView | null>;
  mount(id: string): Promise<HostMountView>;
  unmount(id: string): Promise<HostMountView>;
  authorize(id: string): Promise<HostMountView>;
  remove(id: string): Promise<void>;
  subscribe(listener: () => void): () => void;
}

function statusLabel(status: HostMountStatus): string {
  switch (status) {
    case "mounted":
      return t("hostMounts.statusMounted");
    case "unmounted":
      return t("hostMounts.statusUnmounted");
    case "needs-permission":
      return t("hostMounts.statusNeedsPermission");
    case "pending":
      return t("hostMounts.statusPending");
    default:
      return t("hostMounts.statusError");
  }
}

export function openHostMountsDialog(controller: HostMountsController): void {
  const dialog = document.querySelector<HTMLDialogElement>("#host-mounts-op");
  if (!dialog || dialog.open) return;

  const form = document.createElement("div");
  form.className = "fm-form";
  const body = document.createElement("div");
  body.className = "fm-form-fields hm-wrap";
  const listEl = document.createElement("div");
  listEl.className = "hm-list";
  const targetField = textField(t("hostMounts.target"), "", "text", t("hostMounts.targetPlaceholder"));
  const readOnly = switchField(t("hostMounts.readOnly"), false);
  const msgEl = document.createElement("p");
  msgEl.className = "hm-msg";

  if (!controller.supported) {
    const unsupported = document.createElement("p");
    unsupported.className = "fm-hint";
    unsupported.textContent = t("hostMounts.unsupported");
    body.append(unsupported);
  }
  body.append(listEl, targetField.wrap, readOnly.wrap);

  const actions = document.createElement("div");
  actions.className = "fm-form-actions";
  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "primary";
  addBtn.textContent = t("hostMounts.add");
  addBtn.disabled = !controller.supported;
  actions.append(addBtn);

  form.append(createDialogHeader(t("hostMounts.title"), t("hostMounts.hint")), body, msgEl, actions);
  dialog.replaceChildren(form);
  bindDialog(dialog);

  const setMsg = (text: string, error = false): void => {
    msgEl.textContent = text;
    msgEl.classList.toggle("error", error);
  };

  let renderToken = 0;
  const renderList = async (): Promise<void> => {
    const token = ++renderToken;
    let entries: HostMountView[];
    try {
      entries = await controller.list();
    } catch (err) {
      if (token === renderToken) setMsg(errorText(err), true);
      return;
    }
    if (token !== renderToken) return;
    listEl.replaceChildren();
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "fm-hint";
      empty.textContent = t("hostMounts.empty");
      listEl.append(empty);
      return;
    }
    for (const entry of entries) {
      const item = document.createElement("div");
      item.className = "hm-item";
      const head = document.createElement("div");
      head.className = "hm-head";
      const name = document.createElement("span");
      name.className = "hm-name";
      name.textContent = entry.name;
      const target = document.createElement("span");
      target.className = "hm-target";
      target.textContent = entry.target;
      head.append(name, target);

      const meta = document.createElement("div");
      meta.className = "hm-meta";
      const state = document.createElement("span");
      state.className = "hm-state";
      state.dataset.status = entry.status;
      state.textContent = `${statusLabel(entry.status)}${entry.readOnly ? ` · ${t("hostMounts.readOnly")}` : ""}`;
      const itemActions = document.createElement("div");
      itemActions.className = "hm-actions";
      meta.append(state, itemActions);
      item.append(head, meta);

      if (entry.message) {
        const message = document.createElement("p");
        message.className = "fm-hint hm-message";
        message.textContent = entry.message;
        item.append(message);
      }

      const addAction = (label: string, run: () => Promise<void>, disabled = false): void => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.disabled = disabled;
        button.addEventListener("click", () => {
          button.disabled = true;
          setMsg("");
          void (async () => {
            try {
              await run();
            } catch (err) {
              setMsg(errorText(err), true);
            } finally {
              await renderList();
            }
          })();
        });
        itemActions.append(button);
      };

      if (entry.status === "needs-permission") {
        addAction(
          t("hostMounts.authorize"),
          async () => {
            const view = await controller.authorize(entry.id);
            if (view.status !== "mounted" && view.message) setMsg(view.message, true);
          },
        );
      } else if (entry.status === "mounted") {
        addAction(
          t("hostMounts.unmount"),
          async () => {
            const view = await controller.unmount(entry.id);
            if (view.status === "mounted" && view.message) setMsg(view.message, true);
          },
        );
      } else {
        addAction(
          t("hostMounts.mount"),
          async () => {
            const view = await controller.mount(entry.id);
            if (view.status !== "mounted" && view.message) setMsg(view.message, true);
          },
          entry.status === "pending",
        );
      }
      addAction(t("hostMounts.remove"), async () => {
        await controller.remove(entry.id);
      });
      listEl.append(item);
    }
  };

  addBtn.addEventListener("click", () => {
    const target = targetField.input.value;
    const read = readOnly.input.checked;
    addBtn.disabled = true;
    setMsg("");
    void (async () => {
      try {
        const view = await controller.add(target, read);
        if (view) {
          targetField.input.value = "";
          if (view.status !== "mounted" && view.message) setMsg(view.message, true);
        }
      } catch (err) {
        setMsg(errorText(err), true);
      } finally {
        addBtn.disabled = !controller.supported;
        await renderList();
      }
    })();
  });

  const unsubscribe = controller.subscribe(() => {
    if (dialog.open) void renderList();
  });
  dialog.addEventListener(
    "close",
    () => {
      unsubscribe();
      renderToken++;
    },
    { once: true },
  );

  void renderList();
  dialog.showModal();
}
