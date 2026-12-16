import type { KernelHandle } from "unkernel";

const MAX_TEXT = 512 * 1024;
const ACL_XATTR = "system.posix_acl_access";
const ACL_DEFAULT_XATTR = "system.posix_acl_default";
const ATTR_FLAGS: [string, string][] = [
  ["A", "不更新访问时间"],
  ["a", "仅追加"],
  ["C", "不写时复制"],
  ["c", "压缩"],
  ["D", "同步目录更新"],
  ["d", "不备份"],
  ["i", "不可修改"],
  ["j", "先写日志"],
  ["S", "同步更新"],
  ["s", "安全删除"],
  ["t", "不尾合并"],
  ["T", "目录层级顶层"],
];

interface Entry {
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

interface AclEntry {
  tag: number;
  perm: number;
  id: number;
}

const dialog = document.querySelector<HTMLDialogElement>("#file-manager")!;
const opDialog = document.querySelector<HTMLDialogElement>("#fm-op")!;
const rowsEl = document.querySelector<HTMLTableSectionElement>("#fm-rows")!;
const pathEl = document.querySelector<HTMLElement>("#fm-path")!;
const upBtn = document.querySelector<HTMLButtonElement>("#fm-up")!;
const refreshBtn = document.querySelector<HTMLButtonElement>("#fm-refresh")!;
const newDirBtn = document.querySelector<HTMLButtonElement>("#fm-newdir")!;
const uploadInput = document.querySelector<HTMLInputElement>("#fm-upload")!;
const closeBtn = document.querySelector<HTMLButtonElement>("#fm-close")!;
const actionsEl = document.querySelector<HTMLElement>("#fm-actions")!;
const msgEl = document.querySelector<HTMLElement>("#fm-msg")!;
const previewTitle = document.querySelector<HTMLElement>("#fm-preview-title")!;
const previewBody = document.querySelector<HTMLElement>("#fm-preview-body")!;
const editorEl = document.querySelector<HTMLTextAreaElement>("#fm-editor")!;
const editorActions = document.querySelector<HTMLElement>("#fm-editor-actions")!;
const saveBtn = document.querySelector<HTMLButtonElement>("#fm-save")!;
const cancelEditBtn = document.querySelector<HTMLButtonElement>("#fm-cancel-edit")!;

let vm: KernelHandle | null = null;
let currentPath = "/";
let entries: Entry[] = [];
let selected: Entry | null = null;
let helperPromise: Promise<void> | null = null;
let previewToken = 0;
let editing = false;
let lastClick = { path: "", time: 0 };

function joinPath(dir: string, name: string): string {
  return dir === "/" ? `/${name}` : `${dir}/${name}`;
}

function parentPath(path: string): string {
  if (path === "/") return "/";
  const i = path.lastIndexOf("/");
  return i <= 0 ? "/" : path.slice(0, i);
}

function baseName(path: string): string {
  if (path === "/") return "/";
  return path.slice(path.lastIndexOf("/") + 1);
}

function validName(name: string): boolean {
  return name.length > 0 && name !== "." && name !== ".." && !name.includes("/") && !name.includes("\0");
}

function decodeBase64(text: string): string {
  const bin = atob(text);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function setMsg(text: string, error = false): void {
  msgEl.textContent = text;
  msgEl.classList.toggle("error", error);
}

function decodeBytes(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes).trim();
}

async function run(cmd: string, args: string[] = [], input?: Uint8Array | string) {
  if (!vm) throw new Error("kernel not running");
  const res = await vm.exec(cmd, args, { user: "root", ...(input !== undefined ? { input } : {}) });
  if (res.exitCode !== 0) {
    throw new Error(res.stderr.trim() || `${cmd} exited ${res.exitCode}`);
  }
  return res;
}

async function readBuffer(path: string, maxBuffer: number): Promise<Uint8Array> {
  if (!vm) throw new Error("kernel not running");
  const res = await vm.exec("cat", [path], { user: "root", encoding: "buffer", maxBuffer });
  if (res.exitCode !== 0) throw new Error(decodeBytes(res.stderr) || `cat exited ${res.exitCode}`);
  return res.stdout;
}

async function listDir(path: string): Promise<Entry[]> {
  if (!vm) throw new Error("kernel not running");
  const script = `
dir=$1
for f in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do
  [ -e "$f" ] || [ -L "$f" ] || continue
  s=$(stat -c '%F|%A|%a|%s|%U|%G|%Y' "$f" 2>/dev/null) || s='unknown|----------|0|0|?|?|0'
  b=$(printf '%s' "\${f##*/}" | base64 | tr -d '\\n')
  printf '%s|%s\\n' "$s" "$b"
done
`;
  const res = await vm.exec("sh", ["-c", script, "sh", path], { user: "root" });
  if (res.exitCode !== 0) throw new Error(res.stderr.trim() || `list exited ${res.exitCode}`);
  const out: Entry[] = [];
  for (const line of res.stdout.split("\n")) {
    if (!line) continue;
    const parts = line.split("|");
    if (parts.length < 8) continue;
    const [kind, perms, mode, size, owner, group, mtime, ...rest] = parts;
    const name = decodeBase64(rest.join("|"));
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

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MiB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GiB`;
}

function renderPath(): void {
  pathEl.replaceChildren();
  const segs = currentPath.split("/").filter(Boolean);
  const add = (label: string, target: string) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "fm-crumb";
    b.textContent = label;
    b.addEventListener("click", () => void navigate(target));
    pathEl.append(b);
  };
  add("/", "/");
  let acc = "";
  segs.forEach((seg, i) => {
    acc += `/${seg}`;
    if (i > 0) {
      const sep = document.createElement("span");
      sep.textContent = "/";
      sep.className = "fm-sep";
      pathEl.append(sep);
    }
    add(seg, acc);
  });
  upBtn.disabled = currentPath === "/";
}

function updateActions(): void {
  const isFile = !!selected && selected.type !== "dir";
  for (const btn of actionsEl.querySelectorAll<HTMLButtonElement>("button")) {
    const op = btn.dataset.op!;
    if (op === "open") btn.disabled = !selected || selected.type !== "dir";
    else if (op === "edit" || op === "download") btn.disabled = !isFile;
    else btn.disabled = !selected || selected.path === "/";
  }
}

function renderRows(): void {
  rowsEl.replaceChildren();
  if (!entries.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 5;
    td.className = "fm-empty";
    td.textContent = "空目录";
    tr.append(td);
    rowsEl.append(tr);
    return;
  }
  for (const entry of entries) {
    const tr = document.createElement("tr");
    tr.className = `fm-row${entry === selected ? " selected" : ""}`;
    tr.dataset.type = entry.type;
    tr.dataset.path = entry.path;
    const nameTd = document.createElement("td");
    nameTd.className = "fm-name";
    nameTd.textContent = entry.type === "dir" ? `${entry.name}/` : entry.name;
    const sizeTd = document.createElement("td");
    sizeTd.textContent = entry.type === "dir" ? "-" : formatSize(entry.size);
    const permTd = document.createElement("td");
    permTd.textContent = entry.perms;
    const ownerTd = document.createElement("td");
    ownerTd.textContent = `${entry.owner}:${entry.group}`;
    const timeTd = document.createElement("td");
    timeTd.textContent = entry.mtime ? new Date(entry.mtime * 1000).toLocaleString() : "-";
    tr.append(nameTd, sizeTd, permTd, ownerTd, timeTd);
    tr.addEventListener("click", () => {
      const now = Date.now();
      if (lastClick.path === entry.path && now - lastClick.time < 500) {
        lastClick = { path: "", time: 0 };
        if (entry.type === "dir") void navigate(entry.path);
        else void startEdit(entry);
        return;
      }
      lastClick = { path: entry.path, time: now };
      void selectEntry(entry);
    });
    rowsEl.append(tr);
  }
}

function showPreview(entry: Entry | null): void {
  editing = false;
  editorEl.hidden = true;
  editorActions.hidden = true;
  previewBody.hidden = false;
  if (!entry) {
    previewTitle.textContent = "预览";
    previewBody.textContent = "选择一个文本文件预览";
    return;
  }
  previewTitle.textContent = entry.name;
  previewBody.textContent = entry.type === "dir" ? "目录，双击或点击“打开”进入" : "加载中…";
}

async function loadPreview(entry: Entry): Promise<void> {
  const token = ++previewToken;
  if (entry.type === "dir") return;
  if (entry.size > MAX_TEXT) {
    previewBody.textContent = `文件过大（${formatSize(entry.size)}），无法预览或编辑。`;
    return;
  }
  try {
    const bytes = await readBuffer(entry.path, MAX_TEXT + 1024);
    if (token !== previewToken) return;
    if (bytes.includes(0)) {
      previewBody.textContent = "二进制文件，无法预览。";
      return;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    previewBody.textContent = text;
  } catch (err) {
    if (token !== previewToken) return;
    previewBody.textContent = `无法读取：${errorText(err)}`;
  }
}

async function selectEntry(entry: Entry): Promise<void> {
  selected = entry;
  for (const row of rowsEl.querySelectorAll<HTMLTableRowElement>("tr")) {
    row.classList.toggle("selected", row.dataset.path === entry.path);
  }
  updateActions();
  showPreview(entry);
  if (entry.type !== "dir") {
    const token = previewToken;
    await loadPreview(entry);
    if (selected !== entry || previewToken !== token) return;
  }
}

async function refresh(): Promise<void> {
  if (!vm) return;
  try {
    entries = await listDir(currentPath);
    const keep = selected?.path;
    selected = keep ? (entries.find((e) => e.path === keep) ?? null) : null;
    renderPath();
    renderRows();
    updateActions();
    if (!selected) showPreview(null);
    setMsg("");
  } catch (err) {
    setMsg(errorText(err), true);
  }
}

async function navigate(path: string): Promise<void> {
  currentPath = path;
  selected = null;
  previewToken++;
  showPreview(null);
  await refresh();
}

function openForm(title: string, body: HTMLElement, submitLabel: string, onSubmit: (form: HTMLElement) => Promise<void>): void {
  const form = document.createElement("form");
  form.className = "fm-form";
  form.method = "dialog";
  const h = document.createElement("h3");
  h.textContent = title;
  const error = document.createElement("p");
  error.className = "fm-form-error";
  const actions = document.createElement("div");
  actions.className = "fm-form-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "取消";
  cancel.addEventListener("click", () => opDialog.close());
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "primary";
  submit.textContent = submitLabel;
  actions.append(cancel, submit);
  form.append(h, body, error, actions);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    error.textContent = "";
    submit.disabled = true;
    cancel.disabled = true;
    void (async () => {
      try {
        await onSubmit(form);
        opDialog.close();
      } catch (err) {
        error.textContent = errorText(err);
        submit.disabled = false;
        cancel.disabled = false;
      }
    })();
  });
  opDialog.replaceChildren(form);
  opDialog.showModal();
}

function textField(label: string, value = "", type = "text", placeholder = ""): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = document.createElement("label");
  wrap.className = "fm-field";
  const span = document.createElement("span");
  span.textContent = label;
  const input = document.createElement("input");
  input.type = type;
  input.value = value;
  input.placeholder = placeholder;
  input.autocomplete = "off";
  wrap.append(span, input);
  return { wrap, input };
}

function textAreaField(label: string, value = "", placeholder = ""): { wrap: HTMLElement; input: HTMLTextAreaElement } {
  const wrap = document.createElement("label");
  wrap.className = "fm-field";
  const span = document.createElement("span");
  span.textContent = label;
  const input = document.createElement("textarea");
  input.value = value;
  input.placeholder = placeholder;
  input.spellcheck = false;
  wrap.append(span, input);
  return { wrap, input };
}

async function chownLikeParent(path: string, dir: string): Promise<void> {
  const res = await run("stat", ["-c", "%u:%g", dir]);
  const owner = res.stdout.trim();
  if (owner) await run("chown", [owner, path]);
}

async function writeFile(path: string, data: Uint8Array | ReadableStream<Uint8Array>): Promise<void> {
  if (!vm) throw new Error("kernel not running");
  const proc = await vm.spawn("sh", ["-c", 'cat > "$1"', "sh", path], { pty: false, user: "root" });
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
    throw new Error(stderr.trim() || `写入失败（${end.type === "exit" ? end.code : end.type}）`);
  }
}

async function download(entry: Entry): Promise<void> {
  if (!vm) return;
  const proc = await vm.spawn("cat", [entry.path], { pty: false, user: "root" });
  const [blob, stderr, end] = await Promise.all([
    new Response(proc.stdout).blob(),
    new Response(proc.stderr).text(),
    proc.ended,
  ]);
  if (end.type !== "exit" || end.code !== 0) throw new Error(stderr.trim() || "下载失败");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = entry.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function startEdit(entry: Entry): Promise<void> {
  if (entry.type === "dir") return;
  if (entry.size > MAX_TEXT) {
    setMsg("文件过大，无法编辑。", true);
    return;
  }
  try {
    const bytes = await readBuffer(entry.path, MAX_TEXT + 1024);
    if (bytes.includes(0)) {
      setMsg("二进制文件，无法编辑。", true);
      return;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    editing = true;
    previewToken++;
    previewTitle.textContent = `编辑 ${entry.name}`;
    previewBody.hidden = true;
    editorEl.hidden = false;
    editorEl.value = text;
    editorActions.hidden = false;
    editorEl.focus();
  } catch (err) {
    setMsg(`无法读取：${errorText(err)}`, true);
  }
}

async function saveEdit(): Promise<void> {
  if (!selected || !editing) return;
  saveBtn.disabled = true;
  try {
    await writeFile(selected.path, new TextEncoder().encode(editorEl.value));
    setMsg("已保存");
    await refresh();
    if (selected) {
      showPreview(selected);
      await loadPreview(selected);
    }
  } catch (err) {
    setMsg(errorText(err), true);
  } finally {
    saveBtn.disabled = false;
  }
}

async function ensureHelper(): Promise<void> {
  if (!vm) throw new Error("kernel not running");
  if (!helperPromise) {
    helperPromise = (async () => {
      const res = await fetch("/kwfs");
      if (!res.ok) throw new Error(`无法加载 ACL helper (${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      await run("sh", ["-c", "cat > /tmp/.kwfs && chmod 755 /tmp/.kwfs"], bytes);
    })();
    helperPromise.catch(() => {
      helperPromise = null;
    });
  }
  await helperPromise;
}

async function getXattr(path: string, name: string): Promise<Uint8Array | null> {
  if (!vm) throw new Error("kernel not running");
  await ensureHelper();
  const res = await vm.exec("/tmp/.kwfs", ["getxattr", path, name], { user: "root", encoding: "buffer" });
  if (res.exitCode === 3) return null;
  if (res.exitCode !== 0) throw new Error(decodeBytes(res.stderr) || "读取 ACL 失败");
  return res.stdout;
}

async function setXattr(path: string, name: string, value: Uint8Array | null): Promise<void> {
  if (!vm) throw new Error("kernel not running");
  await ensureHelper();
  if (value === null) {
    const res = await vm.exec("/tmp/.kwfs", ["removexattr", path, name], { user: "root" });
    if (res.exitCode !== 0 && res.exitCode !== 3) throw new Error(res.stderr.trim() || "移除 ACL 失败");
    return;
  }
  const res = await vm.exec("/tmp/.kwfs", ["setxattr", path, name], { user: "root", input: value });
  if (res.exitCode !== 0) throw new Error(res.stderr.trim() || "写入 ACL 失败");
}

function permText(perm: number): string {
  return `${perm & 4 ? "r" : "-"}${perm & 2 ? "w" : "-"}${perm & 1 ? "x" : "-"}`;
}

function parsePerm(text: string): number {
  if (!/^[r-][w-][x-]$/.test(text)) throw new Error(`无效权限 ${text}，应为 rwx 形式`);
  return (text[0] === "r" ? 4 : 0) + (text[1] === "w" ? 2 : 0) + (text[2] === "x" ? 1 : 0);
}

function decodeAcl(bytes: Uint8Array | null): string[] {
  if (!bytes || bytes.length < 4) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(0, true);
  if (version !== 2) throw new Error(`不支持的 ACL 版本 ${version}`);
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

async function resolveId(kind: "user" | "group", value: string): Promise<number> {
  if (/^\d+$/.test(value)) return Number(value);
  if (!vm) throw new Error("kernel not running");
  const res =
    kind === "user"
      ? await vm.exec("id", ["-u", value], { user: "root" })
      : await vm.exec("sh", ["-c", 'getent group "$1" | cut -d: -f3', "sh", value], { user: "root" });
  if (res.exitCode !== 0 || !res.stdout.trim()) throw new Error(`找不到${kind === "user" ? "用户" : "组"} ${value}`);
  return Number(res.stdout.trim());
}

async function encodeAcl(text: string): Promise<Uint8Array | null> {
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
    if (!m) throw new Error(`无效 ACL 行：${line}`);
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
      throw new Error(`ACL 必须且只能包含一条 ${names[tag]} 权限`);
    }
  }
  if (hasNamed && !hasMask) {
    let mask = 0;
    for (const e of entries) if (e.tag === 4 || e.tag === 8) mask |= e.perm;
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

async function openAclForm(entry: Entry): Promise<void> {
  const [accessBytes, defaultBytes] = await Promise.all([
    getXattr(entry.path, ACL_XATTR),
    entry.type === "dir" ? getXattr(entry.path, ACL_DEFAULT_XATTR) : Promise.resolve(null),
  ]);
  const body = document.createElement("div");
  body.className = "fm-form-fields";
  const hint = document.createElement("p");
  hint.className = "fm-hint";
  hint.textContent = "每行格式：user::rwx、user:1000:r-x、group::r-x、group:1000:r-x、mask::rwx、other::r-x";
  const access = textAreaField("Access ACL", decodeAcl(accessBytes).join("\n"), "user::rwx\ngroup::r-x\nother::r--");
  body.append(hint, access.wrap);
  let def: { wrap: HTMLElement; input: HTMLTextAreaElement } | null = null;
  if (entry.type === "dir") {
    def = textAreaField("Default ACL（留空表示移除）", decodeAcl(defaultBytes).join("\n"), "user::rwx\ngroup::r-x\nother::r--");
    body.append(def.wrap);
  }
  openForm(`ACL · ${entry.name}`, body, "应用", async () => {
    const accessVal = await encodeAcl(access.input.value);
    if (!accessVal) throw new Error("Access ACL 不能为空");
    if (def) {
      const defaultVal = await encodeAcl(def.input.value);
      await setXattr(entry.path, ACL_XATTR, accessVal);
      await setXattr(entry.path, ACL_DEFAULT_XATTR, defaultVal);
    } else {
      await setXattr(entry.path, ACL_XATTR, accessVal);
    }
    setMsg("已更新 ACL");
    await refresh();
  });
}

async function openAttrsForm(entry: Entry): Promise<void> {
  const res = await run("lsattr", ["-d", entry.path]);
  const token = res.stdout.trim().split(/\s+/)[0] ?? "";
  const active = new Set((token.match(/[A-Za-z]/g) ?? []).filter((c) => ATTR_FLAGS.some(([f]) => f === c)));
  const body = document.createElement("div");
  body.className = "fm-form-fields";
  const grid = document.createElement("div");
  grid.className = "fm-attr-grid";
  const boxes = new Map<string, HTMLInputElement>();
  for (const [flag, desc] of ATTR_FLAGS) {
    const label = document.createElement("label");
    label.className = "fm-attr-item";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = active.has(flag);
    boxes.set(flag, cb);
    const text = document.createElement("span");
    text.textContent = `${flag} — ${desc}`;
    label.append(cb, text);
    grid.append(label);
  }
  body.append(grid);
  openForm(`文件属性 · ${entry.name}`, body, "应用", async () => {
    const add: string[] = [];
    const del: string[] = [];
    for (const [flag, cb] of boxes) {
      if (cb.checked && !active.has(flag)) add.push(flag);
      if (!cb.checked && active.has(flag)) del.push(flag);
    }
    if (add.length) await run("chattr", [`+${add.join("")}`, entry.path]);
    if (del.length) await run("chattr", [`-${del.join("")}`, entry.path]);
    setMsg("已更新文件属性");
    await refresh();
  });
}

function bindEvents(): void {
  closeBtn.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  upBtn.addEventListener("click", () => void navigate(parentPath(currentPath)));
  refreshBtn.addEventListener("click", () => void refresh());
  newDirBtn.addEventListener("click", () => {
    const { wrap, input } = textField("文件夹名称", "", "text", "new-folder");
    const body = document.createElement("div");
    body.className = "fm-form-fields";
    body.append(wrap);
    openForm("新建文件夹", body, "创建", async () => {
      const name = input.value.trim();
      if (!validName(name)) throw new Error("名称不能包含 /，也不能为空、. 或 ..");
      const target = joinPath(currentPath, name);
      await run("mkdir", [target]);
      await chownLikeParent(target, currentPath);
      setMsg(`已创建 ${name}`);
      await refresh();
    });
    input.focus();
  });
  uploadInput.addEventListener("change", () => {
    const files = Array.from(uploadInput.files ?? []);
    uploadInput.value = "";
    if (!files.length) return;
    const dir = currentPath;
    const existing = new Set(entries.map((e) => e.name));
    void (async () => {
      try {
        for (const file of files) {
          const target = joinPath(dir, file.name);
          const existed = existing.has(file.name);
          if (existed && !confirm(`${file.name} 已存在，覆盖？`)) continue;
          await writeFile(target, file.stream());
          if (!existed) await chownLikeParent(target, dir);
        }
        setMsg(`已上传 ${files.length} 个文件`);
        await refresh();
      } catch (err) {
        setMsg(errorText(err), true);
      }
    })();
  });
  actionsEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!btn || btn.disabled || !selected) return;
    const entry = selected;
    const op = btn.dataset.op;
    void (async () => {
      try {
        if (op === "open") await navigate(entry.path);
        else if (op === "edit") await startEdit(entry);
        else if (op === "download") await download(entry);
        else if (op === "delete") {
          if (entry.path === "/") throw new Error("不能删除根目录");
          if (!confirm(`删除 ${entry.name}？此操作不可恢复。`)) return;
          await run("rm", ["-rf", entry.path]);
          selected = null;
          previewToken++;
          showPreview(null);
          setMsg(`已删除 ${entry.name}`);
          await refresh();
        } else if (op === "rename") {
          const { wrap, input } = textField("新名称", entry.name);
          const body = document.createElement("div");
          body.className = "fm-form-fields";
          body.append(wrap);
          openForm(`重命名 · ${entry.name}`, body, "重命名", async () => {
            const name = input.value.trim();
            if (!validName(name)) throw new Error("名称不能包含 /，也不能为空、. 或 ..");
            if (name === entry.name) return;
            const target = joinPath(currentPath, name);
            if (entries.some((e) => e.name === name) && !confirm(`${name} 已存在，覆盖？`)) return;
            await run("mv", [entry.path, target]);
            setMsg(`已重命名为 ${name}`);
            await refresh();
          });
          input.select();
          input.focus();
        } else if (op === "chmod") {
          const { wrap, input } = textField("权限（八进制，例如 755）", entry.mode);
          const body = document.createElement("div");
          body.className = "fm-form-fields";
          body.append(wrap);
          openForm(`权限 · ${entry.name}`, body, "应用", async () => {
            const mode = input.value.trim();
            if (!/^[0-7]{3,4}$/.test(mode)) throw new Error("请输入 3~4 位八进制权限");
            await run("chmod", [mode, entry.path]);
            setMsg("已更新权限");
            await refresh();
          });
          input.focus();
        } else if (op === "chown") {
          const u = textField("所有者", entry.owner);
          const g = textField("所属组", entry.group);
          const body = document.createElement("div");
          body.className = "fm-form-fields";
          body.append(u.wrap, g.wrap);
          openForm(`所有者 · ${entry.name}`, body, "应用", async () => {
            const user = u.input.value.trim();
            const group = g.input.value.trim();
            if (!user || /[\s:]/.test(user) || /[\s:]/.test(group) || user.startsWith("-")) {
              throw new Error("无效的用户或组");
            }
            await run("chown", [group ? `${user}:${group}` : user, entry.path]);
            setMsg("已更新所有者");
            await refresh();
          });
          u.input.focus();
        } else if (op === "acl") {
          await openAclForm(entry);
        } else if (op === "attrs") {
          await openAttrsForm(entry);
        }
      } catch (err) {
        setMsg(errorText(err), true);
      }
    })();
  });
  saveBtn.addEventListener("click", () => void saveEdit());
  cancelEditBtn.addEventListener("click", () => {
    if (selected) {
      showPreview(selected);
      void loadPreview(selected);
    }
  });
}

export async function openDiskBrowser(kernel: KernelHandle, startPath: string): Promise<void> {
  if (vm !== kernel) {
    vm = kernel;
    helperPromise = null;
  }
  if (!dialog.open) {
    dialog.showModal();
    await navigate(startPath);
  } else {
    await refresh();
  }
}

bindEvents();
