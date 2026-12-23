const bound = new WeakSet<HTMLDialogElement>();

export function createDialogHeader(title: string): HTMLElement {
  const header = document.createElement("header");
  header.className = "dialog-head";
  const h = document.createElement("h3");
  h.textContent = title;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "dialog-close";
  close.title = "Close";
  close.setAttribute("aria-label", "Close");
  close.textContent = "×";
  header.append(h, close);
  return header;
}

export function bindDialog(dialog: HTMLDialogElement): void {
  if (bound.has(dialog)) return;
  bound.add(dialog);
  dialog.addEventListener("click", (e) => {
    const target = e.target as Element;
    if (target === dialog || target.closest(".dialog-close")) dialog.close();
  });
}
