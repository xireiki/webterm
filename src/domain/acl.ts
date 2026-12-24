// @ts-expect-error Node tests load TS directly and require explicit extensions
import { t } from "./i18n.ts";

export const ACL_XATTR = "system.posix_acl_access";
export const ACL_DEFAULT_XATTR = "system.posix_acl_default";

interface AclEntry {
  tag: number;
  perm: number;
  id: number;
}

function permText(perm: number): string {
  return `${perm & 4 ? "r" : "-"}${perm & 2 ? "w" : "-"}${perm & 1 ? "x" : "-"}`;
}

function parsePerm(text: string): number {
  if (!/^[r-][w-][x-]$/.test(text)) throw new Error(t("acl.invalidPerm", { text }));
  return (text[0] === "r" ? 4 : 0) + (text[1] === "w" ? 2 : 0) + (text[2] === "x" ? 1 : 0);
}

export function decodeAcl(bytes: Uint8Array | null): string[] {
  if (!bytes || bytes.length < 4) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(0, true);
  if (version !== 2) throw new Error(t("acl.unsupportedVersion", { version }));
  const lines: string[] = [];
  for (let o = 4; o + 8 <= bytes.length; o += 8) {
    const tag = view.getUint16(o, true);
    const perm = view.getUint16(o + 2, true);
    const id = view.getUint32(o + 4, true);
    const p = permText(perm);
    if (tag === 1) lines.push(`user::${p}`);
    else if (tag === 2) lines.push(`user:${id}:${p}`);
    else if (tag === 4) lines.push(`group::${p}`);
    else if (tag === 8) lines.push(`group:${id}:${p}`);
    else if (tag === 16) lines.push(`mask::${p}`);
    else if (tag === 32) lines.push(`other::${p}`);
  }
  return lines;
}

export async function encodeAcl(
  text: string,
  resolveId: (kind: "user" | "group", value: string) => Promise<number>,
): Promise<Uint8Array | null> {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  if (!lines.length) return null;
  const entries: AclEntry[] = [];
  let hasNamed = false;
  let hasMask = false;
  for (const line of lines) {
    const m = /^(user|u|group|g|mask|m|other|o):([^:]*):([r-][w-][x-])$/.exec(line);
    if (!m) throw new Error(t("acl.invalidLine", { line }));
    let kind = m[1];
    if (kind === "u") kind = "user";
    if (kind === "g") kind = "group";
    if (kind === "m") kind = "mask";
    if (kind === "o") kind = "other";
    const perm = parsePerm(m[3]);
    const who = m[2].trim();
    if (kind === "user") {
      if (!who) entries.push({ tag: 1, perm, id: 0xffffffff });
      else {
        entries.push({ tag: 2, perm, id: await resolveId("user", who) });
        hasNamed = true;
      }
    } else if (kind === "group") {
      if (!who) entries.push({ tag: 4, perm, id: 0xffffffff });
      else {
        entries.push({ tag: 8, perm, id: await resolveId("group", who) });
        hasNamed = true;
      }
    } else if (kind === "mask") {
      entries.push({ tag: 16, perm, id: 0xffffffff });
      hasMask = true;
    } else {
      entries.push({ tag: 32, perm, id: 0xffffffff });
    }
  }
  const need = [1, 4, 32];
  for (const tag of need) {
    if (entries.filter((e) => e.tag === tag).length !== 1) {
      const names: Record<number, string> = { 1: "user::", 4: "group::", 32: "other::" };
      throw new Error(t("acl.missingEntry", { name: names[tag] }));
    }
  }
  if (hasNamed && !hasMask) {
    let mask = 0;
    for (const e of entries) if (e.tag === 2 || e.tag === 4 || e.tag === 8) mask |= e.perm;
    entries.push({ tag: 16, perm: mask, id: 0xffffffff });
  }
  const order: Record<number, number> = { 1: 0, 2: 1, 4: 2, 8: 3, 16: 4, 32: 5 };
  entries.sort((a, b) => (order[a.tag] - order[b.tag]) || (a.id - b.id));
  const out = new Uint8Array(4 + entries.length * 8);
  const view = new DataView(out.buffer);
  view.setUint32(0, 2, true);
  entries.forEach((e, i) => {
    const o = 4 + i * 8;
    view.setUint16(o, e.tag, true);
    view.setUint16(o + 2, e.perm, true);
    view.setUint32(o + 4, e.id, true);
  });
  return out;
}
