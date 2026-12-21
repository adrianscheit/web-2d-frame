/** Lightweight right-click context menu rendered in the document body. */
import { el } from "./dom.ts";

export interface ContextMenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  separator?: boolean;
}

export class ContextMenu {
  private element: HTMLElement | null = null;

  private readonly onDocumentPointerDown = (event: PointerEvent) => {
    if (this.element && !this.element.contains(event.target as Node)) this.close();
  };

  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") this.close();
  };

  open(x: number, y: number, items: ContextMenuItem[]): void {
    this.close();
    const menu = el("div", { class: "context-menu", attrs: { role: "menu" } });
    for (const item of items) {
      if (item.separator) {
        menu.append(el("div", { class: "context-menu__separator" }));
        continue;
      }
      const button = el("button", {
        class: "context-menu__item",
        text: item.label,
        attrs: { type: "button", role: "menuitem" },
      });
      button.disabled = item.disabled === true;
      button.addEventListener("click", () => {
        this.close();
        item.onSelect();
      });
      menu.append(button);
    }
    document.body.append(menu);

    const rect = menu.getBoundingClientRect();
    const left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4));
    const top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 4));
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    this.element = menu;
    document.addEventListener("pointerdown", this.onDocumentPointerDown, true);
    document.addEventListener("keydown", this.onKeyDown, true);
  }

  close(): void {
    if (!this.element) return;
    this.element.remove();
    this.element = null;
    document.removeEventListener("pointerdown", this.onDocumentPointerDown, true);
    document.removeEventListener("keydown", this.onKeyDown, true);
  }
}
