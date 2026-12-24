import { t } from "../domain/i18n";
import {
  hasSavedTailscaleAuthKey,
  isTailscaleServer,
  loadTailscaleSettings,
  saveTailscaleSettings,
  savedTailscaleExitNode,
} from "../services/tailscale";
import { isWispAddress, loadWispServers, saveWispServers } from "../services/wisp";
import { openDialogForm, switchField, textAreaField, textField } from "./form";
import { currentTailscaleAuthURL, tailscaleStatusLines } from "./tailscale";

export function openWispDialog(): void {
  const dialog = document.querySelector<HTMLDialogElement>("#wisp-op")!;
  const wispField = textAreaField(t("network.wispAddress"), loadWispServers().join("\n"));

  const title = document.createElement("h4");
  title.className = "fm-section-title";
  title.textContent = "Tailscale";
  const tsHint = document.createElement("p");
  tsHint.className = "fm-hint";
  tsHint.textContent = t("network.tailscaleHint");
  const settings = loadTailscaleSettings();
  const enabled = switchField(t("network.enableTailscale"), settings.enabled);
  const controlURL = textField(t("network.controlURL"), settings.controlURL, "text", t("network.controlURLPlaceholder"));
  const controlPublicKey = textField(t("network.controlPublicKey"), settings.controlPublicKey, "text", "mkey:…");
  const authPlaceholder = hasSavedTailscaleAuthKey(settings.controlURL)
    ? t("network.authKeySaved")
    : t("network.authKeyPlaceholder");
  const authKey = textField(t("network.authKey"), "", "password", authPlaceholder);
  controlURL.input.addEventListener("input", () => {
    authKey.input.placeholder = hasSavedTailscaleAuthKey(controlURL.input.value)
      ? t("network.authKeySaved")
      : t("network.authKeyPlaceholder");
  });
  const hostname = textField(t("network.hostname"), settings.hostname, "text", "webterm");
  const exitNode = textField(
    t("network.exitNode"),
    savedTailscaleExitNode(settings.controlURL),
    "text",
    t("network.exitNodePlaceholder"),
  );
  const acceptRoutes = switchField(t("network.acceptRoutes"), settings.acceptRoutes);
  const persistSwitches = (): void => {
    const latest = loadTailscaleSettings();
    saveTailscaleSettings(
      { ...latest, enabled: enabled.input.checked, acceptRoutes: acceptRoutes.input.checked },
      { authKey: "", exitNode: savedTailscaleExitNode(latest.controlURL), forgetDevice: false },
    );
  };
  enabled.input.addEventListener("change", persistSwitches);
  acceptRoutes.input.addEventListener("change", persistSwitches);
  const forget = switchField(t("network.forget"));
  const authNote = document.createElement("p");
  authNote.className = "fm-hint";
  authNote.textContent = t("network.authNote");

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
    link.textContent = t("network.openLogin");
    status.append(link);
  }

  const body = document.createElement("div");
  body.className = "fm-form-fields";
  body.append(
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
  openDialogForm(dialog, t("common.network"), body, t("common.save"), async () => {
    const servers = wispField.input.value.split(/[\s,]+/).filter(Boolean);
    for (const server of servers) {
      if (!isWispAddress(server)) throw new Error(t("network.invalidWisp", { server }));
    }
    if (!isTailscaleServer(controlURL.input.value)) {
      throw new Error(t("network.invalidControlURL", { url: controlURL.input.value.trim() }));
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
  }, t("network.hint"));
}
