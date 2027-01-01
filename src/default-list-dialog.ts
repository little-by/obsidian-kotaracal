import { Modal, type App } from "obsidian";
import { LOCAL_INBOX, localList } from "./features";
import { t } from "./i18n";
import type { Project } from "./model";
import { listLabel } from "./routing";

type DefaultChoice = { id: string; hideInbox: boolean };

function defaultReason(current?: Project) {
  if (!current) return t("原默认清单已不可用。", "Your previous default list is unavailable.");
  if (current.id === LOCAL_INBOX) return t(
    "本地收件箱不会同步。存到这里的新任务只在本机可见。",
    "The local inbox doesn’t sync. New tasks saved there stay on this device.");
  if (localList(current.id)) return t(
    "「" + current.name + "」是仅本地清单，里面的新任务不会同步。",
    "“" + current.name + "” is local only. New tasks saved there won’t sync.");
  return t("默认清单「" + current.name + "」目前没有同步。", "Your default list “" + current.name + "” isn’t syncing.");
}

class DefaultListDialog extends Modal {
  private result?: DefaultChoice;

  constructor(app: App, private current: Project | undefined, private targets: Project[],
    private offerHide: boolean, private done: (choice?: DefaultChoice) => void) { super(app); }

  onOpen() {
    this.setTitle(t("要让新建任务默认同步吗？", "Sync new tasks by default?"));
    const { contentEl: root, targets } = this;
    root.createEl("p", { text: defaultReason(this.current) });
    const field = root.createEl("label", { cls: "dida-field" });
    field.createSpan({ text: t("新建任务的默认清单", "Default list for new tasks") });
    const select = field.createEl("select", { cls: "dropdown kc-default-target" });
    for (const project of targets) select.createEl("option", { value: project.id, text: listLabel(project) });
    select.value = targets[0].id;

    const row = root.createEl("label", { cls: "dida-check" });
    const hide = row.createEl("input", { type: "checkbox", cls: "kc-single-inbox" });
    row.createSpan({ text: t("隐藏空的本地收件箱", "Hide the empty local inbox") });
    hide.checked = true;
    const update = () => { row.hidden = !this.offerHide || select.value !== "inbox"; };
    select.onchange = update;
    update();

    root.createEl("p", { cls: "dida-help", text: t(
      "仅为当前同步方式记住这个选择，切回来时自动恢复。已有任务不会移动。可在「常规 → 默认清单」中更改。",
      "This choice is saved for this service and restored when you switch back. Existing tasks stay in place. Change it in General → Default list.") });
    const buttons = root.createDiv("dida-controls");
    const keep = buttons.createEl("button", { type: "button", cls: "kc-default-keep",
      text: t("保留原设置", "Keep current default") });
    keep.onclick = () => this.close();
    const apply = buttons.createEl("button", { type: "button", cls: "mod-cta kc-default-apply",
      text: t("设为默认清单", "Set as default") });
    apply.onclick = () => {
      const id = select.value;
      if (!targets.some(p => p.id === id)) return;
      this.result = { id, hideInbox: this.offerHide && id === "inbox" && hide.checked };
      this.close();
    };
    select.focus();
  }

  onClose() {
    this.contentEl.empty();
    this.done(this.result);
  }
}

export async function chooseSyncDefault(app: App, current: Project | undefined, targets: Project[],
  offerHide: boolean): Promise<DefaultChoice | undefined> {
  if (!targets.length) return undefined;
  return new Promise(resolve => new DefaultListDialog(app, current, targets, offerHide, resolve).open());
}
