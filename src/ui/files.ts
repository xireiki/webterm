import { ACL_DEFAULT_XATTR, ACL_XATTR, decodeAcl } from "../domain/acl";
import { errorText, formatSize } from "../domain/format";
import { joinPath, parentPath, validName } from "../domain/paths";
import { DiskService, type Entry } from "../services/disk";
import type { KernelSession } from "../services/kernel";
import { openDialogForm, textAreaField, textField } from "./form";

const MAX_TEXT = 512 * 1024;
const MAX_IMAGE = 10 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "avif"]);

function isImage(name: string): boolean {
  const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}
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

let currentSession: KernelSession | null = null;
let disk: DiskService | null = null;
let currentPath = "/";
let entries: Entry[] = [];
let selected: Entry | null = null;
let previewToken = 0;
let previewUrl: string | null = null;
let refreshToken = 0;
let editing = false;
let lastClick = { path: "", time: 0 };

function svc(): DiskService {
  if (!disk) throw new Error("kernel not running");
  return disk;
}

function setMsg(text: string, error = false): void {
  msgEl.textContent = text;
  msgEl.classList.toggle("error", error);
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

function clearPreviewUrl(): void {
  if (previewUrl) {
    URL.revokeObjectURL(previewUrl);
    previewUrl = null;
  }
}

function showPreview(entry: Entry | null): void {
  clearPreviewUrl();
  editing = false;
  editorEl.hidden = true;
  editorActions.hidden = true;
  previewBody.hidden = false;
  if (!entry) {
    previewTitle.textContent = "预览";
    previewBody.textContent = "选择一个文件预览";
    return;
  }
  previewTitle.textContent = entry.name;
  previewBody.textContent = entry.type === "dir" ? "目录，双击或点击“打开”进入" : "加载中…";
}

async function loadPreview(entry: Entry): Promise<void> {
  const token = ++previewToken;
  if (entry.type === "dir") return;
  if (isImage(entry.name)) {
    if (entry.size > MAX_IMAGE) {
      previewBody.textContent = `文件过大（${formatSize(entry.size)}），无法预览。`;
      return;
    }
    try {
      const blob = await svc().readFileBlob(entry.path);
      if (token !== previewToken) return;
      clearPreviewUrl();
      const url = URL.createObjectURL(blob);
      previewUrl = url;
      const img = document.createElement("img");
      img.src = url;
      img.alt = entry.name;
      previewBody.replaceChildren(img);
    } catch (err) {
      if (token !== previewToken) return;
      previewBody.textContent = `无法读取：${errorText(err)}`;
    }
    return;
  }
  if (entry.size > MAX_TEXT) {
    previewBody.textContent = `文件过大（${formatSize(entry.size)}），无法预览或编辑。`;
    return;
  }
  try {
    const bytes = await svc().readBuffer(entry.path, MAX_TEXT + 1024);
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
  if (entry.type !== "dir") await loadPreview(entry);
}

async function refresh(): Promise<void> {
  if (!disk) return;
  const token = ++refreshToken;
  try {
    const list = await disk.listDir(currentPath);
    if (token !== refreshToken) return;
    entries = list;
    const keep = selected?.path;
    selected = keep ? (entries.find((e) => e.path === keep) ?? null) : null;
    renderPath();
    renderRows();
    updateActions();
    if (!selected) showPreview(null);
    setMsg("");
  } catch (err) {
    if (token !== refreshToken) return;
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

async function download(entry: Entry): Promise<void> {
  const blob = await svc().readFileBlob(entry.path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = entry.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function startEdit(entry: Entry): Promise<void> {
  if (entry.type === "dir") return;
  if (isImage(entry.name)) {
    setMsg("图片文件，无法编辑。", true);
    return;
  }
  if (entry.size > MAX_TEXT) {
    setMsg("文件过大，无法编辑。", true);
    return;
  }
  try {
    const bytes = await svc().readBuffer(entry.path, MAX_TEXT + 1024);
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
    await svc().writeFile(selected.path, new TextEncoder().encode(editorEl.value));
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

async function openAclForm(entry: Entry): Promise<void> {
  const [accessBytes, defaultBytes] = await Promise.all([
    svc().getXattr(entry.path, ACL_XATTR),
    entry.type === "dir" ? svc().getXattr(entry.path, ACL_DEFAULT_XATTR) : Promise.resolve(null),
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
  openDialogForm(opDialog, `ACL · ${entry.name}`, body, "应用", async () => {
    const accessVal = await svc().encodeAcl(access.input.value);
    if (!accessVal) throw new Error("Access ACL 不能为空");
    if (def) {
      const defaultVal = await svc().encodeAcl(def.input.value);
      await svc().setXattr(entry.path, ACL_XATTR, accessVal);
      await svc().setXattr(entry.path, ACL_DEFAULT_XATTR, defaultVal);
    } else {
      await svc().setXattr(entry.path, ACL_XATTR, accessVal);
    }
    setMsg("已更新 ACL");
    await refresh();
  });
}

async function openAttrsForm(entry: Entry): Promise<void> {
  const token = await svc().readAttrs(entry.path);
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
  openDialogForm(opDialog, `文件属性 · ${entry.name}`, body, "应用", async () => {
    const add: string[] = [];
    const del: string[] = [];
    for (const [flag, cb] of boxes) {
      if (cb.checked && !active.has(flag)) add.push(flag);
      if (!cb.checked && active.has(flag)) del.push(flag);
    }
    await svc().setAttrs(entry.path, add, del);
    setMsg("已更新文件属性");
    await refresh();
  });
}

export function initFiles(): void {
  closeBtn.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    selected = null;
    previewToken++;
    showPreview(null);
    editorEl.value = "";
    lastClick = { path: "", time: 0 };
  });
  upBtn.addEventListener("click", () => void navigate(parentPath(currentPath)));
  refreshBtn.addEventListener("click", () => void refresh());
  newDirBtn.addEventListener("click", () => {
    const { wrap, input } = textField("文件夹名称", "", "text", "new-folder");
    const body = document.createElement("div");
    body.className = "fm-form-fields";
    body.append(wrap);
    openDialogForm(opDialog, "新建文件夹", body, "创建", async () => {
      const name = input.value.trim();
      if (!validName(name)) throw new Error("名称不能包含 /，也不能为空、. 或 ..");
      const target = joinPath(currentPath, name);
      await svc().mkdir(target, currentPath);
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
        let uploaded = 0;
        let skipped = 0;
        for (const file of files) {
          const target = joinPath(dir, file.name);
          const existed = existing.has(file.name);
          if (existed && !confirm(`${file.name} 已存在，覆盖？`)) {
            skipped++;
            continue;
          }
          await svc().writeFile(target, file.stream());
          if (!existed) await svc().chownLikeParent(target, dir);
          uploaded++;
        }
        setMsg(skipped ? `已上传 ${uploaded} 个文件，跳过 ${skipped} 个` : `已上传 ${uploaded} 个文件`);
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
          await svc().remove(entry.path);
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
          openDialogForm(opDialog, `重命名 · ${entry.name}`, body, "重命名", async () => {
            const name = input.value.trim();
            if (!validName(name)) throw new Error("名称不能包含 /，也不能为空、. 或 ..");
            if (name === entry.name) return;
            const target = joinPath(currentPath, name);
            if (entries.some((e) => e.name === name) && !confirm(`${name} 已存在，覆盖？`)) return;
            await svc().rename(entry.path, target);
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
          openDialogForm(opDialog, `权限 · ${entry.name}`, body, "应用", async () => {
            const mode = input.value.trim();
            if (!/^[0-7]{3,4}$/.test(mode)) throw new Error("请输入 3~4 位八进制权限");
            await svc().chmod(mode, entry.path);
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
          openDialogForm(opDialog, `所有者 · ${entry.name}`, body, "应用", async () => {
            const user = u.input.value.trim();
            const group = g.input.value.trim();
            if (!user || /[\s:]/.test(user) || /[\s:]/.test(group) || user.startsWith("-")) {
              throw new Error("无效的用户或组");
            }
            await svc().chown(group ? `${user}:${group}` : user, entry.path);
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

export async function openDiskBrowser(session: KernelSession, startPath: string): Promise<void> {
  if (currentSession !== session) {
    currentSession = session;
    disk = new DiskService(session);
  }
  if (!dialog.open) {
    dialog.showModal();
    await navigate(startPath);
  } else {
    await refresh();
  }
}
