/**
 * Standard modal dialog system (dimmed backdrop, X button, backdrop click,
 * Escape key). Used for dialogs, confirmations and the solver progress modal.
 */
import { el } from "./dom.ts";

export interface ModalOptions {
  title: string;
  content: HTMLElement;
  /** Default true. Non-dismissible modals (e.g. solver progress) cannot be closed by the user. */
  dismissible?: boolean;
  width?: string;
  onClose?: () => void;
}

export interface ModalHandle {
  close(): void;
  element: HTMLElement;
}

interface OpenModal {
  backdrop: HTMLElement;
  dialog: HTMLElement;
  dismissible: boolean;
  close: () => void;
}

export class ModalHost {
  private readonly modals: OpenModal[] = [];

  constructor(private readonly root: HTMLElement) {
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const top = this.modals[this.modals.length - 1];
      if (!top) return;
      // Consume the event so the canvas editor does not also treat Escape as
      // "cancel current tool" while a modal dialog is open.
      event.stopImmediatePropagation();
      if (top.dismissible) top.close();
    });
  }

  open(options: ModalOptions): ModalHandle {
    const dismissible = options.dismissible !== false;
    const dialog = el("div", { class: "modal", attrs: { role: "dialog", "aria-modal": "true" } });
    if (options.width) dialog.style.maxWidth = options.width;

    const header = el(
      "div",
      { class: "modal__header" },
      el("h2", { class: "modal__title", text: options.title }),
    );
    const body = el("div", { class: "modal__body" }, options.content);
    dialog.append(header, body);

    const backdrop = el("div", { class: "modal-backdrop" }, dialog);

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      backdrop.remove();
      const index = this.modals.findIndex((m) => m.backdrop === backdrop);
      if (index >= 0) this.modals.splice(index, 1);
      options.onClose?.();
    };

    if (dismissible) {
      header.append(
        el("button", {
          class: "modal__close",
          text: "✕",
          attrs: { type: "button", "aria-label": "Close dialog" },
          on: { click: close },
        }),
      );
      backdrop.addEventListener("click", (event) => {
        if (event.target === backdrop) close();
      });
    }

    this.root.append(backdrop);
    this.modals.push({ backdrop, dialog, dismissible, close });
    return { close, element: dialog };
  }

  closeAll(): void {
    for (const modal of [...this.modals]) modal.close();
  }
}

/** Promise-based confirmation dialog. Resolves true on confirm. */
export function confirmDialog(
  host: ModalHost,
  title: string,
  message: string,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
): Promise<boolean> {
  return new Promise((resolve) => {
    let result = false;
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", { class: "modal__text", text: message }),
      el(
        "div",
        { class: "modal__actions" },
        el("button", {
          class: "btn",
          text: cancelLabel,
          attrs: { type: "button" },
          on: {
            click: () => {
              handle.close();
            },
          },
        }),
        el("button", {
          class: "btn btn--primary",
          text: confirmLabel,
          attrs: { type: "button" },
          on: {
            click: () => {
              result = true;
              handle.close();
            },
          },
        }),
      ),
    );
    const handle = host.open({
      title,
      content,
      onClose: () => resolve(result),
    });
  });
}

/** Promise-based alert dialog. */
export function alertDialog(host: ModalHost, title: string, message: string): Promise<void> {
  return new Promise((resolve) => {
    const content = el(
      "div",
      { class: "modal__stack" },
      el("p", { class: "modal__text", text: message }),
      el(
        "div",
        { class: "modal__actions" },
        el("button", {
          class: "btn btn--primary",
          text: "OK",
          attrs: { type: "button" },
          on: { click: () => handle.close() },
        }),
      ),
    );
    const handle = host.open({ title, content, onClose: () => resolve() });
  });
}
