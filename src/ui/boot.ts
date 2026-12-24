import { animate, stagger } from "animejs";
import { t } from "../domain/i18n";
import type { BootProgress } from "../services/kernel";
import { onLocaleChange } from "./i18n";
import { prefersReducedMotion } from "./motion";

const RING_LEN = 2 * Math.PI * 26;

export class BootScreen {
  private readonly el = document.querySelector<HTMLElement>("#boot")!;
  private readonly ring = this.el.querySelector<SVGSVGElement>(".boot-ring")!;
  private readonly fill = this.el.querySelector<SVGCircleElement>(".boot-fill")!;
  private readonly pct = this.el.querySelector<HTMLElement>(".boot-pct")!;
  private readonly text = this.el.querySelector<HTMLElement>(".boot-text")!;
  private readonly logEl = this.el.querySelector<HTMLElement>(".boot-log")!;
  private readonly retry = document.createElement("button");
  private logLines: string[] = [];
  private logStopped = false;

  constructor(onRetry: () => void) {
    this.retry.type = "button";
    this.retry.className = "boot-retry";
    this.retry.textContent = t("common.retry");
    this.retry.hidden = true;
    onLocaleChange(() => {
      this.retry.textContent = t("common.retry");
    });
    this.retry.addEventListener("click", () => {
      this.retry.hidden = true;
      this.el.classList.remove("error");
      this.logStopped = false;
      this.logLines = [];
      this.logEl.textContent = "";
      this.set(0, t("common.booting"));
      onRetry();
    });
    this.el.append(this.retry);
    if (!prefersReducedMotion()) {
      animate(this.el.querySelectorAll(".boot-gauge, .boot-text, .boot-log"), {
        opacity: [0, 1],
        y: [8, 0],
        duration: 260,
        delay: stagger(70),
        ease: "outCubic",
      });
    }
  }

  status(text: string, pct: number | null = null): void {
    this.set(pct, text);
  }

  log(line: string): void {
    if (this.logStopped) return;
    this.logLines.push(line);
    if (this.logLines.length > 200) this.logLines.splice(0, this.logLines.length - 200);
    this.logEl.textContent = this.logLines.join("\n");
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  describe(p: BootProgress): void {
    switch (p.stage) {
      case "worker":
        this.set(0, t("boot.worker"));
        break;
      case "download":
        if (p.total) {
          const ratio = p.loaded / p.total;
          this.set(ratio * 55, t("boot.downloading", { percent: Math.round(ratio * 100) }));
        } else {
          this.set(null, t("boot.downloadingBytes", { bytes: p.loaded }));
        }
        break;
      case "compile":
        this.set(60, t("boot.compiling"));
        break;
      case "compiled":
        this.set(65, t("boot.starting"));
        break;
      case "memory":
        this.set(75, t("boot.allocating"));
        break;
      case "instantiate":
        this.set(90, t("boot.instantiating"));
        break;
      case "start":
        this.set(97, t("boot.bootingAlpine"));
        break;
      default:
        break;
    }
  }

  done(): void {
    this.logStopped = true;
    this.set(100, t("boot.ready"));
    this.el.classList.add("done");
    const finish = (): void => {
      this.el.style.opacity = "";
      this.el.style.transform = "";
      this.el.remove();
    };
    if (prefersReducedMotion()) {
      finish();
      return;
    }
    animate(this.el, {
      opacity: [1, 0],
      scale: [1, 1.02],
      duration: 300,
      ease: "inQuad",
      onComplete: finish,
    });
  }

  fail(msg: string): void {
    this.set(0, msg);
    this.el.classList.add("error");
    this.retry.hidden = false;
  }

  private set(pct: number | null, text: string): void {
    this.text.textContent = text;
    this.ring.classList.toggle("spin", pct === null);
    this.pct.textContent = pct === null ? "" : `${Math.round(pct)}%`;
    this.fill.style.strokeDashoffset = pct === null ? "0" : `${RING_LEN * (1 - pct / 100)}`;
  }
}
