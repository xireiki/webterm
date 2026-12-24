import type { ExecResult, Subprocess } from "unkernel";
import { encodeAcl as encodeAclBytes } from "../domain/acl";
import { joinPath } from "../domain/paths";
import { t } from "../domain/i18n";
import type { KernelSession } from "./kernel";

export interface Entry {
  name: string;
  path: string;
  type: "dir" | "file" | "link" | "other";
  perms: string;
  mode: string;
  size: number;
  owner: string;
  group: string;
  mtime: number;
}

export class DiskService {
  private helperPromise: Promise<void> | null = null;

  constructor(private readonly session: KernelSession) {}

  async run(cmd: string, args: string[] = [], input?: Uint8Array | string): Promise<ExecResult<string>> {
    const res = await this.session.exec(cmd, args, { user: "root", ...(input !== undefined ? { input } : {}) });
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || `${cmd} exited ${res.exitCode}`);
    }
    return res;
  }

  private decodeBytes(bytes: Uint8Array): string {
    return new TextDecoder().decode(bytes).trim();
  }

  private decodeBase64(text: string): string {
    const bin = atob(text);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  async readBuffer(path: string, maxBuffer: number): Promise<Uint8Array> {
    const res = await this.session.exec("cat", [path], { user: "root", encoding: "buffer", maxBuffer });
    if (res.exitCode !== 0) throw new Error(this.decodeBytes(res.stderr) || `cat exited ${res.exitCode}`);
    return res.stdout;
  }

  async listDir(path: string): Promise<Entry[]> {
    const script = `
dir=$1
for f in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do
  [ -e "$f" ] || [ -L "$f" ] || continue
  s=$(stat -c '%F
%A
%a
%s
%U
%G
%Y' "$f" 2>/dev/null) || s='unknown
----------
0
0
?
?
0'
  b=$(printf '%s' "\${f##*/}" | base64 | tr -d '\\n')
  printf '%s\\0%s\\0' "$s" "$b"
done
`;
    const res = await this.session.exec("sh", ["-c", script, "sh", path], { user: "root" });
    if (res.exitCode !== 0) throw new Error(res.stderr.trim() || `list exited ${res.exitCode}`);
    const out: Entry[] = [];
    const fields = res.stdout.split("\0");
    for (let i = 0; i + 1 < fields.length; i += 2) {
      const info = fields[i];
      const encodedName = fields[i + 1];
      if (!info || !encodedName) continue;
      const parts = info.split("\n");
      if (parts.length < 7) continue;
      const [kind, perms, mode, size, owner, group, mtime] = parts;
      const name = this.decodeBase64(encodedName);
      const type: Entry["type"] =
        kind === "directory" ? "dir" : kind === "regular file" ? "file" : kind === "symbolic link" ? "link" : "other";
      out.push({
        name,
        path: joinPath(path, name),
        type,
        perms,
        mode,
        size: Number(size) || 0,
        owner,
        group,
        mtime: Number(mtime) || 0,
      });
    }
    return out.sort((a, b) => {
      if ((a.type === "dir") !== (b.type === "dir")) return a.type === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }

  async chownLikeParent(path: string, dir: string): Promise<void> {
    const res = await this.run("stat", ["-c", "%u:%g", dir]);
    const owner = res.stdout.trim();
    if (owner) await this.run("chown", [owner, path]);
  }

  async mkdir(path: string, parent: string): Promise<void> {
    await this.run("mkdir", [path]);
    await this.chownLikeParent(path, parent);
  }

  async remove(path: string): Promise<void> {
    await this.run("rm", ["-rf", path]);
  }

  async rename(from: string, to: string): Promise<void> {
    await this.run("mv", [from, to]);
  }

  async chmod(mode: string, path: string): Promise<void> {
    await this.run("chmod", [mode, path]);
  }

  async chown(spec: string, path: string): Promise<void> {
    await this.run("chown", [spec, path]);
  }

  async readAttrs(path: string): Promise<string> {
    const res = await this.run("lsattr", ["-d", path]);
    return res.stdout.trim().split(/\s+/)[0] ?? "";
  }

  async setAttrs(path: string, add: string[], del: string[]): Promise<void> {
    if (add.length) await this.run("chattr", [`+${add.join("")}`, path]);
    if (del.length) await this.run("chattr", [`-${del.join("")}`, path]);
  }

  async writeFile(path: string, data: Uint8Array | ReadableStream<Uint8Array>): Promise<void> {
    const proc = await this.session.spawnPipes("sh", ["-c", 'cat > "$1"', "sh", path], { user: "root" });
    const stderrP = new Response(proc.stderr).text();
    proc.stdout.cancel().catch(() => {});
    try {
      if (data instanceof ReadableStream) {
        await data.pipeTo(proc.stdin);
      } else {
        const writer = proc.stdin.getWriter();
        await writer.write(data);
        await writer.close();
      }
    } catch (err) {
      proc.kill();
      throw err;
    }
    const [end, stderr] = await Promise.all([proc.ended, stderrP]);
    if (end.type !== "exit" || end.code !== 0) {
      throw new Error(stderr.trim() || t("disk.writeFailed", { reason: end.type === "exit" ? end.code : end.type }));
    }
  }

  async readFileBlob(path: string): Promise<Blob> {
    const proc = await this.session.spawnPipes("cat", [path], { user: "root" });
    const [blob, stderr, end] = await Promise.all([
      new Response(proc.stdout).blob(),
      new Response(proc.stderr).text(),
      proc.ended,
    ]);
    if (end.type !== "exit" || end.code !== 0) throw new Error(stderr.trim() || t("disk.downloadFailed"));
    return blob;
  }

  private async ensureHelper(): Promise<void> {
    if (!this.helperPromise) {
      this.helperPromise = (async () => {
        const res = await fetch("/kwfs");
        if (!res.ok) throw new Error(t("disk.aclHelperFailed", { status: res.status }));
        const bytes = new Uint8Array(await res.arrayBuffer());
        await this.run("sh", ["-c", "cat > /tmp/.kwfs && chmod 755 /tmp/.kwfs"], bytes);
      })();
      this.helperPromise.catch(() => {
        this.helperPromise = null;
      });
    }
    await this.helperPromise;
  }

  async getXattr(path: string, name: string): Promise<Uint8Array | null> {
    await this.ensureHelper();
    const res = await this.session.exec("/tmp/.kwfs", ["getxattr", path, name], { user: "root", encoding: "buffer" });
    if (res.exitCode === 3) return null;
    if (res.exitCode !== 0) throw new Error(this.decodeBytes(res.stderr) || t("disk.readAclFailed"));
    return res.stdout;
  }

  async setXattr(path: string, name: string, value: Uint8Array | null): Promise<void> {
    await this.ensureHelper();
    if (value === null) {
      const res = await this.session.exec("/tmp/.kwfs", ["removexattr", path, name], { user: "root" });
      if (res.exitCode !== 0 && res.exitCode !== 3) throw new Error(res.stderr.trim() || t("disk.removeAclFailed"));
      return;
    }
    const res = await this.session.exec("/tmp/.kwfs", ["setxattr", path, name], { user: "root", input: value });
    if (res.exitCode !== 0) throw new Error(res.stderr.trim() || t("disk.writeAclFailed"));
  }

  async resolveId(kind: "user" | "group", value: string): Promise<number> {
    if (/^\d+$/.test(value)) return Number(value);
    const res =
      kind === "user"
        ? await this.session.exec("id", ["-u", value], { user: "root" })
        : await this.session.exec("sh", ["-c", 'getent group "$1" | cut -d: -f3', "sh", value], { user: "root" });
    if (res.exitCode !== 0 || !res.stdout.trim()) {
      throw new Error(kind === "user" ? t("disk.userNotFound", { value }) : t("disk.groupNotFound", { value }));
    }
    return Number(res.stdout.trim());
  }

  async encodeAcl(text: string): Promise<Uint8Array | null> {
    return encodeAclBytes(text, (kind, value) => this.resolveId(kind, value));
  }
}
