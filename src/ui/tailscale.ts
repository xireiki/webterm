import type { TailscaleStatus } from "unkernel";
import { loginURL } from "../services/tailscale";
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
        return `exit node ${status.exitNode.selected} 不可用 (${status.exitNode.reason ?? "未知原因"})`;
      }
      return `已连接${status.addresses[0] ? ` ${status.addresses[0]}` : ""}`;
    case "needs-login":
      return "需要登录";
    case "needs-machine-auth":
      return "等待管理员批准";
    case "starting":
    case "connecting":
    case "idle":
      return "连接中";
    case "stopped":
      return "已停止";
    case "logged-out":
      return "已退出登录";
    default:
      return status.error ?? status.state;
  }
}

function refreshIcon(): void {
  if (!currentStatus && !currentError) {
    setTailscaleIcon("off", "");
    return;
  }
  const title = currentError || (currentStatus ? stateTitle(currentStatus) : "Tailscale 未启动");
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
    currentError = "登录服务器返回了无效的登录链接";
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
  currentError = `Tailscale 未启动: ${reason}`;
  refreshIcon();
}

export function tailscaleStatusLines(): string[] {
  const lines: string[] = [];
  if (currentError) lines.push(currentError);
  if (currentStatus) {
    lines.push(`Tailscale: ${stateTitle(currentStatus)}`);
    if (currentStatus.state === "running" || currentStatus.name || currentStatus.addresses.length) {
      if (currentStatus.name) lines.push(`名称: ${currentStatus.name}`);
      if (currentStatus.addresses.length) lines.push(`地址: ${currentStatus.addresses.join(", ")}`);
    }
    if (currentStatus.exitNode) {
      lines.push(
        currentStatus.exitNode.usable
          ? `Exit node: ${currentStatus.exitNode.selected} 已生效`
          : `Exit node: ${currentStatus.exitNode.selected} 不可用 (${currentStatus.exitNode.reason ?? "未知原因"})`,
      );
    }
    if (currentStatus.error) lines.push(`错误: ${currentStatus.error}`);
  } else if (!currentError) {
    lines.push("Tailscale: 尚未启动或未启用");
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
  const title = document.createElement("h3");
  title.textContent = "Tailscale 登录";
  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent = "在浏览器中打开以下链接，将此设备加入 tailnet。";
  const link = document.createElement("a");
  link.className = "ts-login-link";
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = url;
  const actions = document.createElement("div");
  actions.className = "fm-form-actions";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "关闭";
  close.addEventListener("click", () => dialog.close());
  actions.append(close);
  body.append(title, hint, link, actions);
  dialog.replaceChildren(body);
  if (!dialog.open) dialog.showModal();
}
