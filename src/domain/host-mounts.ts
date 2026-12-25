export interface HostMountConfig {
  id: string;
  name: string;
  target: string;
  readOnly: boolean;
}

export function normalizeMountTarget(value: string): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || !raw.startsWith("/") || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  const parts: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  if (!parts.length) return null;
  return `/${parts.join("/")}`;
}

export function defaultMountTarget(folderName: string): string {
  const cleaned = folderName.trim().replace(/[\u0000-\u001f\u007f/]/g, "_");
  const name = !cleaned || cleaned === "." || cleaned === ".." ? "host" : cleaned;
  return normalizeMountTarget(`/mnt/${name}`) ?? "/mnt/host";
}

export function hasTargetConflict(
  entries: readonly Pick<HostMountConfig, "id" | "target">[],
  id: string,
  target: string,
): boolean {
  return entries.some((entry) => entry.id !== id && entry.target === target);
}
