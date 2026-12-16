import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { createKernel, type BootProgress, type KernelHandle, type Pty } from "unkernel";
import "./style.css";

const tabsEl = document.querySelector<HTMLElement>("#tabs")!;
const panesEl = document.querySelector<HTMLElement>("#terminals")!;
const newTabBtn = document.querySelector<HTMLButtonElement>("#new-tab")!;
const statusEl = document.querySelector<HTMLElement>("#status")!;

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
    const pty = await vm.spawn(undefined, undefined, { cols: tab.term.cols, rows: tab.term.rows });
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

function describeProgress(p: BootProgress): void {
  switch (p.stage) {
    case "download":
      setStatus(p.total ? `downloading kernel ${Math.round((p.loaded / p.total) * 100)}%` : `downloading kernel ${p.loaded} B`);
      break;
    case "compile":
      setStatus("compiling kernel…");
      break;
    case "compiled":
      setStatus("starting kernel…");
      break;
    case "memory":
      setStatus("allocating memory…");
      break;
    case "instantiate":
      setStatus("instantiating kernel…");
      break;
    case "start":
      setStatus("booting alpine…");
      break;
    default:
      break;
  }
}

async function boot(): Promise<void> {
  try {
    vm = await createKernel({
      distro: "/distros/alpine.erofs",
      disks: [{ kind: "data", template: "bundled" }],
      onProgress: describeProgress,
    });
    void vm.exited.then((res) => {
      setStatus(`kernel exited (${res.kind}, code ${res.code})`);
      newTabBtn.disabled = true;
    });
    statusEl.removeAttribute("title");
    statusEl.innerHTML =
      '<span class="status-dot" title="alpine ready"></span>' +
      '<svg class="status-disk" viewBox="0 0 16 16" aria-label="disk persisted" role="img">' +
      '<title>disk persisted</title>' +
      '<rect x="1.5" y="1.5" width="13" height="13" rx="1" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
      '<path d="M4.5 1.5v4h7v-4M4.5 14.5v-5h7v5" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
      "</svg>";
    newTabBtn.disabled = false;
    await createTab();
  } catch (err) {
    console.error(err);
    setStatus(`boot failed: ${(err as Error).message}`);
  }
}

void boot();
