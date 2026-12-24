import { domButtonToLinux, domCodeToLinux, type Evdev } from "unkernel";
import type { KernelSession } from "../services/kernel";

export class GraphicsView {
  private readonly panel = document.querySelector<HTMLElement>("#display-view")!;
  private readonly canvas = document.querySelector<HTMLCanvasElement>("#display-canvas")!;
  private readonly empty = document.querySelector<HTMLElement>("#display-empty")!;
  private readonly ctx = this.canvas.getContext("2d", { alpha: false, desynchronized: true })!;
  private session: KernelSession | null = null;
  private frameId = 0;
  private visible = false;
  private lastX = 0;
  private lastY = 0;
  private pointerKnown = false;
  private image: ImageData | null = null;
  private lastFrameSeq = -1;

  constructor(
    private readonly onFocusTerminal: () => void,
    private readonly passThroughKey: (event: KeyboardEvent) => boolean = () => false,
  ) {
    this.canvas.tabIndex = 0;
    this.canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    this.canvas.addEventListener("pointermove", (e) => this.onPointerMove(e));
    this.canvas.addEventListener("pointerup", (e) => this.onPointerUp(e));
    this.canvas.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    this.canvas.addEventListener("pointerenter", (e) => {
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.pointerKnown = true;
    });
    this.canvas.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    this.canvas.addEventListener("keydown", (e) => this.onKey(e, true));
    this.canvas.addEventListener("keyup", (e) => this.onKey(e, false));
    this.canvas.addEventListener("blur", () => this.releaseAll());
    this.canvas.addEventListener("contextmenu", (e) => {
      if (this.hasInput()) e.preventDefault();
    });
  }

  get isOpen(): boolean {
    return this.visible;
  }

  attach(session: KernelSession): void {
    this.session = session;
    this.image = null;
    this.lastFrameSeq = -1;
  }

  detach(): void {
    this.releaseAll();
    this.session = null;
    this.setVisible(false);
  }

  toggle(): void {
    this.setVisible(!this.visible);
  }

  setVisible(open: boolean): void {
    if (this.visible === open) return;
    this.visible = open;
    this.panel.classList.toggle("open", open);
    cancelAnimationFrame(this.frameId);
    if (open) {
      this.pointerKnown = false;
      this.lastFrameSeq = -1;
      this.draw();
      this.onFocusTerminal();
    } else {
      this.frameId = 0;
      this.releaseAll();
      this.canvas.blur();
    }
  }

  private input(): Evdev | undefined {
    const evdev = this.session?.evdev;
    if (!evdev) return undefined;
    return evdev.keyboardOpen || evdev.mouseOpen || evdev.tabletOpen ? evdev : undefined;
  }

  private hasInput(): boolean {
    return this.input() !== undefined;
  }

  private releaseAll(): void {
    this.session?.evdev?.releaseAll();
  }

  private moveAbsolute(evdev: Evdev, e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    evdev.moveTo((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  }

  private onPointerDown(e: PointerEvent): void {
    const evdev = this.input();
    if (!evdev) {
      this.onFocusTerminal();
      return;
    }
    this.canvas.focus({ preventScroll: true });
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.pointerKnown = true;
    this.canvas.setPointerCapture(e.pointerId);
    if (evdev.tabletOpen) this.moveAbsolute(evdev, e);
    const button = domButtonToLinux(e.button);
    if (button === undefined) return;
    if (evdev.tabletOpen) evdev.tabletButton(button, true);
    else if (evdev.mouseOpen) evdev.button(button, true);
    e.preventDefault();
  }

  private onPointerMove(e: PointerEvent): void {
    const evdev = this.input();
    if (!evdev) return;
    if (evdev.tabletOpen) {
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.moveAbsolute(evdev, e);
      return;
    }
    if (!evdev.mouseOpen) return;
    if (!this.pointerKnown) {
      this.pointerKnown = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      return;
    }
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (dx || dy) evdev.move(dx, dy);
  }

  private onPointerUp(e: PointerEvent): void {
    const evdev = this.input();
    if (!evdev) return;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    const button = domButtonToLinux(e.button);
    if (button === undefined) return;
    if (evdev.tabletOpen) evdev.tabletButton(button, false);
    else if (evdev.mouseOpen) evdev.button(button, false);
    e.preventDefault();
  }

  private onWheel(e: WheelEvent): void {
    const evdev = this.input();
    if (!evdev) return;
    const clicks = e.deltaY < 0 ? 1 : e.deltaY > 0 ? -1 : 0;
    if (!clicks) return;
    if (evdev.tabletOpen) evdev.tabletWheel(clicks);
    else if (evdev.mouseOpen) evdev.wheel(clicks);
    e.preventDefault();
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (this.passThroughKey(e)) return;
    const evdev = this.session?.evdev;
    if (!evdev?.keyboardOpen) return;
    const code = domCodeToLinux(e.code);
    if (code === undefined) return;
    evdev.key(code, down);
    e.preventDefault();
  }

  private draw(): void {
    this.frameId = requestAnimationFrame(() => this.draw());
    const session = this.session;
    if (!session) return;

    const size = session.displaySize();
    if (size && (this.canvas.width !== size.width || this.canvas.height !== size.height)) {
      this.canvas.width = size.width;
      this.canvas.height = size.height;
    }

    const drawn = session.drawDisplay(this.ctx);
    if (drawn !== null) {
      this.lastFrameSeq = -1;
      if (drawn) this.empty.hidden = true;
      return;
    }

    const seq = session.displayFrameSeq();
    if (seq !== null && seq === this.lastFrameSeq) {
      session.requestDisplayFrame();
      return;
    }

    const frame = session.displayFrame(this.image?.data);
    if (!frame) {
      this.empty.hidden = false;
      return;
    }
    if (seq !== null) this.lastFrameSeq = seq;
    if (
      !this.image ||
      this.image.width !== frame.width ||
      this.image.height !== frame.height ||
      this.canvas.width !== frame.width ||
      this.canvas.height !== frame.height
    ) {
      if (this.canvas.width !== frame.width || this.canvas.height !== frame.height) {
        this.canvas.width = frame.width;
        this.canvas.height = frame.height;
      }
      this.image = this.ctx.createImageData(frame.width, frame.height);
    }
    if (frame.data !== this.image.data) this.image.data.set(frame.data);
    this.ctx.putImageData(this.image, 0, 0);
    this.empty.hidden = true;
  }
}
