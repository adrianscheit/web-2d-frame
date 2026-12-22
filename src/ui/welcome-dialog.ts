/** Welcome dialog shown on startup and the example project picker. */
import { el } from "./dom.ts";
import { EXAMPLES, type ExampleProject } from "./examples.ts";
import type { ModalHost } from "./modal.ts";

export type WelcomeAction = "new" | "open" | "example";

function optionButton(
  icon: string,
  title: string,
  description: string,
  action: string,
  onClick: () => void,
): HTMLButtonElement {
  return el(
    "button",
    {
      class: "welcome-option",
      attrs: { type: "button", "data-action": action },
      on: { click: onClick },
    },
    el("span", { class: "welcome-option__icon", text: icon }),
    el(
      "span",
      { class: "welcome-option__body" },
      el("span", { class: "welcome-option__title", text: title }),
      el("span", { class: "welcome-option__desc", text: description }),
    ),
  );
}

/** Startup welcome dialog offering New, Open and Load example. */
export function openWelcomeDialog(host: ModalHost): Promise<WelcomeAction | null> {
  return new Promise((resolve) => {
    let result: WelcomeAction | null = null;
    const choose = (action: WelcomeAction) => {
      result = action;
      handle.close();
    };
    const content = el(
      "div",
      { class: "modal__stack welcome" },
      el("p", {
        class: "modal__text",
        text: "2D frame editor and static structural simulator. Choose how you want to get started:",
      }),
      el(
        "div",
        { class: "welcome__options" },
        optionButton(
          "📄",
          "New project",
          "Start an empty model in Draw / Edit.",
          "welcome-new",
          () => choose("new"),
        ),
        optionButton(
          "📂",
          "Open project…",
          "Open a project JSON file from your computer.",
          "welcome-open",
          () => choose("open"),
        ),
        optionButton(
          "📐",
          "Load example",
          "Explore a worked example model.",
          "welcome-example",
          () => choose("example"),
        ),
      ),
      el("p", {
        class: "welcome__note",
        text: "🔒 Runs entirely in your browser — no cookies, no analytics, and your project stays in this browser only. ⚠️ Educational tool: results are indicative only, provided with no guarantee of accuracy.",
      }),
    );
    const handle = host.open({
      title: "👋 Welcome to Frame2D",
      content,
      width: "560px",
      onClose: () => resolve(result),
    });
  });
}

/** Example project picker opened from the welcome dialog. */
export function openExampleDialog(host: ModalHost): Promise<ExampleProject | null> {
  return new Promise((resolve) => {
    let result: ExampleProject | null = null;
    const options = EXAMPLES.map((example) =>
      optionButton(
        "📐",
        example.name,
        example.description,
        `example-${example.id}`,
        () => {
          result = example;
          handle.close();
        },
      ),
    );
    const content = el(
      "div",
      { class: "modal__stack welcome" },
      el("p", { class: "modal__text", text: "Choose an example project to load:" }),
      el("div", { class: "welcome__options" }, ...options),
    );
    const handle = host.open({
      title: "📐 Load Example",
      content,
      width: "560px",
      onClose: () => resolve(result),
    });
  });
}
