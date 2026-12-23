import {
  hasSavedTailscaleAuthKey,
  isTailscaleServer,
  loadTailscaleSettings,
  saveTailscaleSettings,
  savedTailscaleExitNode,
} from "../services/tailscale";
import { isWispAddress, loadWispServers, saveWispServers } from "../services/wisp";
import { openDialogForm, textAreaField, textField } from "./form";
import { currentTailscaleAuthURL, tailscaleStatusLines } from "./tailscale";

function checkboxField(label: string, checked = false): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = document.createElement("label");
  wrap.className = "fm-check";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = checked;
  const span = document.createElement("span");
  span.textContent = label;
  wrap.append(input, span);
  return { wrap, input };
}

export function openWispDialog(): void {
  const dialog = document.querySelector<HTMLDialogElement>("#wisp-op")!;
  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent = "每行一个地址，留空恢复默认。保存后页面会重新加载以重启内核。";
  const wispField = textAreaField("Wisp 代理地址", loadWispServers().join("\n"));

  const title = document.createElement("h4");
  title.className = "fm-section-title";
  title.textContent = "Tailscale";
  const tsHint = document.createElement("p");
  tsHint.className = "fm-hint";
  tsHint.textContent =
    "启用后 guest 加入 tailnet，可通过 100.x 地址或 MagicDNS 名称访问 tailnet 设备，其他流量仍走 Wisp；选择 exit node 时，其他流量改走该节点。";
  const settings = loadTailscaleSettings();
  const enabled = checkboxField("启用 Tailscale", settings.enabled);
  const controlURL = textField("登录服务器", settings.controlURL, "text", "留空使用 Tailscale 官方服务器");
  const controlPublicKey = textField("登录服务器公钥（headscale）", settings.controlPublicKey, "text", "mkey:…");
  const authPlaceholder = hasSavedTailscaleAuthKey(settings.controlURL)
    ? "已保存，留空继续使用"
    : "tskey-auth-…（留空使用交互登录）";
  const authKey = textField("Auth key", "", "password", authPlaceholder);
  controlURL.input.addEventListener("input", () => {
    authKey.input.placeholder = hasSavedTailscaleAuthKey(controlURL.input.value)
      ? "已保存，留空继续使用"
      : "tskey-auth-…（留空使用交互登录）";
  });
  const hostname = textField("主机名", settings.hostname, "text", "webterm");
  const exitNode = textField("Exit node", savedTailscaleExitNode(settings.controlURL), "text", "设备名称或 100.x 地址（可选）");
  const acceptRoutes = checkboxField("接受子网路由", settings.acceptRoutes);
  const forget = checkboxField("忘记此设备（清除保存的节点身份和 auth key）");
  const authNote = document.createElement("p");
  authNote.className = "fm-hint";
  authNote.textContent = "Auth key 仅保存在当前浏览器，用于下一次登录，授权成功后自动删除。";

  const status = document.createElement("div");
  status.className = "fm-hint ts-status";
  const lines = tailscaleStatusLines();
  lines.forEach((line, index) => {
    if (index) status.append(document.createElement("br"));
    status.append(line);
  });
  const authURL = currentTailscaleAuthURL();
  if (authURL) {
    status.append(document.createElement("br"));
    const link = document.createElement("a");
    link.className = "ts-login-link";
    link.href = authURL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "打开 Tailscale 登录链接";
    status.append(link);
  }

  const body = document.createElement("div");
  body.className = "fm-form-fields";
  body.append(
    hint,
    wispField.wrap,
    title,
    tsHint,
    enabled.wrap,
    controlURL.wrap,
    controlPublicKey.wrap,
    authKey.wrap,
    authNote,
    hostname.wrap,
    exitNode.wrap,
    acceptRoutes.wrap,
    forget.wrap,
    status,
  );
  openDialogForm(dialog, "网络", body, "保存", async () => {
    const servers = wispField.input.value.split(/[\s,]+/).filter(Boolean);
    for (const server of servers) {
      if (!isWispAddress(server)) throw new Error(`无效的 Wisp 地址: ${server}`);
    }
    if (!isTailscaleServer(controlURL.input.value)) {
      throw new Error(`无效的登录服务器地址: ${controlURL.input.value.trim()}`);
    }
    saveWispServers(servers);
    saveTailscaleSettings(
      {
        enabled: enabled.input.checked,
        controlURL: controlURL.input.value,
        controlPublicKey: controlPublicKey.input.value,
        hostname: hostname.input.value,
        acceptRoutes: acceptRoutes.input.checked,
      },
      {
        authKey: authKey.input.value,
        exitNode: exitNode.input.value,
        forgetDevice: forget.input.checked,
      },
    );
    location.reload();
  });
}
