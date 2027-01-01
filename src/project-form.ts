import type { Project } from "./model";
import { t } from "./i18n";
import { DIDA_ENABLED } from "./features";
import { didaList } from "./routing";

export type ListLocation = "local" | "dida" | "choose";
export type NewListPreference = "follow" | "local" | "ask";

export interface ProjectDraft {
  name: string;
  color: string;
  makeDefault: boolean;
  local: boolean;
}

/** Shared by the offline preview and the Obsidian modal. */
export function projectForm(
  container: HTMLElement, project: Project | undefined, defaultId: string,
  save: (draft: ProjectDraft) => Promise<void>, close: () => void, preview = false,
  location: ListLocation = DIDA_ENABLED ? "dida" : "local",
  preference?: NewListPreference,
) {
  const element = <K extends keyof HTMLElementTagNameMap>(el: HTMLElement, tag: K, text?: string) => {
    const child = el.ownerDocument.createElement(tag);
    if (text) child.textContent = text;
    el.append(child);
    return child;
  };
  const form = element(container, "form");
  form.className = "dida-project-form";
  const label = element(form, "label", t("清单名称", "List name"));
  const name = element(label, "input");
  name.type = "text";
  name.name = "project-name";
  name.autocomplete = "off";
  name.placeholder = t("例如，旅行计划", "e.g. Travel plans");
  name.required = true;
  name.value = project?.name || "";
  let destination: HTMLSelectElement | undefined;
  if (DIDA_ENABLED && location === "choose") {
    const source = element(form, "label", t("保存位置", "Save to"));
    const select = element(source, "select");
    destination = select;
    select.name = "project-location";
    select.className = "dropdown";
    select.required = true;
    if (preference === "ask") {
      const prompt = element(select, "option", t("请选择保存位置", "Choose where to save"));
      prompt.value = "";
      prompt.disabled = true;
    }
    element(select, "option", t("本地", "Local")).value = "local";
    element(select, "option", t("滴答清单", "Dida365")).value = "dida";
    select.value = preference === "ask" ? "" : preference === "follow" ? "dida" :
      preference === "local" || !didaList(defaultId) ? "local" : "dida";
    select.onchange = () => { error.textContent = ""; describe(); };
  }
  const chosen = () => destination?.value ?? (DIDA_ENABLED ? location : "local");

  const group = element(form, "fieldset");
  element(group, "legend", t("清单颜色", "List color"));
  const swatches = element(group, "div");
  swatches.className = "dida-swatches";
  const palette = [
    [t("海蓝", "Ocean blue"), "#5274dc"], [t("紫藤", "Wisteria"), "#9266c9"], [t("玫红", "Rose"), "#cf6086"], [t("珊瑚", "Coral"), "#d96152"],
    [t("琥珀", "Amber"), "#c78626"], [t("松绿", "Pine"), "#208b77"], [t("湖蓝", "Lake blue"), "#2389b0"], [t("石灰", "Slate"), "#768393"],
  ];
  let color = project ? project.color || "" : palette[0][1];
  const options = palette.map(([caption, hex]) => {
    const button = element(swatches, "button");
    button.type = "button";
    button.title = caption;
    button.setAttribute("aria-label", caption);
    button.style.setProperty("--dida-swatch", hex);
    button.onclick = () => choose(hex);
    return { button, hex };
  });
  const picker = element(swatches, "input");
  picker.type = "color";
  picker.title = t("自定义颜色", "Custom color");
  picker.setAttribute("aria-label", picker.title);
  const choose = (value: string) => {
    color = value;
    picker.value = /^#[0-9a-f]{6}$/i.test(value) ? value : "#808080";
    for (const { button, hex } of options) {
      const selected = color.toLowerCase() === hex;
      button.setAttribute("aria-pressed", String(selected));
      button.textContent = selected ? "✓" : "";
    }
  };
  choose(color);
  picker.oninput = () => choose(picker.value);

  const defaultLabel = element(form, "label");
  defaultLabel.className = "dida-project-default";
  const setDefault = element(defaultLabel, "input");
  setDefault.type = "checkbox";
  setDefault.checked = setDefault.disabled = project?.id === defaultId;
  defaultLabel.append(t("设为新任务的默认清单", "Use as the default list for new tasks"));
  const hint = element(form, "p");
  function describe() {
    hint.textContent = preview
    ? t("仅在本次离线预览中生效。", "Changes only apply to this offline preview.")
    : !chosen() ? t("选择仅在本地使用，或同时在滴答创建清单。", "Keep this list local or create it in Dida365 too.")
    : chosen() === "dida" && !project ? t("保存后立即在滴答创建清单并开启同步。仅手动模式下，任务需点「立即同步」。",
      "Saving creates this list in Dida365 and enables sync. In manual mode, use Sync now for tasks.")
    : chosen() === "dida" ? t("保存后立即写入滴答清单，即使当前为手动同步。", "Saving updates Dida365 immediately, even if you sync manually.")
    : t("这个清单及其中的任务只保存在本地。", "This list and its tasks stay on this device.");
  }
  describe();
  const error = element(form, "div");
  error.setAttribute("role", "alert");
  const actions = element(form, "div");
  actions.className = "dida-project-actions";
  const cancel = element(actions, "button", t("取消", "Cancel"));
  cancel.type = "button";
  cancel.onclick = close;
  const submit = element(actions, "button", project ? t("保存修改", "Save changes") : t("创建清单", "Create list"));
  submit.className = "mod-cta primary";
  submit.type = "submit";
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (!name.value.trim()) {
      error.textContent = t("请填写清单名称。", "Enter a list name.");
      name.focus();
      return;
    }
    const target = chosen();
    if (target !== "dida" && target !== "local") {
      error.textContent = t("请先选择清单的保存位置。", "Choose where to save this list.");
      destination?.focus();
      return;
    }
    error.textContent = "";
    const caption = submit.textContent;
    submit.textContent = t("正在保存…", "Saving…");
    submit.disabled = cancel.disabled = true;
    try {
      await save({ name: name.value.trim(), color: color === project?.color ? "" : color,
        makeDefault: setDefault.checked && !setDefault.disabled, local: target === "local" });
      close();
    } catch (reason) {
      error.textContent = reason instanceof Error ? reason.message
        : target === "dida" ? t("清单保存失败，请先核对滴答中的清单。", "Couldn’t save the list. Check your lists in Dida365 before trying again.")
        : t("清单保存失败，请检查库的可写权限。", "Couldn’t save the list. Check that the vault is writable.");
      submit.disabled = cancel.disabled = false;
      submit.textContent = caption;
    }
  };
  name.focus();
  name.select();
  return form;
}
