import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { ImageAddon } from "@xterm/addon-image";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebglAddon } from "@xterm/addon-webgl";
import { t } from "../domain/i18n";
import type { KernelSession, Pty } from "../services/kernel";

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
  scrollbarSliderBackground: "#2a3a2d",
  scrollbarSliderHoverBackground: "#6f8f73",
  scrollbarSliderActiveBackground: "#5dff7a",
};

const CURSOR_KEYS: Record<string, string> = {
  ArrowUp: "A",
  ArrowDown: "B",
  ArrowRight: "C",
  ArrowLeft: "D",
  Home: "H",
  End: "F",
};

function imeCursorSequence(e: KeyboardEvent, appCursor: boolean): string | null {
  const mod = 1 + (e.shiftKey ? 1 : 0) + (e.altKey ? 2 : 0) + (e.ctrlKey ? 4 : 0);
  const final = CURSOR_KEYS[e.key];
  if (final) {
    if (mod > 1) return `\x1b[1;${mod}${final}`;
    return `${appCursor ? "\x1bO" : "\x1b["}${final}`;
  }
  if (e.key === "PageUp" || e.key === "PageDown") {
    const code = e.key === "PageUp" ? 5 : 6;
    return mod > 1 ? `\x1b[${code};${mod}~` : `\x1b[${code}~`;
  }
  return null;
}

interface Tab {
  id: number;
  name: string;
  term: Terminal;
  fit: FitAddon;
  pane: HTMLElement;
  observer: ResizeObserver;
  pty: Pty | null;
  outputReader: ReadableStreamDefaultReader<Uint8Array> | null;
  pendingWrite: (() => void) | null;
  pending: string[];
  closing: boolean;
}

export class TerminalTabs {
  private readonly tabsEl = document.querySelector<HTMLElement>("#tabs")!;
  private readonly panesEl = document.querySelector<HTMLElement>("#terminals")!;
  private nextId = 0;
  private tabs: Tab[] = [];
  private active: Tab | null = null;
  private kernelExited = false;

  constructor(
    private readonly session: KernelSession,
    private readonly transformInput: (data: string) => string = (data) => data,
    private readonly passThroughKey: (event: KeyboardEvent) => boolean = () => false,
  ) {
    void session.exited.then(() => {
      this.kernelExited = true;
    });
  }

  sendActiveInput(data: string): void {
    this.active?.term.input(data);
    this.active?.term.focus();
  }

  focusActive(): void {
    this.active?.term.focus();
  }

