import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { createKernel, resetDataDisk, type BootProgress, type KernelHandle, type Pty } from "unkernel";
import { openDiskBrowser } from "./files";
import "./style.css";

const tabsEl = document.querySelector<HTMLElement>("#tabs")!;
const panesEl = document.querySelector<HTMLElement>("#terminals")!;
const newTabBtn = document.querySelector<HTMLButtonElement>("#new-tab")!;
const statusEl = document.querySelector<HTMLElement>("#status")!;
const clearDataBtn = document.querySelector<HTMLButtonElement>("#clear-data")!;
const bootEl = document.querySelector<HTMLElement>("#boot")!;
const bootRing = bootEl.querySelector<SVGSVGElement>(".boot-ring")!;
const bootFill = bootEl.querySelector<SVGCircleElement>(".boot-fill")!;
const bootPct = bootEl.querySelector<HTMLElement>(".boot-pct")!;
const bootText = bootEl.querySelector<HTMLElement>(".boot-text")!;
const RING_LEN = 2 * Math.PI * 26;
const RELEASE_REPO = "pithings/unkernel";
const GH_PROXY = "https://gh-proxy.org/";

async function resolveDistroUrl(): Promise<string> {
  const res = await fetch(`${GH_PROXY}https://api.github.com/repos/${RELEASE_REPO}/releases/latest`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`failed to resolve latest unkernel release (${res.status})`);
  const { tag_name } = (await res.json()) as { tag_name?: unknown };
  if (typeof tag_name !== "string" || !tag_name) throw new Error("latest unkernel release has no tag");
  return `${GH_PROXY}https://github.com/${RELEASE_REPO}/releases/download/${encodeURIComponent(tag_name)}/alpine.erofs`;
}

interface Tab {
  id: number;
  name: string;
  term: Terminal;
  fit: FitAddon;
  pane: HTMLElement;
  observer: ResizeObserver;
  pty: Pty | null;
  pending: string[];
  closing: boolean;
}

let vm: KernelHandle | null = null;
let guestUser: string | undefined;
const GUEST_USER = "term";
let nextId = 0;
const tabs: Tab[] = [];
let active: Tab | null = null;

const THEME = {
  background: "#0b0f0c",
  foreground: "#c8f7c5",
  cursor: "#5dff7a",
  cursorAccent: "#0b0f0c",
  selectionBackground: "#2a5a33",
  black: "#0b0f0c",
  red: "#ff6b6b",
  green: "#5dff7a",
  yellow: "#ffd866",
  blue: "#6fb3ff",
  magenta: "#d58bff",
  cyan: "#5ff2e0",
  white: "#c8f7c5",
  brightBlack: "#4a5f4d",
  brightRed: "#ff8f8f",
  brightGreen: "#8dffa0",
  brightYellow: "#ffe59a",
  brightBlue: "#94c8ff",
  brightMagenta: "#e7b0ff",
  brightCyan: "#94fff2",
  brightWhite: "#eaffea",
};

function setStatus(text: string, title = text): void {
  statusEl.textContent = text;
  statusEl.title = title;
}

function renderTabs(): void {
  tabsEl.replaceChildren(
    ...tabs.map((tab) => {
      const el = document.createElement("div");
      el.className = `tab${tab === active ? " active" : ""}`;
      el.role = "tab";
      el.tabIndex = 0;
      el.innerHTML = `<span class="label"></span><button class="close" title="Close tab">×</button>`;
      el.querySelector(".label")!.textContent = tab.name;
      el.addEventListener("click", () => selectTab(tab));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectTab(tab);
        }
      });
      el.querySelector(".close")!.addEventListener("click", (e) => {
        e.stopPropagation();
        closeTab(tab);
      });
      return el;
    }),
  );
}

function fitTab(tab: Tab): void {
  if (tab !== active) return;
  tab.fit.fit();
  tab.pty?.resize(tab.term.cols, tab.term.rows);
}

