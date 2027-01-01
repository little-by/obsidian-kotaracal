import { Modal, type App } from "obsidian";
import { localList } from "./features";
import { t } from "./i18n";
import { listChoices, type ListPlan } from "./list-merge";
import { didaList, listLabel } from "./routing";
import type { State } from "./sync";
import { ApprovalCancelled } from "./upload-review";

class MergeListsDialog extends Modal {
  private result?: ListPlan;

  constructor(app: App, private state: State, private choices: ReturnType<typeof listChoices>,
    private enable: boolean, private done: (result?: ListPlan) => void) { super(app); }

  onOpen() {
    const { contentEl: root, enable, state, choices: { selected, targets } } = this;
    this.setTitle(enable ? t("开启清单同步", "Enable list sync") : t("合并清单", "Merge lists"));
    root.addClass("kc-merge-dialog");
    const field = root.createEl("label", { cls: "dida-field" });
    field.createSpan({ text: enable ? t("同步到", "Sync to") : t("合并到", "Merge into") });
    const target = field.createEl("select", { cls: "dropdown kc-merge-target" });
    for (const p of targets) {
      const text = p ? listLabel(p) + (targets.some(q => q && q.id !== p.id && listLabel(q) === listLabel(p))
        ? " · " + p.id.slice(-6) : "") : t("在滴答新建「" + selected[0].name + "」", "Create “" + selected[0].name + "” in Dida365");
      target.createEl("option", { value: p?.id ?? "", text });
    }
    const preview = root.createDiv("kc-merge-preview");
    preview.setAttribute("aria-live", "polite");
    const actions = root.createDiv("dida-controls");
    actions.createEl("button", { type: "button", cls: "kc-merge-cancel", text: t("取消", "Cancel") }).onclick = () => this.close();
    const submit = actions.createEl("button", { type: "button", cls: "mod-cta kc-merge-submit" });
    const sources = () => selected.filter(p => p.id !== target.value);
    const update = () => {
      preview.empty();
      const from = sources();
      const cloud = !target.value || didaList(target.value);
      const to = targets.find(p => p?.id === target.value);
      const total = state.entries.filter(e => !e.cleanup && from.some(p => p.id === e.task.projectId)).length;
      preview.createEl("strong", { text: t("将移动 " + total + " 项任务", "Tasks to move · " + total) });
      const names = preview.createEl("ul");
      for (const p of from) {
        const count = state.entries.filter(e => !e.cleanup && p.id === e.task.projectId).length;
        names.createEl("li", { text: listLabel(p) + " · " + count });
      }
      const help = (text: string) => preview.createEl("p", { cls: "dida-help", text });
      if (to) help(t("保留目标「" + to.name + "」和其中的任务。同名任务不会自动去重。",
        "Keep “" + to.name + "” and its tasks. Matching task titles are not deduplicated."));
      if (from.some(p => localList(p.id))) {
        help(t("成功后移除已合并的自建本地清单。内置收件箱清空或隐藏，笔记留在原处。",
          "Merged custom local lists are removed after success. The built-in inbox is emptied or hidden. Notes stay in place."));
        const original = from.find(p => localList(p.id) && p.id === state.defaultProject);
        if (original) {
          help(t("新的默认清单为「" + (to?.name ?? original.name) + "」。", "New default list · " + (to?.name ?? original.name)));
        }
      }
      if (from.some(p => didaList(p.id))) {
        help(t("会在滴答移动本机已同步的任务，其他设备同步后也会看到变化。云端原清单和未下载的历史任务会保留。",
          "Synced tasks will move on Dida365 and other devices after sync. Original cloud lists and history outside this device are retained."));
        if (from.some(p => didaList(p.id) && p.id === state.defaultProject)) {
          help(t("原滴答清单仍是新建任务的默认清单。", "The original Dida365 list remains the default for new tasks."));
        }
      }
      if (cloud) help(t("确认后立即同步涉及的滴答清单。共享清单的成员可能看到任务描述和启用了正文同步的笔记内容。",
        "Confirm to sync the affected Dida365 lists now. Shared list members may see descriptions and synced note bodies."));
      submit.setText(enable ? t("确认并同步", "Confirm and sync") :
        cloud ? t("确认合并并同步", "Merge and sync") : t("确认合并", "Confirm merge"));
      submit.disabled = !from.length;
    };
    target.onchange = update;
    submit.onclick = () => {
      if (submit.disabled || !targets.some(p => (p?.id ?? "") === target.value)) return;
      this.result = { sources: sources().map(p => p.id), target: target.value || null };
      this.close();
    };
    update();
  }
  onClose() { this.contentEl.empty(); this.done(this.result); }
}

export async function chooseListPlan(app: App, state: State, connected: boolean, ids: string[], enable: boolean) {
  const choices = listChoices(state, connected, ids, enable);
  const result = await new Promise<ListPlan | undefined>(done => new MergeListsDialog(app, state, choices, enable, done).open());
  if (!result) throw new ApprovalCancelled(t("已取消。", "Cancelled."));
  return result;
}
