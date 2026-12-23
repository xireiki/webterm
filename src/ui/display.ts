import type { KernelSession } from "../services/kernel";

export class GraphicsView {
  private readonly panel = document.querySelector<HTMLElement>("#display-view")!;
  private readonly canvas = document.querySelector<HTMLCanvasElement>("#display-canvas")!;
  private readonly empty = document.querySelector<HTMLElement>("#display-empty")!;
  private readonly ctx = this.canvas.getContext("2d")!;
  private session: KernelSession | null = null;
  private frameId = 0;
  private visible = false;

  constructor(private readonly onFocusTerminal: () => void) {
    this.panel.addEventListener("pointerdown", () => this.onFocusTerminal());
  }

  get isOpen(): boolean {
    return this.visible;
  }

  attach(session: KernelSession): void {
    this.session = session;
  }

  detach(): void {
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
      this.draw();
      this.onFocusTerminal();
    } else {
      this.frameId = 0;
    }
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
      if (drawn) this.empty.hidden = true;
      return;
    }

    const frame = session.displayFrame();
    if (!frame) {
      this.empty.hidden = false;
      return;
    }
    if (this.canvas.width !== frame.width || this.canvas.height !== frame.height) {
      this.canvas.width = frame.width;
      this.canvas.height = frame.height;
    }
    const image = this.ctx.createImageData(frame.width, frame.height);
    image.data.set(frame.data);
    this.ctx.putImageData(image, 0, 0);
    this.empty.hidden = true;
  }
}
