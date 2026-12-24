import { t } from "../domain/i18n";
import type { KernelSession } from "./kernel";

const keysConfigPath = (user: string) => `/home/${user}/.webterm/webterm.properties`;

export async function loadKeysConfig(session: KernelSession | null): Promise<string | null> {
  if (!session) return null;
  const res = await session.exec("cat", [keysConfigPath(session.guestUser ?? "user")], { user: "root" });
  return res.exitCode === 0 ? res.stdout : null;
}

export async function saveKeysConfig(session: KernelSession | null, text: string): Promise<void> {
  if (!session) throw new Error(t("kernel.notRunning"));
  const u = session.guestUser ?? "user";
  const path = keysConfigPath(u);
  const res = await session.exec(
    "sh",
    ["-c", 'mkdir -p "$(dirname "$1")" && cat > "$1" && chown -R "$2:$2" "$(dirname "$1")"', "sh", path, u],
    { user: "root", input: text },
  );
  if (res.exitCode !== 0) throw new Error(res.stderr.trim() || t("kernel.writeFailed", { path }));
}
