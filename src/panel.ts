// The global graph's settings panel, opened from the gear in its toolbar, like the panel on
// Obsidian's own graph: Filters first (the search, attachments, existing files only, orphans), then
// every other option, each section folding shut. Changes apply at once and are saved, as in the
// settings tab, which shows the same options, and also the ones a button on the graph is for here
// (tags: the tag toggle). On a touch screen, a tap anywhere outside it closes it (see view.ts).

import { SearchComponent, Setting, debounce, setIcon } from "obsidian";
import type DandelionPlugin from "./main";
import { SECTIONS, optionValue, setOptionValue, type Option } from "./options";
import type { GraphKind } from "./settings";

// How long typing pauses before the search (or another text option) is applied.
const TYPING_PAUSE = 400;

export class GraphPanel {
  // Each option's row, and when it applies (see `when` in options.ts).
  private rows: { el: HTMLElement; option: Option }[] = [];
  // Typing waits for a pause before it is applied: the waits not yet over.
  private typing: { cancel(): void }[] = [];

  /** Draws into `el` the options of the graph with the settings `kind`. */
  constructor(
    private plugin: DandelionPlugin,
    private kind: GraphKind,
    readonly el: HTMLElement,
  ) {}

  private get config() {
    return this.plugin.settings[this.kind];
  }

  /** Draws the panel afresh from the settings as they are now, keeping where it was scrolled to. */
  render(): void {
    const scroll = this.el.scrollTop;
    for (const wait of this.typing) wait.cancel();
    this.typing = [];
    this.rows = [];
    this.el.empty();
    for (const section of SECTIONS) {
      const sectionEl = this.el.createDiv({ cls: "dandelion-panel-section" });
      const header = sectionEl.createDiv({ cls: "dandelion-panel-header" });
      header.setAttribute("role", "button");
      header.tabIndex = 0;
      const chevron = header.createSpan({ cls: "dandelion-panel-chevron" });
      setIcon(chevron, "chevron-down");
      header.createSpan({ cls: "dandelion-panel-heading", text: section.heading });
      const body = sectionEl.createDiv({ cls: "dandelion-panel-body" });
      const folded = () =>
        this.plugin.panel.folded[section.id] ?? (section.id === "filters" ? false : true);
      const fold = () => {
        sectionEl.toggleClass("is-folded", folded());
        header.setAttribute("aria-expanded", folded() ? "false" : "true");
      };
      const flip = () => {
        this.plugin.panel.folded[section.id] = !folded();
        this.plugin.savePanel();
        fold();
      };
      header.addEventListener("click", flip);
      header.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          flip();
        }
      });
      fold();
      for (const option of section.options) {
        if (option.panel !== false) this.addOption(body, option);
      }
    }
    // A plain button, styled as Obsidian styles buttons, across the bottom of the panel.
    const reset = this.el
      .createDiv({ cls: "dandelion-panel-footer" })
      .createEl("button", { cls: "dandelion-panel-reset", text: "Reset to defaults" });
    reset.setAttribute("aria-label", "Set every option for this graph back to its default");
    reset.addEventListener("click", () => {
      void this.plugin.resetGraphSettings(this.kind).then(() => this.render());
    });
    this.showApplicable();
    this.el.scrollTop = scroll;
  }

  /** Applies option `option` set to `value` from its control, and saves it. */
  private set(option: Option, value: unknown): void {
    if (!setOptionValue(this.config, option.key, value)) return;
    this.showApplicable();
    void this.plugin.saveSettings(this);
  }

  /** `set`, once typing has paused. */
  private setAfterTyping(option: Option) {
    const wait = debounce((value: unknown) => this.set(option, value), TYPING_PAUSE, true);
    this.typing.push(wait);
    return wait;
  }

  private addOption(body: HTMLElement, option: Option): void {
    const value = optionValue(this.config, option.key);
    if (option.type === "search") {
      const row = body.createDiv({ cls: "dandelion-panel-search" });
      const search = new SearchComponent(row);
      search.setPlaceholder(option.placeholder ?? "").setValue(String(value ?? ""));
      search.inputEl.setAttribute("aria-label", option.desc);
      search.onChange(this.setAfterTyping(option));
      this.rows.push({ el: row, option });
      return;
    }
    const setting = new Setting(body).setName(option.name);
    setting.settingEl.addClass("dandelion-panel-option");
    // The description shows as the name's tooltip, so the panel stays narrow.
    setting.nameEl.setAttribute("aria-label", option.desc);
    switch (option.type) {
      case "toggle":
        setting.addToggle((t) => t.setValue(value === true).onChange((v) => this.set(option, v)));
        break;
      case "slider": {
        const format = option.format ?? ((v: number) => String(v));
        const shown = setting.nameEl.createSpan({ cls: "dandelion-panel-value" });
        const number = typeof value === "number" ? value : option.min;
        shown.setText(format(number));
        setting.settingEl.addClass("dandelion-panel-stacked");
        setting.addSlider((s) =>
          s
            .setLimits(option.min, option.max, option.step)
            .setValue(number)
            .setDynamicTooltip()
            .onChange((v) => {
              shown.setText(format(v));
              this.set(option, v);
            }),
        );
        break;
      }
      case "number":
        setting.addText((t) => {
          t.inputEl.type = "number";
          if (option.step !== undefined) t.inputEl.step = String(option.step);
          const apply = this.setAfterTyping(option);
          // Typed as text, applied as the number it is.
          t.setValue(String(value ?? "")).onChange((text) => {
            const n = Number(text);
            if (text.trim() !== "" && Number.isFinite(n)) apply(n);
          });
        });
        break;
      case "dropdown":
        setting.settingEl.addClass("dandelion-panel-stacked");
        setting.addDropdown((d) =>
          d
            .addOptions(option.options)
            .setValue(String(value ?? ""))
            .onChange((v) => this.set(option, v)),
        );
        break;
      case "text":
        setting.settingEl.addClass("dandelion-panel-stacked");
        setting.addText((t) =>
          t
            .setPlaceholder(option.placeholder ?? "")
            .setValue(String(value ?? ""))
            .onChange(this.setAfterTyping(option)),
        );
        break;
    }
    this.rows.push({ el: setting.settingEl, option });
  }

  /** Shows the options that apply to the settings as they are now, and hides the rest. */
  private showApplicable(): void {
    for (const { el, option } of this.rows) {
      el.toggle(!option.when || option.when(this.config));
    }
  }

  /** Lets go of anything waiting to be applied. */
  destroy(): void {
    for (const wait of this.typing) wait.cancel();
    this.typing = [];
  }
}
