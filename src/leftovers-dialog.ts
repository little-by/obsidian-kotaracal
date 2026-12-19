import { Modal, type App } from "obsidian";
import { t } from "./i18n";
import type { Leftover, LeftoverResult } from "./leftovers";
import { fileActions } from "./removal";
import { message, type FileAction } from "./sync";

type Apply = (items: Leftover[], action: FileAction) => Promise<LeftoverResult[]>;
type ScanIssue = { path: string; error: string };

export class LeftoversDialog extends Modal {
  private errors = new Map<Leftover, string>();
  private closed = false;

  constructor(app: App, private items: Leftover[], private apply: Apply, private issues: ScanIssue[]) {
    super(app);
  }

  onOpen() {
    this.setTitle(t("检查遗留的任务笔记", "Review unmatched task notes"));
    this.render();
  }

  private render(summary = "") {
    const root = this.contentEl;
    root.empty();
    root.addClass("kc-leftovers");
    root.createEl("p", { text: t(
      "遗留笔记有任务 ID，但日历里找不到对应任务。如果任务可能还没同步，请先同步再检查。「无日期」里的任务已在日历中，只是还没排期。",
      "Unmatched notes have a task ID but no matching calendar task. If a sync is pending, sync first and scan again. Tasks in No date are already in the calendar and have no schedule yet.") });
    if (this.issues.length) {
      const details = root.createEl("details", { cls: "kc-scan-issues" });
      details.createEl("summary", { text: t(`有 ${this.issues.length} 篇无法核对，已排除`,
        `Excluded ${this.issues.length} notes that could not be verified`) });
      for (const { path, error } of this.issues) details.createEl("p", { text: path + " · " + error });
    }
    const status = root.createDiv();
    status.setAttribute("role", "status");
    status.setText(summary || (this.items.length || this.issues.length ? "" :
      t("没有发现需要核对的笔记。", "No notes need review.")));
    const close = () => this.close();
    if (!this.items.length) {
      root.createDiv("dida-controls").createEl("button", { text: t("关闭", "Close") }).onclick = close;
      return;
    }

    const panel = root.createDiv("kc-review-notes");
    const toolbar = panel.createDiv("kc-review-toolbar");
    const label = toolbar.createEl("label");
    const all = label.createEl("input", { type: "checkbox" });
    const allLabel = label.createSpan();
    const count = toolbar.createSpan();
    count.setAttribute("aria-live", "polite");
    const search = this.items.length > 6 ? panel.createEl("input", { type: "search",
      placeholder: t("筛选文件名或路径", "Filter by filename or path") }) : undefined;
    search?.setAttribute("aria-label", search.placeholder);
    const list = panel.createDiv("kc-review-list");
    const rows = this.items.map(item => {
      const row = list.createDiv("kc-review-row");
      const check = row.createEl("label");
      const input = check.createEl("input", { type: "checkbox" });
      check.createSpan({ text: item.path });
      const view = row.createEl("button", { type: "button", text: t("查看文件", "View file") });
      view.onclick = async () => {
        try {
          if (this.app.vault.getFileByPath(item.path) !== item.file) {
            throw new Error(t("文件已移动或替换，请重新检查。", "The file moved or was replaced. Scan again."));
          }
          await this.app.workspace.getLeaf("tab").openFile(item.file);
          this.close();
        } catch (error) { status.setText(message(error)); }
      };
      const error = this.errors.get(item);
      if (error) row.createDiv({ cls: "dida-error", text: error });
      return { item, row, input };
    });
    const empty = list.createEl("p", { text: t("没有匹配的文件。", "No matching files.") });
    const choices: [FileAction, string, string][] = [
      ["keep", t("本次跳过", "Skip this time"), t(
        "原位置、正文和属性都不变。下次检查时，仍未匹配的笔记会再次出现。",
        "Keep the file and its properties in place. It will appear in the next scan if still unmatched.")],
      ["archive", fileActions.archive, t(
        "保留正文和属性。以后检查时会跳过这个文件夹。",
        "Keep the note and its properties in the archive. Future scans skip this folder.")],
      ["trash", fileActions.trash, t(
        "将笔记移出原目录。清空库内回收站前，可以手动恢复。",
        "Remove the note from its folder. You can restore it manually until the vault trash is emptied.")],
    ];
    const actions = root.createDiv("kc-review-choices");
    actions.setAttribute("role", "radiogroup");
    actions.setAttribute("aria-label", t("处理方式", "Action"));
    let action: FileAction | undefined;
    for (const [key, title, help] of choices) {
      const option = actions.createEl("label");
      const input = option.createEl("input", { type: "radio", value: key });
      input.name = "kc-leftover-action";
      const body = option.createSpan();
      body.createEl("strong", { text: title });
      body.createSpan({ text: help, cls: "dida-help" });
      input.onchange = () => { action = key; update(); };
    }
    root.createEl("p", { cls: "dida-help", text: t(
      "这里只处理本地笔记，不会导入日历或更改云端任务。归档或移到回收站前会先备份。",
      "These actions only affect local notes. They do not import tasks or change cloud data. Notes are backed up locally before archiving or moving to trash.") });
    const controls = root.createDiv("dida-controls");
    controls.createEl("button", { type: "button", text: t("关闭", "Close") }).onclick = close;
    const run = controls.createEl("button", { type: "button" });
    const visible = () => rows.filter(({ row }) => !row.hidden);
    const selected = () => visible().filter(({ input }) => input.checked).map(({ item }) => item);
    const update = () => {
      const n = selected().length, total = visible().length;
      all.checked = total > 0 && n === total;
      all.disabled = !total;
      all.indeterminate = n > 0 && n < total;
      allLabel.setText(search?.value.trim() ? t("全选筛选结果", "Select all matches") : t("全选", "Select all"));
      count.setText(t(`已选 ${n} / ${total} 篇`, `${n} of ${total} selected`));
      empty.hidden = total > 0;
      run.disabled = !action || !n;
      run.className = action === "trash" ? "mod-warning" : "mod-cta";
      const verb = action === "keep" ? t("本次跳过", "Skip this time") : action === "archive"
        ? t("确认归档", "Archive") : action === "trash" ? t("确认移到回收站", "Move to trash") : t("确认处理", "Confirm action");
      run.setText(n ? t(`${verb}（${n} 篇）`, `${verb} (${n})`) : verb);
    };
    for (const { input } of rows) input.onchange = update;
    all.onchange = () => {
      for (const { input } of visible()) input.checked = all.checked;
      update();
    };
    if (search) search.oninput = () => {
      const filter = search.value.trim().toLowerCase();
      for (const { row, item, input } of rows) {
        row.hidden = !item.path.toLowerCase().includes(filter);
        if (row.hidden) input.checked = false;
      }
      update();
    };
    update();
    run.onclick = async () => {
      const items = selected();
      if (!action || !items.length || run.disabled) return;
      for (const el of root.querySelectorAll<HTMLInputElement | HTMLButtonElement>("input, button")) el.disabled = true;
      run.setText(t("处理中…", "Working…"));
      try {
        const results = await this.apply(items, action);
        if (this.closed) return;
        const done = new Set<Leftover>();
        for (const result of results) {
          if (result.ok) done.add(result.item);
          else this.errors.set(result.item, result.error);
        }
        this.items = this.items.filter(item => !done.has(item));
        const failed = items.length - done.size;
        const verb = action === "keep" ? t("已跳过", "Skipped") : action === "archive"
          ? t("已归档", "Archived") : t("已移到回收站", "Moved to trash");
        this.render(t(`${verb} ${done.size} 篇。`, `${verb} · ${done.size}. `) + (failed
          ? t(`另有 ${failed} 篇未处理，请查看文件下方的原因。`, `${failed} not processed. See the details under each file.`) : ""));
      } catch (error) {
        if (!this.closed) this.render(message(error));
      }
    };
  }

  onClose() { this.closed = true; this.contentEl.empty(); }
}
