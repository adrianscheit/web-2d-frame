/** Tiny DOM helpers to keep UI code concise and consistent. */

type Child = Node | string | null | undefined;

export interface ElementOptions {
  class?: string;
  id?: string;
  text?: string;
  title?: string;
  attrs?: Record<string, string>;
  on?: Partial<Record<keyof HTMLElementEventMap, (event: Event) => void>>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.class) node.className = options.class;
  if (options.id) node.id = options.id;
  if (options.text !== undefined) node.textContent = options.text;
  if (options.title) node.title = options.title;
  for (const [key, value] of Object.entries(options.attrs ?? {})) {
    node.setAttribute(key, value);
  }
  for (const [event, handler] of Object.entries(options.on ?? {})) {
    node.addEventListener(event, handler as EventListener);
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(child);
  }
  return node;
}

export function button(
  label: string,
  onClick: () => void,
  options: { class?: string; title?: string; attrs?: Record<string, string> } = {},
): HTMLButtonElement {
  return el(
    "button",
    {
      class: options.class ?? "btn",
      title: options.title,
      attrs: { type: "button", ...(options.attrs ?? {}) },
      on: { click: () => onClick() },
    },
    label,
  );
}

export function select<T extends string>(
  options: readonly { value: T; label: string }[],
  value: T,
  onChange: (value: T) => void,
  attrs: Record<string, string> = {},
): HTMLSelectElement {
  const node = el("select", { attrs });
  for (const option of options) {
    const opt = el("option", { text: option.label });
    opt.value = option.value;
    if (option.value === value) opt.selected = true;
    node.append(opt);
  }
  node.addEventListener("change", () => onChange(node.value as T));
  return node;
}

export function field(labelText: string, control: HTMLElement): HTMLLabelElement {
  return el("label", { class: "field" }, el("span", { class: "field__label", text: labelText }), control);
}

export function numberInput(
  value: number,
  attrs: Record<string, string> = {},
): HTMLInputElement {
  const input = el("input", {
    class: "input",
    attrs: { type: "number", step: "any", ...attrs },
  });
  input.value = String(value);
  return input;
}

export function textInput(value: string, attrs: Record<string, string> = {}): HTMLInputElement {
  const input = el("input", { class: "input", attrs: { type: "text", ...attrs } });
  input.value = value;
  return input;
}

export function checkbox(
  labelText: string,
  checked: boolean,
  attrs: Record<string, string> = {},
): { label: HTMLLabelElement; input: HTMLInputElement } {
  const input = el("input", { attrs: { type: "checkbox", ...attrs } });
  input.checked = checked;
  const label = el("label", { class: "checkbox" }, input, el("span", { text: labelText }));
  return { label, input };
}

/** Standard Cancel / OK action row used at the bottom of modal dialogs. */
export function modalActions(onOk: () => void, onCancel: () => void, okLabel = "Apply"): HTMLElement {
  return el(
    "div",
    { class: "modal__actions" },
    el("button", {
      class: "btn",
      text: "Cancel",
      attrs: { type: "button" },
      on: { click: onCancel },
    }),
    el("button", {
      class: "btn btn--primary",
      text: okLabel,
      attrs: { type: "button" },
      on: { click: onOk },
    }),
  );
}
