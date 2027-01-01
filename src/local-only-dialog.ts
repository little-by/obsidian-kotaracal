import { Modal, type App } from "obsidian";
import { t } from "./i18n";
import type { Task } from "./model";
import { ApprovalCancelled } from "./upload-review";

class LocalOnlyDialog extends Modal {
  private confirmed = false;

  constructor(app: App, private listName: string, private tasks: Task[],
    private done: (confirmed: boolean) => void) { super(app); }

  onOpen() {
    const { tasks, listName, contentEl: root } = this;
    this.setTitle(t("只在本机保留「" + listName + "」？", "Keep “" + listName + "” on this device only?"));
    root.addClass("kc-local-only");
    const count = tasks.length;
    const row = (title: string, text: string, cls: string) => {
      const box = root.createDiv(cls);
      box.createEl("strong", { text: title });
      box.createDiv({ text });
    };
    row(t("本机保留", "On this device"),
      t(count + " 项任务和已有笔记。以后在这里修改，不会再传到滴答。",
        "Keep " + count + " tasks and their notes. Future edits stay on this device."), "kc-local-keep");
    row(t("滴答删除", "Deleted from Dida365"),
      t("删除下面 " + count + " 项任务，其他设备上的滴答也会移除它们。滴答清单和未下载的任务保留。",
        "Remove the " + count + " tasks below from Dida365 on all devices. Keep the list and tasks not downloaded here."), "kc-cloud-delete");
    root.createEl("p", { cls: "dida-help", text: t(
      "本机只保留插件支持的字段。检测到提醒、附件、评论或检查项日期等资料时会停止删除。滴答接口可能未返回所有资料，请先在滴答核对并另行备份。",
      "Only supported fields are kept locally. Deletion stops if reminders, attachments, comments, checklist dates or other unsupported details are detected. The API may omit details. Check Dida365 and back up important data first.") });
    const list = root.createEl("ul", { cls: "kc-delete-tasks" });
    list.setAttribute("aria-label", t("要从滴答删除的任务", "Tasks to delete from Dida365"));
    list.tabIndex = 0;
    for (const task of tasks) {
      const item = list.createEl("li");
      item.createSpan({ text: task.title });
      const info = [
        task.parentId ? t("子任务", "Subtask") : "",
        task.status === 2 ? t("已完成", "Completed") : task.status === -1 ? t("已放弃", "Abandoned") : "",
        (task.startDate || task.dueDate || "").slice(0, 10),
      ].filter(Boolean);
      if (info.length) item.createEl("small", { text: info.join(" · ") });
    }
    root.createEl("p", { cls: "dida-help", text: t(
      "共享清单成员也会失去这些任务。只想暂时停用？请取消并选择「暂停同步」。",
      "Shared list members will lose these tasks too. To keep both copies, cancel and select Pause sync.") });
    const label = root.createEl("label", { cls: "dida-check" });
    const agree = label.createEl("input", { type: "checkbox", cls: "kc-delete-agree" });
    label.createSpan({ text: t("我已核对任务，确认从滴答删除", "I reviewed these tasks and want to delete them from Dida365") });
    const buttons = root.createDiv("dida-controls");
    const cancel = buttons.createEl("button", { type: "button", cls: "kc-delete-cancel", text: t("取消", "Cancel") });
    cancel.onclick = () => this.close();
    const submit = buttons.createEl("button", { type: "button", cls: "mod-warning kc-delete-submit",
      text: t("从滴答删除 " + count + " 项", "Delete " + count + " from Dida365") });
    submit.disabled = true;
    agree.onchange = () => { submit.disabled = !agree.checked; };
    submit.onclick = () => {
      if (submit.disabled || !agree.checked) return;
      this.confirmed = true;
      this.close();
    };
    cancel.focus();
  }

  onClose() {
    this.contentEl.empty();
    this.done(this.confirmed);
  }
}

export async function confirmLocalOnly(app: App, name: string, tasks: Task[]) {
  const ok = await new Promise<boolean>(resolve => new LocalOnlyDialog(app, name, tasks, resolve).open());
  if (!ok) throw new ApprovalCancelled(t("已取消。", "Cancelled."));
}