function selectTab(tab: Tab): void {
  if (active === tab) return;
  active?.pane.classList.remove("active");
  active = tab;
  tab.pane.classList.add("active");
  renderTabs();
  fitTab(tab);
  tab.term.focus();
}

async function pumpOutput(tab: Tab, pty: Pty): Promise<void> {
  const reader = pty.output.getReader();
  const decoder = new TextDecoder();
  try {
    while (!tab.closing) {
      const { done, value } = await reader.read();
      if (done) break;
      await new Promise<void>((resolve) => tab.term.write(decoder.decode(value, { stream: true }), resolve));
    }
  } catch (err) {
    if (!tab.closing) tab.term.writeln(`\r\n[connection error: ${(err as Error).message}]`);
  }
  if (!tab.closing) closeTab(tab);
}

function closeTab(tab: Tab): void {
  if (tab.closing) return;
  tab.closing = true;
  tab.pty?.close().catch(() => {});
  tab.pty = null;
  tab.observer.disconnect();
  tab.term.dispose();
  tab.pane.remove();
  const index = tabs.indexOf(tab);
  if (index !== -1) tabs.splice(index, 1);
  if (active === tab) {
    active = null;
    const next = tabs[Math.min(index, tabs.length - 1)] ?? null;
    if (next) selectTab(next);
  }
  renderTabs();
  if (tabs.length === 0 && vm) void createTab();
}

async function createTab(): Promise<void> {
  if (!vm) return;
  const tab: Tab = {
    id: nextId++,
    name: `tty${nextId - 1}`,
    term: new Terminal({
      cursorBlink: true,
      fontFamily: 'ui-monospace, "Cascadia Mono", "JetBrains Mono", Menlo, Consolas, monospace',
      fontSize: 14,
      scrollback: 5000,
      theme: THEME,
    }),
    fit: new FitAddon(),
    pane: document.createElement("div"),
    observer: new ResizeObserver(() => {}),
    pty: null,
    pending: [],
    closing: false,
  };
  tab.term.loadAddon(tab.fit);
  tab.pane.className = "pane";
  panesEl.append(tab.pane);
  tabs.push(tab);

  selectTab(tab);
  tab.term.open(tab.pane);
  fitTab(tab);

  tab.term.onData((data) => {
    if (tab.pty) void tab.pty.write(data);
    else tab.pending.push(data);
  });
  tab.term.onResize(({ cols, rows }) => {
    if (tab === active) tab.pty?.resize(cols, rows);
  });

  tab.observer = new ResizeObserver(() => fitTab(tab));
  tab.observer.observe(tab.pane);

  try {
    const pty = await vm.spawn(undefined, undefined, {
      cols: tab.term.cols,
      rows: tab.term.rows,
      ...(guestUser ? { user: guestUser } : {}),
    });
    if (tab.closing) {
      void pty.close();
      return;
    }
    tab.pty = pty;
    for (const data of tab.pending.splice(0)) void pty.write(data);
    tab.pty.resize(tab.term.cols, tab.term.rows);
    void pumpOutput(tab, pty);
  } catch (err) {
    tab.term.writeln(`\r\n[failed to start shell: ${(err as Error).message}]`);
  }
}

newTabBtn.addEventListener("click", () => {
  if (!vm) return;
  void createTab();
});

clearDataBtn.addEventListener("click", () => {
  if (!confirm("Clear terminal data? Saved files and changes in the terminal disk will be deleted, and the page will reload.")) return;
  clearDataBtn.disabled = true;
  void (async () => {
    try {
      await vm?.stop();
      await resetDataDisk();
      location.reload();
    } catch (err) {
      console.error(err);
      setStatus(`failed to clear data: ${(err as Error).message}`);
      clearDataBtn.disabled = false;
    }
  })();
});

