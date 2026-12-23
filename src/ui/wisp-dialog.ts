import { isWispAddress, loadWispServers, saveWispServers } from "../services/wisp";
import { openDialogForm, textAreaField } from "./form";

export function openWispDialog(): void {
  const dialog = document.querySelector<HTMLDialogElement>("#wisp-op")!;
  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent = "每行一个地址，留空恢复默认。保存后页面会重新加载以重启内核。";
  const field = textAreaField("服务器地址", loadWispServers().join("\n"));
  const body = document.createElement("div");
  body.className = "fm-form-fields";
  body.append(hint, field.wrap);
  openDialogForm(dialog, "Wisp 代理", body, "保存", async () => {
    const servers = field.input.value.split(/[\s,]+/).filter(Boolean);
    for (const s of servers) {
      if (!isWispAddress(s)) throw new Error(`无效的 Wisp 地址: ${s}`);
    }
    saveWispServers(servers);
    location.reload();
  });
}