  private renderTabs(): void {
    this.tabsEl.replaceChildren(
      ...this.tabs.map((tab) => {
        const el = document.createElement("div");
        el.className = `tab${tab === this.active ? " active" : ""}`;
        el.role = "tab";
        el.tabIndex = 0;
        el.innerHTML = `<span class="label"></span><button class="close" title="${t("common.closeTab")}">×</button>`;
        el.querySelector(".label")!.textContent = tab.name;
        el.addEventListener("click", () => this.selectTab(tab));
        el.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            this.selectTab(tab);
          }
        });
        el.querySelector(".close")!.addEventListener("click", (e) => {
          e.stopPropagation();
          this.closeTab(tab);
        });
        return el;
      }),
    );
  }

  private fitTab(tab: Tab): void {
    if (tab !== this.active) return;
    tab.fit.fit();
    tab.pty?.resize(tab.term.cols, tab.term.rows);
  }

  private selectTab(tab: Tab): void {
    if (this.active === tab) return;
    this.active?.pane.classList.remove("active");
    this.active = tab;
    tab.pane.classList.add("active");
    this.renderTabs();
    this.fitTab(tab);
    tab.term.focus();
  }

  private async pumpOutput(tab: Tab, pty: Pty): Promise<void> {
    const reader = pty.output.getReader();
    tab.outputReader = reader;
    const decoder = new TextDecoder();
    try {
      while (!tab.closing) {
        const { done, value } = await reader.read();
        if (done) break;
        await new Promise<void>((resolve) => {
          if (tab.closing) {
            resolve();
            return;
          }
          tab.pendingWrite = resolve;
          tab.term.write(decoder.decode(value, { stream: true }), () => {
            tab.pendingWrite = null;
            resolve();
          });
        });
      }
    } catch (err) {
      if (!tab.closing) tab.term.writeln(`\r\n${t("tabs.connectionError", { error: (err as Error).message })}`);
    }
    if (tab.outputReader === reader) tab.outputReader = null;
    if (!tab.closing) this.closeTab(tab);
  }

  private closeTab(tab: Tab): void {
    if (tab.closing) return;
    tab.closing = true;
    tab.outputReader?.cancel().catch(() => {});
    tab.outputReader = null;
    tab.pendingWrite?.();
    tab.pendingWrite = null;
    tab.pty?.close().catch(() => {});
    tab.pty = null;
    tab.observer.disconnect();
    tab.term.dispose();
    tab.pane.remove();
    const index = this.tabs.indexOf(tab);
    if (index !== -1) this.tabs.splice(index, 1);
    if (this.active === tab) {
      this.active = null;
      const next = this.tabs[Math.min(index, this.tabs.length - 1)] ?? null;
      if (next) this.selectTab(next);
    }
    this.renderTabs();
    if (this.tabs.length === 0 && !this.kernelExited) void this.createTab();
  }

  async createTab(): Promise<void> {
    const id = this.nextId++;
    await document.fonts.load('14px "Webterm Mono"').catch(() => {});
    const tab: Tab = {
      id,
      name: t("tabs.term", { id }),
      term: new Terminal({
        allowProposedApi: true,
        cursorBlink: true,
        fontFamily: '"Webterm Mono", ui-monospace, "Cascadia Mono", "JetBrains Mono", Menlo, Consolas, monospace',
        fontSize: 14,
        scrollback: 5000,
        theme: THEME,
      }),
      fit: new FitAddon(),
      pane: document.createElement("div"),
      observer: new ResizeObserver(() => {}),
      pty: null,
      outputReader: null,
      pendingWrite: null,
      pending: [],
      closing: false,
    };
    tab.term.loadAddon(tab.fit);
    tab.term.loadAddon(new ImageAddon());
    tab.term.loadAddon(new Unicode11Addon());
    tab.term.unicode.activeVersion = "11";
    tab.pane.className = "pane";
    this.panesEl.append(tab.pane);
    this.tabs.push(tab);

    this.selectTab(tab);
    tab.term.open(tab.pane);
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      tab.term.loadAddon(webgl);
    } catch {
      // 无 WebGL2 时保持 DOM 渲染器
    }
    this.fitTab(tab);

    tab.term.attachCustomKeyEventHandler((e) => {
      if (e.type === "keydown" && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        e.stopPropagation();
        const selection = tab.term.getSelection();
        if (selection) void navigator.clipboard.writeText(selection).catch(() => {});
        return false;
      }
      if (this.passThroughKey(e)) return false;
      if (e.type !== "keydown" || (e.keyCode !== 229 && e.keyCode !== 0)) return true;
      const sequence = imeCursorSequence(e, tab.term.modes.applicationCursorKeysMode);
      if (!sequence) return true;
      e.preventDefault();
      e.stopPropagation();
      tab.term.input(sequence);
      return false;
    });

    tab.term.onTitleChange((title) => {
      tab.name = title.trim() || t("tabs.term", { id });
      this.renderTabs();
    });

    let touch: { y: number; acc: number } | null = null;
    tab.pane.addEventListener("touchstart", (e) => {
      touch = e.touches.length === 1 ? { y: e.touches[0].clientY, acc: 0 } : null;
    }, { passive: true });
    tab.pane.addEventListener("touchmove", (e) => {
      if (!touch || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      const xtermEl = tab.pane.querySelector<HTMLElement>(".xterm");
      const lineHeight = Math.max(1, (xtermEl?.clientHeight ?? tab.pane.clientHeight) / Math.max(1, tab.term.rows));
      touch.acc += touch.y - y;
      touch.y = y;
      const lines = Math.trunc(touch.acc / lineHeight);
      if (lines !== 0) {
        touch.acc -= lines * lineHeight;
        tab.term.scrollLines(lines);
      }
      e.preventDefault();
    }, { passive: false });
    const endTouch = (): void => {
      touch = null;
    };
    tab.pane.addEventListener("touchend", endTouch, { passive: true });
    tab.pane.addEventListener("touchcancel", endTouch, { passive: true });

    tab.term.onData((raw) => {
      const data = this.transformInput(raw);
      if (tab.pty) void tab.pty.write(data);
      else tab.pending.push(data);
    });
    tab.term.onResize(({ cols, rows }) => {
      if (tab === this.active) tab.pty?.resize(cols, rows);
    });

    tab.observer = new ResizeObserver(() => this.fitTab(tab));
    tab.observer.observe(tab.pane);

    try {
      const pty = await this.session.spawnShell({
        cols: tab.term.cols,
        rows: tab.term.rows,
        ...(this.session.guestUser ? { user: this.session.guestUser } : {}),
      });
      if (tab.closing) {
        void pty.close();
        return;
      }
      tab.pty = pty;
      for (const data of tab.pending.splice(0)) void pty.write(data);
      tab.pty.resize(tab.term.cols, tab.term.rows);
      void this.pumpOutput(tab, pty);
    } catch (err) {
      tab.term.writeln(`\r\n${t("tabs.shellFailed", { error: (err as Error).message })}`);
    }
  }
}