function setBoot(pct: number | null, text: string): void {
  bootText.textContent = text;
  bootRing.classList.toggle("spin", pct === null);
  bootPct.textContent = pct === null ? "" : `${Math.round(pct)}%`;
  bootFill.style.strokeDashoffset = pct === null ? "0" : `${RING_LEN * (1 - pct / 100)}`;
}

function describeProgress(p: BootProgress): void {
  switch (p.stage) {
    case "worker":
      setBoot(0, "starting worker…");
      break;
    case "download":
      if (p.total) {
        const ratio = p.loaded / p.total;
        setBoot(ratio * 55, `downloading kernel ${Math.round(ratio * 100)}%`);
      } else {
        setBoot(null, `downloading kernel ${p.loaded} B`);
      }
      break;
    case "compile":
      setBoot(60, "compiling kernel…");
      break;
    case "compiled":
      setBoot(65, "starting kernel…");
      break;
    case "memory":
      setBoot(75, "allocating memory…");
      break;
    case "instantiate":
      setBoot(90, "instantiating kernel…");
      break;
    case "start":
      setBoot(97, "booting alpine…");
      break;
    default:
      break;
  }
}

// The image ships the account as "user"; rename it once on this browser's data disk.
async function ensureGuestUser(): Promise<void> {
  if (!vm) return;
  const U = GUEST_USER;
  const script = `
if [ -e /etc/.term ]; then exit 0; fi
set -e
[ -u /bin/busybox ] || chmod u+s /bin/busybox
if ! id ${U} >/dev/null 2>&1; then
  if ! id user >/dev/null 2>&1; then exit 3; fi
  sed -i 's|^user:x:1000:1000::/home/user:|${U}:x:1000:1000::/home/${U}:|' /etc/passwd
  sed -i 's|^user:|${U}:|' /etc/shadow
  sed -i 's/^user:/${U}:/; s/:user$/:${U}/; s/,user$/,${U}/; s/,user,/,${U},/' /etc/group
  sed -i 's/ user$/ ${U}/' /etc/doas.d/kw-user.conf
  mv /home/user /home/${U}
fi
printf 'root:${U}\\n${U}:${U}\\n' | chpasswd
touch /etc/.term
`;
  try {
    const res = await vm.exec("sh", ["-c", script], { user: "root" });
    if (res.exitCode === 0) guestUser = U;
    else console.warn(`[webterm] could not rename guest user to ${U} (exit ${res.exitCode}): ${res.stderr.trim()}`);
  } catch (err) {
    console.warn(`[webterm] could not rename guest user to ${U}:`, err);
  }
}

async function boot(): Promise<void> {
  try {
    vm = await createKernel({
      distro: await resolveDistroUrl(),
      disks: [{ kind: "data", template: "bundled" }],
      onProgress: describeProgress,
    });
    await ensureGuestUser();
    void vm.exited.then((res) => {
      setStatus(`kernel exited (${res.kind}, code ${res.code})`);
      newTabBtn.disabled = true;
    });
    statusEl.removeAttribute("title");
    statusEl.innerHTML =
      '<span class="status-dot" title="alpine ready"></span>' +
      '<button class="status-disk" type="button" title="disk persisted" aria-label="Browse disk files">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true">' +
      '<rect x="1.5" y="1.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
      '<path d="M4.5 1.5v4h7v-4M4.5 14.5v-5h7v5" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
      "</svg></button>";
    statusEl.querySelector<HTMLButtonElement>(".status-disk")!.addEventListener("click", () => {
      if (vm) void openDiskBrowser(vm, `/home/${guestUser ?? "user"}`);
    });
    newTabBtn.disabled = false;
    clearDataBtn.disabled = false;
    setBoot(100, "alpine ready");
    bootEl.classList.add("done");
    setTimeout(() => bootEl.remove(), 350);
    await createTab();
  } catch (err) {
    console.error(err);
    const msg = `boot failed: ${(err as Error).message}`;
    setBoot(0, msg);
    bootEl.classList.add("error");
    setStatus(msg);
  }
}

void boot();
