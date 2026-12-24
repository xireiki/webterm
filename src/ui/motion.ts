import { animate, type JSAnimation } from "animejs";

interface DialogMotion {
  animation?: JSAnimation;
  closing: boolean;
}

const motion = new WeakMap<HTMLDialogElement, DialogMotion>();

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function clearDialogStyles(dialog: HTMLDialogElement): void {
  dialog.style.opacity = "";
  dialog.style.transform = "";
}

export function animateDialogOpen(dialog: HTMLDialogElement): void {
  const state = motion.get(dialog) ?? { closing: false };
  motion.set(dialog, state);
  state.animation?.cancel();
  state.animation = undefined;
  state.closing = false;
  clearDialogStyles(dialog);
  if (prefersReducedMotion()) return;
  state.animation = animate(dialog, {
    opacity: [0, 1],
    y: [10, 0],
    scale: [0.97, 1],
    duration: 180,
    ease: "outCubic",
    onComplete: () => {
      state.animation = undefined;
    },
  });
}

export function closeDialog(dialog: HTMLDialogElement): void {
  if (!dialog.open) return;
  const state = motion.get(dialog) ?? { closing: false };
  motion.set(dialog, state);
  if (state.closing) return;
  state.closing = true;
  state.animation?.cancel();
  state.animation = undefined;
  const finish = (): void => {
    state.animation = undefined;
    state.closing = false;
    if (dialog.open) dialog.close();
    clearDialogStyles(dialog);
  };
  if (prefersReducedMotion()) {
    finish();
    return;
  }
  state.animation = animate(dialog, {
    opacity: [1, 0],
    y: [0, 8],
    scale: [1, 0.97],
    duration: 140,
    ease: "inQuad",
    onComplete: finish,
  });
}
