import type { TailscaleStatus } from "unkernel";
import { t } from "../domain/i18n";
import { loginURL } from "../services/tailscale";
import { bindDialog, createDialogHeader } from "./dialog";
import { onLocaleChange } from "./i18n";
import { setTailscaleIcon, type TailscaleIconKind } from "./status";

let currentStatus: TailscaleStatus | null = null;
let currentAuthURL: string | null = null;
let currentError = "";
let shownAuthURL = "";

function iconKind(status: TailscaleStatus | null): TailscaleIconKind {
  if (!status) return "off";
  if (status.state === "running") {
    return status.exitNode && !status.exitNode.usable ? "attention" : "ok";
  }
  if (status.state === "needs-login" || status.state === "needs-machine-auth") return "attention";
  if (status.state === "starting" || status.state === "connecting" || status.state === "idle") return "pending";
  if (status.state === "stopped" || status.state === "logged-out") return "off";
  return "error";
}

function stateTitle(status: TailscaleStatus): string {
  switch (status.state) {
    case "running":
      if (status.exitNode && !status.exitNode.usable) {
        return t("tailscale.exitNodeUnavailable", {
          node: status.exitNode.selected,
          reason: status.exitNode.reason ?? t("machine.cpuLimit.unknown"),
        });
      }
      return status.addresses[0]
        ? t("tailscale.connectedAddress", { address: status.addresses[0] })
        : t("tailscale.connected");
    case "needs-login":
      return t("tailscale.needsLogin");
    case "needs-machine-auth":
      return t("tailscale.needsMachineAuth");
    case "starting":
    case "connecting":
    case "idle":
      return t("tailscale.connecting");
    case "stopped":
      return t("tailscale.stopped");
    case "logged-out":
      return t("tailscale.loggedOut");
    default:
      return status.error ?? status.state;
  }
}

function refreshIcon(): void {
  if (!currentStatus && !currentError) {
    setTailscaleIcon("off", "");
    return;
  }
  const title = currentError || (currentStatus ? stateTitle(currentStatus) : t("tailscale.notStarted"));
  setTailscaleIcon(iconKind(currentStatus), title);
}

export function setTailscaleStatus(status: TailscaleStatus): void {
  currentStatus = status;
  currentError = "";
  if (status.state === "needs-login") {
    currentAuthURL = status.authURL ? loginURL(status.authURL) : currentAuthURL;
  } else {
    currentAuthURL = null;
  }
  refreshIcon();
}

export function setTailscaleAuthURL(value: string): void {
  const url = loginURL(value);
  if (!url) {
    currentError = t("tailscale.invalidLoginURL");
    refreshIcon();
    return;
  }
  currentAuthURL = url;
  currentError = "";
  refreshIcon();
  if (url !== shownAuthURL) {
    shownAuthURL = url;
    showLoginDialog(url);
  }
}

export function setTailscaleUnavailable(reason: string): void {
  currentStatus = null;
  currentAuthURL = null;
  currentError = t("tailscale.unavailable", { reason });
  refreshIcon();
}

export function tailscaleStatusLines(): string[] {
  const lines: string[] = [];
  if (currentError) lines.push(currentError);
  if (currentStatus) {
    lines.push(`Tailscale: ${stateTitle(currentStatus)}`);
    if (currentStatus.state === "running" || currentStatus.name || currentStatus.addresses.length) {
      if (currentStatus.name) lines.push(t("tailscale.name", { name: currentStatus.name }));
      if (currentStatus.addresses.length) {
        lines.push(t("tailscale.addresses", { addresses: currentStatus.addresses.join(", ") }));
      }
    }
    if (currentStatus.exitNode) {
      lines.push(
        currentStatus.exitNode.usable
          ? t("tailscale.exitNodeActive", { node: currentStatus.exitNode.selected })
          : t("tailscale.exitNodeFailed", {
              node: currentStatus.exitNode.selected,
              reason: currentStatus.exitNode.reason ?? t("machine.cpuLimit.unknown"),
            }),
      );
    }
    if (currentStatus.error) lines.push(t("tailscale.error", { error: currentStatus.error }));
  } else if (!currentError) {
    lines.push(t("tailscale.inactive"));
  }
  return lines;
}

export function currentTailscaleAuthURL(): string | null {
  return currentAuthURL;
}

function showLoginDialog(url: string): void {
  const dialog = document.querySelector<HTMLDialogElement>("#tailscale-op")!;
  const body = document.createElement("div");
  body.className = "fm-form";
  const fields = document.createElement("div");
  fields.className = "fm-form-fields";
  const link = document.createElement("a");
  link.className = "ts-login-link";
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = url;
  fields.append(link);
  body.append(createDialogHeader(t("common.tailscaleLogin"), t("tailscale.loginHint")), fields);
  dialog.replaceChildren(body);
  bindDialog(dialog);
  if (!dialog.open) dialog.showModal();
}

onLocaleChange(() => refreshIcon());
