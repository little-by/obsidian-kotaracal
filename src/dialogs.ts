import { App, Modal, Notice, Setting, type DropdownComponent, type ToggleComponent } from "obsidian";
import { settingFields } from "./setting-fields";
import { allowedDefault, methodLabel } from "./default-lists";
import { DEFAULT_NOTE_PREFIX, validateNotePrefix } from "./note-keys";
import type { DavKind } from "./dav-client";
import { canMove, dav, didaList, didaSelected, inactiveService, listLabel, serviceActive, syncedLists, syncLabel, didaEntrySelected, workspaceLists } from "./routing";
import { bindingSnapshot } from "./dida-scope";
import { listTable } from "./list-table";
import { mergeable } from "./list-merge";
import { DIDA_ENABLED, localList } from "./features";
import { guideButton } from "./guide";
import { ApprovalCancelled } from "./upload-review";
import { t, locale } from "./i18n";
import { addDays } from "./calendar-dates";
import type { ChecklistItem, Project, Task } from "./model";
import { projectForm, type ListLocation, type ProjectDraft } from "./project-form";
import { applyTheme, themeNames } from "./themes";
import type { DescriptionSnapshot, NoteMode } from "./notes";
import { parentProblem } from "./hierarchy";
import { fileActions, reviewIssueNote, type ReviewedNote } from "./removal";
import { labels, differences, type Field } from "./merge";
import { hasProblem, historyDays, message, pending, type Entry, type State, type FileAction } from "./sync";

function button(parent: HTMLElement, label: string, action: () => void | Promise<void>, primary = false) {
  const el = parent.createEl("button", { text: label, type: "button" });
  if (primary) el.addClass("mod-cta");
  el.onclick = () => {
    action()?.catch(() => new Notice(t("操作失败，请重试。", "The operation failed. Try again.")));
  };
  return el;
}

function field(parent: HTMLElement, caption: string) {
  const label = parent.createEl("label", { cls: "dida-field" });
  label.createSpan({ text: caption });
  return label;
}

function select(parent: HTMLElement, options: [string, string][], value: string) {
  const el = parent.createEl("select", { cls: "dropdown" });
  for (const [id, text] of options) el.createEl("option", { value: id, text });
  el.value = value;
  return el;
}

export interface UploadReview {
  lists?: { names: string[]; future: boolean; reimport?: boolean };
  notePrefix?: string;
  resumeCount?: number;
  body?: boolean;
  notes?: { count: number; pending: number; future: boolean };
  when?: "sync" | "manual" | "auto" | "transfer";
  native?: { path: string; list: string; summary: string };
}

function backupNotice(parent: HTMLElement) {
  parent.createEl("p", { cls: "dida-help dida-backup-hint", text: t(
    "批量修改前，插件会在本地插件目录的 backups 文件夹中保留恢复副本。副本可能包含整篇笔记，请仅供自己使用。",
    "Local recovery copies for batch changes are kept in the plugin’s backups folder. They may contain entire notes. Keep this folder private.") });
}

// Only an explicit click after reviewing each requested scope can approve it.
// Dismissing via Esc, the back button or the backdrop must also settle the caller.
class UploadReviewDialog extends Modal {
  private approved = false;
  constructor(app: App, private review: UploadReview, private finish: (approved: boolean) => void) { super(app); }
  onOpen() {
    const { body, notes, native, when = "sync" } = this.review;
    this.setTitle(DIDA_ENABLED && body && !native ? t("与滴答清单同步哪些内容？", "What syncs with Dida365?")
      : t("确认同步范围", "Review sync scope"));
    const group = this.contentEl.createDiv("dida-upload-review");
    group.createEl("p", { text: t(
      "同步只涉及任务和下方选定的内容，不会上传整个笔记库。数据从本机直达所选服务，不经过开发者服务器。共享清单成员可能看到任务和描述。",
      "KotaraCal connects directly to your chosen service without uploading your whole vault. The developer receives no notes or credentials. People sharing a list may see its tasks and descriptions.") });
    const choices: HTMLInputElement[] = [];
    const consent = (section: HTMLElement, scope: "body" | "native" | "account" | "lists", caption: string) => {
      const label = section.createEl("label", { cls: "dida-check" });
      const input = label.createEl("input", { type: "checkbox" });
      input.dataset.upload = scope;
      label.createSpan({ text: caption });
      choices.push(input);
    };
    if (DIDA_ENABLED && this.review.lists) {
      const { names, future } = this.review.lists;
      const section = group.createEl("section");
      section.createEl("strong", { text: this.review.lists.reimport ? t("重新下载滴答任务", "Download Dida365 tasks again")
        : t("开启滴答同步", "Enable Dida365 sync") });
      if (names.length) section.createEl("p", { text: names.join(t("、", ", ")) });
      section.createEl("p", { text: this.review.lists.reimport ? t("下次同步会下载这份清单里现有的任务。本机已有任务和笔记原样保留，可能看到两份同名任务。已从滴答删除的任务不会恢复。",
        "The next sync downloads tasks still in this list. Local tasks and notes stay here, so you may see duplicates. Tasks deleted from Dida365 won’t be restored.") : t("下次同步会合并暂停期间的修改，包括待上传的任务和已授权的笔记正文。",
        "The next sync will reconcile edits made while paused, including pending tasks and approved note bodies.") });
      consent(section, "lists", future ? t("同步全部滴答清单，包括以后新增的清单", "Sync all Dida365 lists, including future lists")
        : t("启用上方清单的双向同步", "Enable two-way sync for the listed items"));
    }
    if (DIDA_ENABLED && this.review.resumeCount) {
      const section = group.createEl("section");
      const count = this.review.resumeCount;
      section.createEl("strong", { text: t("恢复滴答清单同步", "Resume Dida365 sync") });
      section.createEl("p", { text: t(
        `库中有 ${count} 条滴答任务记录，可能包含尚未上传的修改。无法自动核实原账号，请确认口令属于原账号。本地和 DAV 清单会留在原处。`,
        `This vault contains ${count} Dida365 task records, possibly with pending edits. We cannot verify the previous account automatically. Use a token from that account. Local and DAV lists stay separate.`) });
      consent(section, "account", t("确认使用原滴答账号恢复同步", "Resume sync with the same Dida365 account"));
    }
    if (DIDA_ENABLED && body) {
      const section = group.createEl("section");
      section.createEl("strong", { text: t("滴答清单 · 任务笔记正文", "Dida365 · Task note bodies") });
      if (notes) {
        const now = notes.count
          ? t(`目前有 ${notes.count} 篇关联笔记使用正文模式。`,
            `${notes.count} linked ${notes.count === 1 ? "note uses" : "notes use"} body mode.`)
          : t("目前没有使用正文模式的关联笔记。", "No linked notes currently use body mode.");
        const pending = notes.pending ? t(`另有 ${notes.pending} 条已移除笔记的描述仍待同步。`,
          ` Pending descriptions from removed notes · ${notes.pending}.`) : "";
        section.createEl("p", { cls: "kc-review-summary", text: now + pending + (notes.future
          ? t("新建任务笔记默认使用正文模式。", " New task notes use body mode by default.")
          : t("新建任务笔记默认只用属性作为描述。", " New task notes use the description property by default.")) });
      }
      section.createEl("p", { text: t(
        "正文模式下，关联笔记的完整正文会成为滴答任务描述，包括链接和复选框文字。修改描述也会更新正文。附件文件不上传。",
        "For notes linked to Dida365 tasks in body mode, the full body becomes the task description, including links and checkbox text. Editing the description updates the note too. Attachment files stay local.") });
      section.createEl("p", { cls: "dida-help", text: t(
        "想把正文留在本地？请在设置中将新笔记的描述来源改为属性。已有笔记可在任务详情的「正文同步」中逐篇调整。",
        "To keep the body local, select property sync as the description source for new notes. For existing notes, use Note sync in each task’s details.") });
      consent(section, "body", t("允许正文模式的笔记与滴答任务描述双向同步", "Allow two-way sync between note bodies in this mode and Dida365 descriptions"));
    }
    if (native) {
      const section = group.createEl("section");
      section.createEl("strong", { text: t("原生复选框任务", "Markdown checkbox tasks") });
      const scope = section.createEl("dl");
      scope.createEl("dt", { text: t("同步范围", "Scope") });
      scope.createEl("dd", { text: native.path });
      scope.createEl("dt", { text: t("新任务清单", "List for new tasks") });
      scope.createEl("dd", { text: native.list });
      section.createEl("p", { cls: "dida-upload-count", text: native.summary });
      section.createEl("p", { text: t(
        "包含已完成和今后新增的任务。选择文件夹时也包括子文件夹。确认后会在任务行添加隐藏标识，双向更新标题、日期和勾选状态，按缩进建立层级。其他段落不上传。",
        "Includes completed and future tasks and any subfolders. KotaraCal adds hidden IDs to task lines, syncs titles, dates and completion both ways, and uses indentation for subtasks. Other paragraphs stay out of task descriptions.") });
      section.createEl("p", { cls: "dida-help", text: t("已关联的任务保留在原清单。新子任务跟随父任务，其他服务的任务和子任务等切回后再同步。",
        "Linked tasks keep their lists. New subtasks follow their parent. Tasks and subtasks on other services wait until you switch back.") });
      consent(section, "native", t("允许同步所选范围内的复选框任务", "Allow sync for checkboxes in this scope"));
    }
    const info = group.createEl("details");
    info.createEl("summary", { text: t("本地恢复副本保存在哪里？", "Where are local backups stored?") });
    backupNotice(info);
    group.createEl("p", { cls: "dida-help", text: when === "transfer"
      ? t("保存连接后会立即执行这次迁移和同步。取消会保留原设置。", "Saving starts this transfer and sync now. Cancel to keep your settings.")
      : when === "manual"
      ? t("保存后，点「立即同步」才会同步到服务器。取消会保留原设置。",
        "After saving, choose Sync now to sync with the server. Cancel keeps your current settings.")
      : when === "auto"
        ? t("已开启自动同步，保存后会开始同步。取消会保留原设置。",
          "Automatic sync is on. Saving starts sync. Cancel keeps your current settings.")
        : t("确认后继续本轮同步。取消会暂停自动重试，稍后可点「立即同步」重新确认。",
          "Confirm to continue syncing. Cancel pauses automatic retries. Choose Sync now to review again.") });
    const bar = group.createDiv("dida-controls");
    button(bar, t("取消", "Cancel"), () => this.close());
    guideButton(bar, this.app, "notes", this.review.notePrefix);
    const confirm = button(bar, when === "sync" ? t("确认同步", "Confirm sync") : t("确认并保存", "Confirm and save"), () => {
      if (!choices.length || !choices.every(input => input.checked)) return;
      this.approved = true;
      this.close();
    }, true);
    confirm.disabled = true;
    for (const input of choices) input.onchange = () => { confirm.disabled = !choices.every(item => item.checked); };
  }
  onClose() {
    this.contentEl.empty();
    this.finish(this.approved);
  }
}

export function confirmUploads(app: App, review: UploadReview): Promise<boolean> {
  return new Promise(resolve => new UploadReviewDialog(app, review, resolve).open());
}

export type Removal = {
  cloud: boolean; policy: State["onDelete"]; paths: string[]; descendants: Task[]; nativeCount: number;
  run: (action: FileAction) => Promise<void>;
};

function removalPicker(el: HTMLElement, policy: State["onDelete"], path: string) {
  const choices = Object.entries(fileActions);
  if (!policy || policy === "ask") choices.unshift(["", t("请选择如何处理笔记", "Choose what to do with the notes")]);
  return select(field(el, t("关联笔记", "Linked notes") + " · " + path), choices, policy === "ask" ? "" : policy || "");
}

export class ConfirmRemoval extends Modal {
  constructor(app: App, private task: Task, private removal: Removal, private done: () => void) {
    super(app);
  }
  onOpen() {
    const { cloud, paths, policy, descendants, nativeCount } = this.removal;
    const isDav = dav(this.task.projectId);
    const local = localList(this.task.projectId);
    const action = local ? t("删除本地任务", "Delete local task") : !cloud ? t("移除本地草稿", "Remove local draft")
      : !DIDA_ENABLED || isDav ? t("从 DAV 清单删除", "Delete from DAV list") : t("从滴答删除", "Delete from Dida365");
    this.setTitle(action + t("？", "?"));
    this.contentEl.createEl("p", { text: t(`「${this.task.title}」`, `“${this.task.title}”`) });
    this.contentEl.createEl("p", { text: (local ? t("此任务仅保存在本地。", "This task is stored locally.") : cloud
      ? !DIDA_ENABLED || isDav ? t("这会立即删除该清单在 DAV 服务器上的任务文件。", "This immediately deletes the selected task files on the DAV server.")
        : t("这会立即删除滴答上的任务。未加载的子任务和重复任务的后续安排也可能受影响。",
        "This deletes the task from Dida365 immediately. It may also affect subtasks that haven’t loaded and future occurrences of a recurring task.")
      : t("此草稿尚未上传。", "This draft hasn’t been uploaded.")) });
    let include: HTMLInputElement | undefined;
    if (descendants.length) {
      const list = this.contentEl.createEl("ul", { cls: "dida-removal-list" });
      for (const task of descendants) list.createEl("li", { text: task.title + (task.status ? t("（已结束）", " (closed)") : "") });
      const label = this.contentEl.createEl("label", { cls: "dida-check" });
      include = label.createEl("input", { type: "checkbox" });
      include.setAttribute("aria-label", t("同时删除子任务", "Also delete subtasks"));
      label.appendText(t(`同时删除以上 ${descendants.length} 个子任务。要保留它们，请先移出此层级。`,
        descendants.length === 1 ? "Also delete the subtask above. To keep it, move it out of this task first."
          : `Also delete the ${descendants.length} subtasks above. To keep them, move them out of this task first.`));
    }
    if (nativeCount) this.contentEl.createEl("p", { text: t(`保留 ${nativeCount} 条原生复选框及所在笔记，并停止同步这些行。`,
      `Sync will stop for ${nativeCount} native checkbox${nativeCount === 1 ? "" : "es"}. The original lines and notes will stay in your vault.`) });
    const picker = paths.length ? removalPicker(this.contentEl, policy, paths.length === 1 ? paths[0] : paths.length + t(" 篇", " notes")) : undefined;
    if (paths.length > 1) {
      const files = this.contentEl.createEl("ul", { cls: "dida-removal-list" });
      for (const file of paths) files.createEl("li", { text: file });
    }
    backupNotice(this.contentEl);
    const error = this.contentEl.createDiv("dida-error");
    const bar = this.contentEl.createDiv("dida-controls");
    button(bar, t("取消", "Cancel"), () => this.close());
    const confirm = button(bar, action, async () => {
      if (include && !include.checked) return error.setText(t("请先确认子任务的删除范围。", "Confirm which subtasks to delete."));
      if (picker && !picker.value) return error.setText(t("请先选择笔记的处理方式。", "Choose what to do with the linked notes."));
      confirm.disabled = true;
      if (include) include.disabled = true;
      try { await this.removal.run((picker?.value || "keep") as FileAction); this.done(); this.close(); }
      catch (e) { error.setText(message(e)); }
    });
    confirm.addClass("mod-warning");
    if (include) {
      confirm.disabled = true;
      include.onchange = () => { confirm.disabled = !include.checked; };
    }
  }
  onClose() { this.contentEl.empty(); }
}

export class ProjectDialog extends Modal {
  constructor(app: App, private project: Project | undefined, private defaultId: string,
    private location: ListLocation, private save: (draft: ProjectDraft) => Promise<void>,
    private preference?: State["newListPreference"]) { super(app); }
  onOpen() {
    this.setTitle(this.project ? t("编辑清单", "Edit list") : t("新建清单", "New list"));
    projectForm(this.contentEl, this.project, this.defaultId, this.save, () => this.close(), false, this.location, this.preference);
  }
  onClose() { this.contentEl.empty(); }
}

export class TaskDialog extends Modal {
  constructor(
    app: App, private task: Task, private projects: Project[], private creating: boolean,
    private save: (next: Task, open: boolean) => Promise<void>,
    private removal?: Removal, private tasks: Task[] = [],
    private newProject?: (choose: (project: Project) => void) => void,
    private source?: string, private destination?: (id: string) => string,
  ) { super(app); }

  onOpen() {
    const task = this.task;
    this.setTitle(this.creating ? task.parentId ? t("新建子任务", "New subtask") : t("新建任务", "New task") : t("编辑任务", "Edit task"));
    const form = this.contentEl.createEl("form", { cls: "dida-form" });
    const titleLabel = t("任务标题", "Task title");
    const title = form.createEl("input", { type: "text", cls: "dida-name", placeholder: titleLabel });
    title.required = true;
    title.setAttribute("aria-label", titleLabel);
    title.value = task.title;
    if (this.source) form.createDiv({ cls: "dida-help", text: t(
      `来自 ${this.source}。标题、日期和完成状态写回原行。描述等其他属性保存在任务中。请在原笔记中调整缩进。`,
      `From ${this.source}. The title, date and completion status sync to the original line. Other details stay in the task. Adjust indentation in the source note.`) });
    const row = form.createDiv("dida-pair");
    const choices: [string, string][] = this.projects.filter(p => this.creating || canMove(task.projectId, p.id)).map(p => [p.id, listLabel(p)]);
    if (!this.projects.some(p => p.id === task.projectId)) choices.push([task.projectId, t("原清单不可用", "Original list unavailable")]);
    const projectSlot = row.createDiv("dida-project-picker");
    const project = select(field(projectSlot, t("清单", "List")), choices, task.projectId);
    const destination = this.destination && form.createDiv("dida-help kc-destination");
    const describe = () => destination?.setText(this.destination?.(project.value) ?? "");
    describe();
    const hasChildren = this.tasks.some(candidate => candidate.parentId === task.id);
    const inherited = this.creating && !!task.parentId;
    if (inherited) {
      project.disabled = true;
      form.createDiv({ cls: "dida-help", text: t("子任务会保存在父任务所在的清单。", "Subtasks use their parent’s list.") });
    } else if (hasChildren || this.source) {
      project.disabled = true;
      form.createDiv({ cls: "dida-help", text: t("要更换清单，请在任务详情中点清单名。有父子关系时可整组移动。",
        "Select the list name in task details to change lists. You can move parents and subtasks together.") });
    }
    const byId = new Map(this.tasks.map(t => [t.id, t]));
    const parentSlot = field(form, t("父任务", "Parent task"));
    const parentPicker = (value: string) => {
      const candidates = this.tasks.filter(p => p.projectId === project.value && !p.status && p.id !== task.id
        && !parentProblem({ ...task, projectId: project.value, parentId: p.id }, byId));
      const choices: [string, string][] = [["", t("无 · 顶层任务", "None · Top-level task")]];
      for (const p of candidates) {
        const ancestor = p.parentId && byId.get(p.parentId);
        choices.push([p.id, (ancestor ? ancestor.title + " › " : "") + p.title + (p.startDate ? " · " + p.startDate : "")]);
      }
      if (value && !candidates.some(p => p.id === value)) choices.push([value, byId.get(value)?.title || t("当前父任务（未加载）", "Current parent (not loaded)")]);
      return select(parentSlot, choices, value);
    };
    let parent = parentPicker(task.parentId || "");
    parent.disabled = !!this.source || inherited;
    const changeProject = () => { parent.remove(); parent = parentPicker(""); describe(); };
    project.onchange = changeProject;
    if (this.newProject && !hasChildren && !this.source && !inherited) button(projectSlot, t("＋ 新建", "+ New"), () => this.newProject?.(created => {
      project.createEl("option", { value: created.id, text: listLabel(created) });
      project.value = created.id;
      changeProject();
    })).setAttribute("aria-label", t("新建清单并选用", "Create and select a list"));
    const priority = select(field(row, t("优先级", "Priority")), [
      ["0", t("无优先级", "No priority")], ["1", t("低", "Low")], ["3", t("中", "Medium")], ["5", t("高", "High")],
    ], String(task.priority));

    const dateBar = form.createDiv("dida-controls");
    const label = dateBar.createEl("label", { cls: "dida-check" });
    const all = label.createEl("input", { type: "checkbox" });
    all.checked = task.isAllDay || !(task.startDate || task.dueDate);
    label.appendText(t("全天", "All day"));
    const dates = form.createDiv("dida-pair");
    const start = field(dates, t("开始", "Start")).createEl("input");
    const end = field(dates, t("结束（含当天）", "End (inclusive)")).createEl("input");
    const setType = () => start.type = end.type = all.checked ? "date" : "datetime-local";
    setType();
    start.value = task.startDate;
    const inclusive = (from: string, to: string) => from && to && to > from ? addDays(to, -1) : to;
    end.value = all.checked ? inclusive(task.startDate, task.dueDate) : task.dueDate;
    all.onchange = () => {
      const a = start.value.slice(0, 10), b = end.value.slice(0, 10);
      setType();
      start.value = a && a + (all.checked ? "" : "T09:00");
      end.value = b && b + (all.checked ? "" : "T10:00");
    };
    button(dateBar, t("清除日期", "Clear dates"), () => { start.value = end.value = ""; });
    const bottom = form.createDiv("dida-pair");
    const rules: [string, string][] = [
      ["", t("不重复", "Doesn’t repeat")], ["RRULE:FREQ=DAILY;INTERVAL=1", t("每天", "Daily")],
      ["RRULE:FREQ=WEEKLY;INTERVAL=1", t("每周", "Weekly")], ["RRULE:FREQ=MONTHLY;INTERVAL=1", t("每月", "Monthly")],
      ["RRULE:FREQ=YEARLY;INTERVAL=1", t("每年", "Yearly")],
    ];
    if (!rules.some(([id]) => id === task.repeatFlag)) rules.push([task.repeatFlag, t("自定义规则", "Custom rule")]);
    const repeat = select(field(bottom, t("重复", "Repeat")), rules, task.repeatFlag);
    repeat.disabled = !this.creating;
    if (!this.creating) repeat.title = t("已有任务的重复规则请在来源端调整", "Edit existing rules in the source app");
    const tags = field(bottom, t("标签", "Tags")).createEl("input", { type: "text", placeholder: t("用逗号分隔", "Separate with commas") });
    const initialTags = task.tags.join(t("，", ", "));
    tags.value = initialTags;
    const content = field(form, t("描述", "Description")).createEl("textarea");
    content.rows = 3;
    content.value = task.content;
    const items = checklistEditor(form, task.items || []);
    const error = form.createDiv("dida-error");
    error.setAttribute("role", "alert");
    const footer = form.createDiv("dida-controls");
    const removal = this.removal;
    if (removal) button(footer, removal.cloud || localList(task.projectId) ? t("删除…", "Delete…") : t("移除草稿…", "Remove draft…"), () => {
      new ConfirmRemoval(this.app, task, removal, () => this.close()).open();
    });
    const note = footer.createEl("label", { cls: "dida-check" });
    const open = note.createEl("input", { type: "checkbox" });
    note.appendText(this.source ? t("保存后定位原行", "Go to source after saving") : t("保存后打开笔记", "Open note after saving"));
    button(footer, t("取消", "Cancel"), () => this.close());
    const submit = footer.createEl("button", { type: "submit", text: this.creating ? t("创建", "Create") : t("保存", "Save"), cls: "mod-cta" });
    form.onsubmit = async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const startDate = start.value;
      let dueDate = end.value;
      if (!title.value.trim()) return error.setText(t("请填写任务标题。", "Enter a task title."));
      if (dueDate && startDate && dueDate < startDate) return error.setText(t("结束时间不能早于开始时间。", "The end can’t be earlier than the start."));
      if (repeat.value && !startDate && !dueDate) return error.setText(t("重复任务需要日期。", "Recurring tasks need a date."));
      if (all.checked && startDate && dueDate) {
        // Preserve a server's same-day representation when unrelated fields change.
        dueDate = task.isAllDay && startDate === task.startDate && dueDate === inclusive(task.startDate, task.dueDate)
          ? task.dueDate : addDays(dueDate, 1);
      }
      const changedTags = tags.value.split(/[,，]/).map(t => t.trim().replace(/^#/, "")).filter(Boolean);
      if (items.some(item => !item.title.trim())) return error.setText(t("请填写检查项内容或移除空行。", "Fill in or remove blank checklist items."));
      submit.disabled = true;
      try {
        await this.save({
          ...task, title: title.value.trim(), projectId: project.value, content: content.value,
          parentId: parent.value || undefined,
          items: items.length ? items.map(item => ({ ...item, title: item.title.trim() })) : undefined,
          priority: Number(priority.value), startDate, dueDate,
          isAllDay: startDate || dueDate ? all.checked : task.isAllDay,
          tags: tags.value === initialTags ? task.tags : [...new Set(changedTags)], repeatFlag: repeat.value,
        }, open.checked);
        this.close();
      } catch (err) {
        error.setText(message(err));
        submit.disabled = false;
      }
    };
    title.focus();
  }
  onClose() { this.contentEl.empty(); }
}

function checklistEditor(form: HTMLElement, initial: ChecklistItem[]) {
  const items = initial.map(item => ({ ...item }));
  const section = form.createEl("details", { cls: "dida-items" });
  section.open = !!items.length;
  const summary = section.createEl("summary");
  const list = section.createDiv();
  const progress = () => summary.setText(t("检查项", "Checklist") + " · " + items.filter(i => i.status === 1).length + "/" + items.length);
  const add = (item: ChecklistItem) => {
    const row = list.createDiv("dida-item");
    const check = row.createEl("input", { type: "checkbox" });
    check.setAttribute("aria-label", t("完成检查项", "Complete checklist item"));
    check.checked = item.status === 1;
    check.onchange = () => {
      item.status = check.checked ? 1 : 0;
      progress();
    };
    const text = row.createEl("input", { type: "text", placeholder: t("填写检查项", "Checklist item") });
    text.value = item.title;
    text.oninput = () => { item.title = text.value; };
    button(row, t("移除", "Remove"), () => { items.splice(items.indexOf(item), 1); row.remove(); progress(); });
    return text;
  };
  for (const item of items) add(item);
  progress();
  button(section, t("＋ 添加检查项", "+ Add checklist item"), () => {
    const item = { id: "local-" + crypto.randomUUID(), title: "", status: 0 };
    items.push(item);
    add(item).focus();
    progress();
  });
  return items;
}

export class DescriptionDialog extends Modal {
  constructor(app: App, private path: string, private snap: DescriptionSnapshot,
    private save: (mode: NoteMode, from: "task" | "body") => Promise<void>) { super(app); }
  onOpen() {
    this.setTitle(t("笔记与任务描述", "Note and task description"));
    const { body, content, mode, contentKey } = this.snap;
    const enabled = mode === "body";
    this.contentEl.createEl("p", { text: this.path });
    // Count Unicode code points without copying a long note into an array.
    const points = body[Symbol.iterator]();
    let characters = 0;
    while (!points.next().done) characters++;
    const count = characters.toLocaleString(locale());
    this.contentEl.createEl("p", { cls: "dida-help", text: t(
      `当前正文约 ${count} 个字符。长篇笔记可切到属性同步，在 ${contentKey} 中填写摘要，完整正文留在本地。`,
      `Note length · ${count} character${characters === 1 ? "" : "s"}. For long notes, switch to property sync and put a summary in ${contentKey} to keep the full text local.`) });
    this.contentEl.createEl("p", { text: enabled
      ? t(`正在同步正文。切换为属性后，当前描述保存在 ${contentKey}，正文保留在本地。`,
        `The note body is syncing. Switching to property sync saves the current description in ${contentKey} and keeps the body local.`)
      : t(`当前使用 ${contentKey} 属性。开启后，属性区以外的完整正文会与任务描述双向同步，包括链接和复选框文本。附件文件不会上传。共享清单的其他成员也可能看到这些内容。`,
        `The ${contentKey} property is syncing. Body sync shares all Markdown outside the properties with the task’s source, including links and checkbox text. Attachments stay local. Shared list members may see this content.`) });
    if (!enabled) {
      for (const [caption, text] of [[t("笔记正文", "Note body"), body], [t("当前任务描述", "Current task description"), content]]) {
        const block = this.contentEl.createDiv("dida-diff");
        block.createEl("strong", { text: caption });
        block.createDiv({ text: text.trim() || t("（空）", "(empty)") });
      }
      if (body.trim() && body !== content) this.contentEl.createEl("p", { text: t("若使用任务描述替换现有正文，会在同目录备份原正文。",
        "Before replacing the note body with the task description, KotaraCal will back up the original body in the same folder.") });
    }
    const error = this.contentEl.createDiv("dida-error");
    const bar = this.contentEl.createDiv("dida-controls");
    let busy = false;
    const choose = (name: string, from: "task" | "body", primary = false) => button(bar, name, async () => {
      if (busy) return;
      busy = true;
      try { await this.save(enabled ? "property" : "body", from); this.close(); }
      catch (e) { error.setText(message(e)); busy = false; }
    }, primary);
    button(bar, t("取消", "Cancel"), () => this.close());
    if (enabled) choose(t("切换为属性同步", "Switch to property sync"), "task", true);
    else {
      if (content || !body.trim()) choose(t("使用任务描述并开启", "Sync using task description"), "task", !body.trim());
      if (body.trim() && body !== content) choose(t("使用笔记正文并开启", "Sync using note body"), "body", true);
    }
  }
  onClose() { this.contentEl.empty(); }
}

export type PreferencesValues = Pick<State, "syncMethod" | "language" | "folder" | "interval" | "historyDays" | "defaultProject" | "didaProjectIds" | "newNoteMode" | "onDelete" |
  "notePrefix" | "autoLinkNotes" | "theme" | "background" | "backgroundOpacity" | "continuous" | "levels" |
  "nativeEnabled" | "nativePath" | "nativeProject" | "newListPreference" | "ccfEnabled">;

export interface Preferences {
  browseCcf?: () => void;
  guide: () => void;
  manageDav: (kind: DavKind, closed: () => void) => void;
  state: State;
  connected: boolean;
  setListMode(id: string, sync: boolean): Promise<void>;
  mergeLists(ids: string[]): Promise<void>;
  davConnected(id: string): boolean;
  changeBinding: (id: string, restore: boolean, snapshot: string) => Promise<void>;
  listStatus: (id: string) => string;
  canResume?: boolean;
  leftovers: () => void;
  choosePath: (type: "background" | "native", select: (path: string) => void) => void;
  backgroundUrl: (path: string) => string;
  hotkeys: () => void;
  countNative: (path: string, folder: string) => Promise<string>;
  configure: (changes: Partial<PreferencesValues>, credential?: string | { reuse: true }, chooseLists?: boolean) => Promise<void>;
}

export function settings(el: HTMLElement, prefs: Preferences, hotkeys = prefs.hotkeys) {
  const { state } = prefs;
  let connected = prefs.connected;
  el.empty();
  el.addClass("dida-settings");
  const { row, save, cancel, feedback, failure, bindText, flush, finish } = settingFields(prefs);
  el.createEl("p", { cls: "dida-help", text: t(
    "常规设置自动保存。连接账号和扩大同步范围时会请你确认。",
    "Preferences save automatically. You confirm account connections and changes that expand sync.") });
  function group(id: string, title: string) {
    const section = el.createDiv("kc-settings-group");
    section.dataset.kcGroup = id;
    section.setAttribute("role", "group");
    section.setAttribute("aria-label", title);
    new Setting(section).setName(title).setHeading();
    return section;
  }
  const general = group("general", t("常规", "General"));
  const sync = group("sync", t("连接与同步", "Connections and sync"));
  const notes = group("notes", t("任务笔记", "Task notes"));
  const checkboxes = group("checkboxes", t("原生复选框任务", "Native Markdown checkboxes"));
  const views = group("views", t("视图与快捷键", "Views and hotkeys"));
  new Setting(general).setName(t("快速上手", "Getting started"))
    .setDesc(t("日历可离线使用。任务和清单保存在本库的插件数据文件 data.json 中。创建任务后，可按需关联 Markdown 笔记。",
      "The calendar works offline. Tasks and lists are stored in the plugin’s data.json file in this vault. You can link a Markdown note to a task at any time."))
    .addButton(btn => btn.setButtonText(t("使用教程", "User guide")).onClick(prefs.guide));
  let syncMethod = state.syncMethod ?? "local";
  let refreshConnection = () => {};
  const listFields: { input: DropdownComponent; value: () => string; native?: boolean }[] = [];
  const canSync = (id: string) => serviceActive(state, id) && (dav(id) ? state.davLists?.some(l => l.id === id && l.enabled) && prefs.davConnected(id)
    : DIDA_ENABLED && connected && didaSelected(state, id));
  function listOptions(input: DropdownComponent, native?: boolean) {
    if (native) input.addOption("", syncMethod === "local"
      ? t("本地使用 · 已暂停", "Local use · Paused") : t("请选择已连接的清单", "Choose a connected list"));
    const lists = workspaceLists(state).filter(p => allowedDefault(state, p.id));
    if (!native && !lists.some(p => p.id === defaultProject)) {
      input.addOption(defaultProject, t("原清单不可用，请重新选择", "List unavailable. Choose again."));
      input.selectEl.options[0].disabled = true;
    }
    for (const p of lists) {
      if (native && !canSync(p.id)) continue;
      const label = didaList(p.id) && (!connected || !didaSelected(state, p.id))
        ? p.name + " · " + syncLabel(state, p.id, connected) : listLabel(p);
      input.addOption(p.id, label);
    }
  }
  const selector = row("syncMethod", t("双向同步方式", "Two-way sync method"), sync);
  const interval = row("interval", t("自动同步间隔", "Automatic sync interval"), sync)
    .setDesc(t("仅对当前服务生效。自动模式下，切回该服务、编辑任务和网络恢复时也会同步。仅手动模式下，管理清单和确认删除仍会连接相应服务。",
      "Only the selected service syncs. Auto sync runs when you switch back, edit tasks or go back online. In manual mode, list changes and confirmed deletions still contact the service."))
    .addDropdown(input => input.addOptions({ "0": t("仅手动", "Manual only"), "5": t("每 5 分钟", "Every 5 minutes"),
      "15": t("每 15 分钟", "Every 15 minutes"), "30": t("每 30 分钟", "Every 30 minutes"), "60": t("每小时", "Hourly") })
      .setValue(String(state.interval)).onChange(value => save("interval", { interval: Number(value) }, "now",
        () => input.setValue(String(state.interval)), () => {
          defaultProject = state.defaultProject;
          refreshLists();
        })));
  const didaPanel = DIDA_ENABLED ? sync.createDiv("dida-service") : undefined;
  const davPanel = sync.createDiv("dida-service");
  const syncTargets = () => syncedLists(state, DIDA_ENABLED && connected, id => prefs.davConnected(id));
  function describeMethod() {
    const local = syncMethod === "local";
    interval.settingEl.hidden = local;
    if (!local) {
      selector.setDesc(t("一次只同步一个服务。切换时恢复该服务的默认清单、复选框目标和开关，其他服务暂停同步。已有任务不会移动。",
        "One service syncs at a time. Switching restores its default list, checkbox list and sync toggle. Other services pause. Existing tasks stay in place."));
    } else if (state.didaInbox || state.davLists?.length) {
      selector.setDesc(t("所有任务同步已停止。清单和修改保存在本地。切回原服务后，清单和原生复选框按原设置继续同步，已暂停的清单仍暂停。",
        "Task sync is off. Lists and edits stay in your vault. Switch back to resume enabled lists and checkboxes. Paused lists stay paused."));
    } else {
      selector.setDesc(t("无需账号，可离线使用。任务保存在当前库中，不会上传。需要跨设备同步时，请选择一个同步服务。",
        "Use the calendar offline without an account. Tasks stay in this vault. Choose a service to sync across devices."));
    }
  }
  let folder = state.folder, defaultProject = state.defaultProject;
  const scope = sync.createDiv("kc-dida-scope");
  const uploadHint = sync.createEl("p", { cls: "dida-help" });
  function renderScope() {
    const picked = new Set([...scope.querySelectorAll<HTMLInputElement>(".kc-list-pick:checked")].map(input => input.value));
    scope.empty();
    function updated(warning?: string) {
      if (!el.isConnected) return;
      defaultProject = state.defaultProject;
      refreshLists();
      renderSource();
      if (warning) scope.querySelector<HTMLElement>(".kc-list-table > .kc-list-error")?.setText(warning);
    }
    const moving = new Set(state.entries.map(e => e.migratingFrom));
    listTable(scope, state, connected, {
      mode: (id, enabled) => prefs.setListMode(id, enabled), merge: ids => prefs.mergeLists(ids), refresh: updated,
      binding: (id, restore) => prefs.changeBinding(id, restore, bindingSnapshot(state, id)),
      canMerge: id => mergeable(state, connected, id, moving),
      canSync: id => dav(id) ? prefs.davConnected(id) : connected && !moving.has(id),
    }, picked);
    uploadHint.hidden = syncMethod === "local";
    if (!uploadHint.hidden) {
      const targets = new Set(syncTargets().map(p => p.id));
      const count = state.entries.filter(e => pending(e) && targets.has(e.task.projectId) &&
        (!didaList(e.task.projectId) || didaEntrySelected(state, e))).length;
      uploadHint.setText(t("本地清单不会自动上传。共享清单的成员可能看到任务描述，包括正文模式下的完整笔记正文。",
        "Local lists stay offline by default. Members of shared lists may see task descriptions, including complete note bodies in body mode.")
        + (count ? t(` 当前服务有 ${count} 项本地修改待同步。`, ` Pending changes for this service · ${count}`) : ""));
    }
  }
  let renderDefault = () => {};
  let descriptionMode: DropdownComponent;
  let nativeToggle: ToggleComponent, nativeInput: HTMLInputElement;
  let theme = state.theme || "default", background = state.background || "", backgroundOpacity = state.backgroundOpacity ?? 30;
  let nativeEnabled = !!state.nativeEnabled, nativePath = state.nativePath || "";
  let nativeProject = state.nativeProject || "";
  const validNativeList = () => canSync(nativeProject) && state.projects.some(p => p.id === nativeProject);
  function showNativeList(input: DropdownComponent) {
    // Preserve the saved destination for a future reconnect. Never silently
    // switch checkbox uploads to another account after a list is disconnected.
    const available = validNativeList();
    input.selectEl.disabled = syncMethod === "local";
    input.setValue(available ? nativeProject : "");
    if (syncMethod === "local") feedback("nativeProject", t(
      "原生复选框同步已暂停。切回原服务后会恢复该服务的目标清单和开关。",
      "Checkbox sync is paused. Switch back to restore the list and toggle for that service."), false);
    else if (nativeProject && !available) {
      const saved = state.projects.find(p => p.id === nativeProject);
      if (saved) input.selectEl.options[0].text = saved.name;
      feedback("nativeProject", t(
        "复选框同步的目标清单不可用。已保留选择，请恢复该清单的同步或改选其他清单。",
        "The saved checkbox list is unavailable. Resume sync for that list or choose another connected list."));
    } else feedback("nativeProject");
  }
  function refreshLists() {
    for (const { input, value, native } of listFields) {
      input.selectEl.replaceChildren();
      listOptions(input, native);
      if (native) showNativeList(input);
      else input.setValue(value());
    }
    renderDefault();
    renderScope();
  }
  if (DIDA_ENABLED && didaPanel) {
    didaPanel.createEl("p", { cls: "dida-help", text: t(
      "KotaraCal 是独立开发的第三方插件，与滴答清单官方无隶属或合作关系。本地清单需单独确认迁移。DAV 清单不会上传到滴答。",
      "KotaraCal is an independent plugin, unaffiliated with Dida365. Transferring local lists requires separate confirmation. DAV tasks stay separate.") });
    const help = didaPanel.createEl("p");
    help.createEl("a", { href: "https://dida365.com/webapp/", text: t("滴答清单网页版", "Dida365 web app") });
    help.appendText(t(" → 头像 → 设置 → 账户与安全 → API 口令。个人口令仅供自用或测试，请勿分享。每个库请始终使用同一账号，口令保存在 Obsidian 密钥库中。",
      " → Profile → Settings → Account & security → API token. Personal tokens are for individual use or testing only. Never share yours. Use one account per vault. Obsidian stores the token in its secret storage."));
    let token: HTMLInputElement;
    const account = row("token", t("API 口令", "API token"), didaPanel).addText(input => {
      token = input.inputEl;
      token.type = "password";
      token.autocomplete = "off";
      input.onChange(() => feedback("token"));
    });
    const controls = didaPanel.createDiv("dida-controls");
    let canResume = prefs.canResume;
    function showConnection() {
      controls.empty();
      token.value = "";
      token.placeholder = connected ? t("如需更换，请粘贴新口令", "Paste a replacement token") : t("粘贴个人 API 口令", "Paste your API token");
      account.setDesc(connected
        ? t("已连接。仅在验证新口令时更换当前口令。", "Connected. A new token replaces this one only after verification.")
        : t("点「验证并连接」后才会将口令发给滴答，读取清单和收集箱来验证账号。",
          "Only Verify and connect sends this token to Dida365 to check your lists and Inbox."));
      if (canResume) {
        controls.createDiv({ cls: "dida-help", text: t("此设备上有之前的连接记录。可验证已保存的口令，或填写原账号的新口令。",
          "A previous connection was found. Verify the saved token or enter a new one for the original account.") });
        button(controls, t("使用已保存的口令重新连接", "Reconnect with saved token"), () => connect("resume"));
      }
      if (connected) button(controls, t("断开滴答清单", "Disconnect Dida365"), () => connect("disconnect"));
      button(controls, connected ? t("验证并更换口令", "Verify and replace token") : t("验证并连接", "Verify and connect"), () => connect("verify"), true);
    }
    async function connect(action: "verify" | "resume" | "disconnect") {
      const value = token.value.trim();
      if (action === "verify" && !value) return feedback("token", t("请先粘贴个人 API 口令。", "Paste your personal API token first."));
      if (action === "resume" && value) return feedback("token", t("请先清空输入框，再使用已保存的口令。", "Clear the input before using the saved token."));
      const buttons = controls.querySelectorAll("button");
      for (const b of buttons) b.disabled = true;
      token.disabled = true;
      feedback("token", action === "disconnect" ? t("正在断开…", "Disconnecting…") : t("正在验证…", "Verifying…"), false);
      try {
        await prefs.configure({}, action === "verify" ? value : action === "resume" ? { reuse: true } : "", true);
        connected = action !== "disconnect";
        canResume = false;
        defaultProject = state.defaultProject;
        feedback("token");
        showConnection();
        restoreNative();
        describeMethod();
      } catch (error) {
        failure("token", error);
      } finally {
        token.disabled = false;
        for (const b of buttons) b.disabled = false;
      }
    }
    refreshConnection = showConnection;
    showConnection();
  }
  renderScope();
  const renderSource = () => {
    describeMethod();
    if (didaPanel) didaPanel.hidden = syncMethod !== "dida";
    davPanel.hidden = syncMethod !== "caldav" && syncMethod !== "webdav";
    davPanel.empty();
    if (syncMethod === "dida" || syncMethod === "local") return;
    const kind = syncMethod;
    const info = kind === "caldav"
      ? t("连接支持 VTODO 的 CalDAV 任务日历。请使用具体日历的地址。", "Connect a CalDAV task calendar that supports VTODO. Use its collection URL.")
      : t("连接已有的 WebDAV 专用目录，每条任务对应一个 KotaraCal JSON 文件。", "Use an existing dedicated WebDAV folder. KotaraCal stores one JSON file per task.");
    const lists = state.davLists?.filter(l => l.kind === kind) ?? [];
    new Setting(davPanel).setName(kind === "caldav" ? "CalDAV" : "WebDAV").setDesc(info)
      .addButton(btn => btn.setButtonText(lists.length ? t("管理清单", "Manage lists") : t("连接清单", "Connect list"))
        .onClick(() => prefs.manageDav(kind, () => {
          if (!el.isConnected) return;
          defaultProject = state.defaultProject;
          restoreNative();
          renderSource();
        })));
  };
  const methods: Record<string, string> = { local: methodLabel("local") };
  if (DIDA_ENABLED) methods.dida = methodLabel("dida");
  methods.caldav = methodLabel("caldav");
  methods.webdav = methodLabel("webdav");
  selector.addDropdown(input => input.addOptions(methods)
    .setValue(syncMethod).onChange(value => {
      const next = value === "caldav" || value === "webdav" || (DIDA_ENABLED && value === "dida") ? value : "local";
      if (next === syncMethod) return;
      flush("nativePath");
      flush("folder");
      // Keep showing the committed service until any in-flight sync finishes
      // and the new choice is safely saved. Never advertise a failed pause.
      input.selectEl.disabled = true;
      input.setValue(syncMethod);
      const refreshMethod = () => {
        syncMethod = state.syncMethod ?? "local";
        input.setValue(syncMethod);
        input.selectEl.disabled = false;
        connected = prefs.connected;
        defaultProject = state.defaultProject;
        refreshConnection();
        feedback("nativeEnabled");
        feedback("nativePath");
        restoreNative();
        report.setDesc(reportHint);
        renderSource();
        feedback("syncMethod");
      };
      save("syncMethod", { syncMethod: next }, "now", refreshMethod, refreshMethod);
      feedback("syncMethod", t("正在切换，请稍候…", "Switching services…"), false);
    }));
  renderSource();
  function chooseDefault(value: string) {
    defaultProject = value;
    save("defaultProject", { defaultProject }, "now", () => { defaultProject = state.defaultProject; refreshLists(); }, refreshLists);
  }
  const defaultRow = row("defaultProject", t("默认清单", "Default list"), general)
    .addDropdown(input => {
      listOptions(input);
      input.setValue(defaultProject).onChange(chooseDefault);
      listFields.push({ input, value: () => defaultProject });
    });
  const defaultHint = general.createDiv("kc-default-hint");
  defaultHint.setAttribute("role", "status");
  renderDefault = () => {
    const method = methodLabel(syncMethod);
    defaultRow.setDesc(t(`当前为「${method}」。每种方式单独记住默认清单，切换时自动恢复。日历单选清单时优先存入所选清单。已有任务不会移动。`,
      `Current method · ${method}. Each method remembers its default. Selecting one list in the calendar overrides it. Existing tasks stay in place.`));
    defaultHint.empty();
    const targets = syncTargets();
    const current = workspaceLists(state).find(p => p.id === defaultProject);
    const warn = targets.length > 0 && !targets.some(p => p.id === defaultProject);
    defaultHint.classList.toggle("is-warning", warn);
    let text = current ? prefs.listStatus(defaultProject) : t("默认清单不可用，请重新选择。", "Default list unavailable. Choose again.");
    if (warn && current) {
      if (localList(defaultProject)) {
        text = t("已启用同步，但默认清单为仅本地清单。存到「" + current.name + "」的新任务不会同步。",
          "Sync is on, but the default list is local only. New tasks saved to “" + current.name + "” won’t sync.");
      } else if (!serviceActive(state, defaultProject)) {
        text = inactiveService(state, defaultProject);
      } else {
        const linked = dav(defaultProject) ? prefs.davConnected(defaultProject) : connected;
        text = linked
          ? t("已启用同步，但默认清单已暂停同步。新任务会在恢复后同步。",
            "Sync is on, but your default list is paused. New tasks will sync when you resume it.")
          : t("已启用同步，但默认清单已断开连接。存到这里的新任务暂时不会同步。",
            "Sync is on, but your default list is disconnected. New tasks here won’t sync until you reconnect.");
      }
    }
    defaultHint.createSpan({ text });
    if (warn) {
      const suggested = targets[0];
      const label = suggested.id === "inbox" ? t("设滴答收集箱为默认", "Default to Dida365 Inbox")
        : t("改用「" + listLabel(suggested) + "」", "Use “" + listLabel(suggested) + "”");
      button(defaultHint, label, () => chooseDefault(suggested.id));
    }
  };
  renderDefault();
  if (DIDA_ENABLED) row("newListPreference", t("新建清单时的默认同步方式", "Sync for new lists"), general)
    .setDesc(t("只影响新建清单的预选位置，保存前可以更改。跟随服务时，只有当前启用并连接滴答时才预选滴答，其余情况预选本地。DAV 请在「连接与同步」中单独绑定。",
      "Sets the initial choice for new lists. Follow service selects Dida365 only when active and connected. Otherwise it selects local. Connect DAV collections separately in Connections and sync."))
    .addDropdown(input => input.addOptions({
      ask: t("每次询问", "Ask each time"), follow: t("跟随同步服务", "Follow service"), local: t("仅本地", "Local only"),
    }).setValue(state.newListPreference ?? "ask").onChange(value => save("newListPreference",
      { newListPreference: value === "follow" || value === "local" ? value : "ask" }, "now",
      () => input.setValue(state.newListPreference ?? "ask"))));
  row("language", t("界面语言", "Interface language"), general)
    .setDesc(t("重新加载插件或重启 Obsidian 后生效。",
      "Reload the plugin or restart Obsidian to apply the language."))
    .addDropdown(input => input.addOptions({ auto: t("跟随 Obsidian", "Match Obsidian"), zh: "简体中文", en: "English" })
      .setValue(state.language ?? "auto").onChange(value => save("language", { language: value === "zh" || value === "en" ? value : "auto" })));
  if (prefs.browseCcf) {
    const academic = row("ccfEnabled", t("CCF A/B/C 投稿日历", "CCF A/B/C submission calendar"), views)
      .setDesc(t("默认显示 A、B 类，可多选加入 C 类。勾选刊会只控制显示。确认「关注截稿」才会将该轮加入 CCF 清单并按清单设置同步。关闭此处的总开关会暂停跟踪改期，保留任务、订阅和笔记。",
        "A and B are shown by default. Select C venues as needed. Checking venues controls visibility. Confirm Follow deadline to add one round to the CCF list for normal list sync. Turning this off pauses deadline tracking and keeps tasks, selections and notes."));
    academic.addButton(btn => {
      btn.setButtonText(t("选择刊会与更新", "Venues & updates")).onClick(() => prefs.browseCcf?.());
      btn.buttonEl.hidden = !state.ccfEnabled;
      academic.addToggle(input => input.setValue(!!state.ccfEnabled).onChange(ccfEnabled =>
        save("ccfEnabled", { ccfEnabled }, "now", () => input.setValue(!!state.ccfEnabled),
          () => { btn.buttonEl.hidden = !state.ccfEnabled; })));
    });
  }
  new Setting(views).setName(t("快速唤出日历", "Calendar shortcuts"))
    .setDesc(t("默认按 Alt+K 打开日历。可在 Obsidian 快捷键中搜索「KotaraCal」更改或移除此按键，也可为月视图、周视图、今日待办和清单单独绑定快捷键。",
      "Alt+K opens the calendar by default. Search for KotaraCal in Obsidian’s hotkeys to change or remove it, or assign shortcuts for month, week, today and lists."))
    .addButton(btn => btn.setButtonText(t("设置快捷键", "Set hotkeys")).onClick(hotkeys));
  row("continuous", t("月历和周历连续滚动", "Continuous scrolling in month and week views"), views)
    .setDesc(t("用滚轮、触控板或拖动空白处连续浏览，也可在日历上直接切换。",
      "Scroll with a mouse wheel or trackpad, or drag an empty area. You can also switch modes in the calendar."))
    .addToggle(input => input.setValue(!!state.continuous).onChange(continuous => save("continuous", { continuous })));
  row("levels", t("默认显示层级", "Visible task levels"), views)
    .setDesc(t("适用于所有视图，顶层算第 1 级。未排期子任务随上级显示，已排期的按自己的日期显示。搜索时展开所有匹配项。",
      "Applies to all views. Top-level tasks count as level 1. Undated subtasks appear under their parents. Scheduled ones appear on their own dates. Searches expand all matches."))
    .addDropdown(input => input.addOptions({ 1: t("仅顶层", "Top level only"), 2: t("2 级", "2 levels"), 3: t("3 级", "3 levels"),
      4: t("4 级", "4 levels"), 5: t("5 级", "5 levels"), 0: t("全部展开", "Expand all") })
      .setValue(String(state.levels ?? 2)).onChange(value => save("levels", { levels: Number(value) })));
  row("theme", t("日历主题", "Calendar theme"), views).addDropdown(input => input.addOptions(themeNames)
    .setValue(theme).onChange(value => { theme = value; preview(); save("theme", { theme }); }));
  const pathPicker = (name: string, desc: string, type: "background" | "native", value: string, change: (path: string) => void) => {
    let text!: HTMLInputElement;
    const key = type === "native" ? "nativePath" : type;
    row(key, name, type === "native" ? checkboxes : views).setDesc(desc).addText(input => {
      text = input.inputEl;
      bindText(key, text);
      input.setPlaceholder(t("库内相对路径", "Path in vault")).setValue(value).onChange(path => change(path.trim()));
    }).addButton(button => button.setButtonText(t("选择", "Browse")).onClick(() =>
      prefs.choosePath(type, path => { text.value = path; change(path); flush(key); })));
    return text;
  };
  pathPicker(t("自定义背景", "Custom background"), t("选择库内图片或 SVG，清空路径恢复主题背景。",
    "Choose an image or SVG from this vault. Clear the path to restore the theme background."),
    "background", background, path => {
      background = path;
      cancel("background");
      if (preview()) save("background", { background }, "typing");
    });
  row("backgroundOpacity", t("背景可见度", "Background opacity"), views)
    .setDesc(t("数值越大越清晰，调至 0 隐藏图片。", "Increase the value to make the image clearer. Set it to 0 to hide it."))
    .addSlider(input => input.setLimits(0, 100, 5).setValue(backgroundOpacity).onChange(value => {
      backgroundOpacity = value;
      preview();
      save("backgroundOpacity", { backgroundOpacity }, "typing");
    }));
  const sample = views.createDiv("dida-cal dc-sample");
  sample.setAttribute("aria-hidden", "true");
  const board = sample.createDiv("dc-board");
  for (const [day, item] of [[t("周一", "Mon"), t("安排本周计划", "Plan the week")],
    [t("周二", "Tue"), t("阅读", "Read")], [t("周三", "Wed"), ""]]) {
    const cell = board.createDiv();
    cell.createDiv({ cls: "dc-weekday", text: day });
    if (item) cell.createDiv({ cls: "dc-task", text: item });
  }
  function preview() {
    let backgroundUrl = "";
    try { backgroundUrl = prefs.backgroundUrl(background); }
    catch (error) {
      feedback("background", message(error));
      applyTheme(sample, { theme, backgroundOpacity });
      return false;
    }
    applyTheme(sample, { theme, backgroundUrl, backgroundOpacity });
    return true;
  }
  preview();
  function updateNative(key: "nativeEnabled" | "nativePath" | "nativeProject") {
    const timing = key === "nativePath" ? "typing" : "now";
    if (!nativeEnabled) {
      if (key === "nativeEnabled") {
        // A deferred path edit made while enabled must never turn sync back on.
        cancel("nativePath");
        cancel("nativeProject");
        save(key, { nativeEnabled: false }, "now", restoreNative);
      } else if (key === "nativePath") save(key, { nativePath }, timing);
      else save(key, { nativeProject });
      return;
    }
    cancel("nativeEnabled");
    cancel("nativePath");
    cancel("nativeProject");
    const validList = validNativeList();
    if (!nativePath) feedback("nativePath", t("请选择要同步的 Markdown 文件或文件夹。", "Choose a Markdown file or folder to sync."));
    if (!validList) feedback("nativeProject", t("请先连接滴答清单或 DAV，再选择已连接的目标清单。",
      "Connect Dida365 or DAV, then choose a connected destination list."));
    if (!nativePath || !validList) {
      if (key === "nativeEnabled") nativeToggle.setValue(nativeEnabled = !!state.nativeEnabled);
      if (state.nativeEnabled) feedback("nativeEnabled", t("仍在使用之前的同步范围和清单。", "The previous scope and list are still in use."), false);
      return;
    }
    save(key, { nativeEnabled, nativePath, nativeProject }, timing, error => {
      if (error instanceof ApprovalCancelled) restoreNative();
      else {
        nativeToggle.setValue(nativeEnabled = !!state.nativeEnabled);
        if (nativeEnabled) feedback("nativeEnabled", t("仍在使用之前的同步范围和清单。", "The previous scope and list are still in use."), false);
      }
    });
  }
  function restoreNative() {
    nativeToggle.setDisabled(syncMethod === "local");
    nativeToggle.setValue(nativeEnabled = !!state.nativeEnabled);
    nativeInput.value = nativePath = state.nativePath || "";
    nativeProject = state.nativeProject || "";
    refreshLists();
  }
  nativeInput = pathPicker(t("复选框扫描范围", "Checkbox scan scope"), t(
    "选择一篇 Markdown 笔记或库内文件夹（不含库根目录）。例如，任务笔记放在「工作/任务」时，扫描「工作」会读取「工作/日记」等子目录中的复选框，跳过「工作/任务」、已关联的整篇笔记和代码块。",
    "Choose a Markdown file or a folder below the vault root. For example, if task notes are in Work/Tasks, scanning Work includes checkboxes in Work/Journal but skips Work/Tasks, linked notes and code blocks."),
    "native", nativePath, path => { nativePath = path; report.setDesc(reportHint); updateNative("nativePath"); });
  row("nativeProject", t("原生任务的目标清单", "List for new checkbox tasks"), checkboxes)
    .setDesc(t("各服务分别记住目标清单和开关，扫描范围共用。新复选框进入所选清单，已关联的任务留在原清单。范围变化后需重新确认。",
      "Each service remembers its list and toggle. New checkboxes go to that list. Linked tasks stay put. The scan scope is shared and changes require review."))
    .addDropdown(input => {
      listOptions(input, true);
      showNativeList(input);
      input.onChange(value => { nativeProject = value; updateNative("nativeProject"); });
      listFields.push({ input, value: () => nativeProject, native: true });
    });
  const reportHint = t("启用或更改范围时需先确认统计结果。统计不会改动文件或上传数据。",
    "Review the count before enabling sync or changing its scope. Counting leaves files untouched and uploads nothing.");
  const report = new Setting(checkboxes).setName(t("检查范围", "Check selection")).setDesc(reportHint);
  report.addButton(btn => btn.setButtonText(t("统计任务", "Count tasks")).onClick(async () => {
    const path = nativePath, excluded = folder;
    btn.setDisabled(true);
    feedback("nativePath");
    try {
      const result = await prefs.countNative(path, excluded);
      if (path === nativePath && excluded === folder) report.setDesc(result);
    } catch (err) { if (path === nativePath && excluded === folder) failure("nativePath", err); }
    finally { btn.setDisabled(false); }
  }));
  row("nativeEnabled", t("与目标清单双向同步", "Two-way sync with the selected list"), checkboxes)
    .setDesc(t("确认后会为范围内的标准复选框添加隐藏标识，同步标题、日期和勾选状态，包含已完成任务。其他段落不会上传。关闭后暂停这些任务，保留文件和云端记录。",
      "After confirmation, standard checkboxes get hidden IDs and sync titles, dates and completion, including completed tasks. Other paragraphs stay local. Turning this off pauses sync and keeps your files and cloud tasks."))
    .addToggle(input => {
      nativeToggle = input;
      input.setDisabled(syncMethod === "local");
      input.setValue(nativeEnabled).onChange(value => { nativeEnabled = value; updateNative("nativeEnabled"); });
    });
  row("folder", t("任务笔记目录", "Task notes folder"), notes)
    .setDesc(t("双击日历任务时，新建的整篇 Markdown 笔记保存在这里。留空使用库根目录。更改后不会移动已有笔记。指定的文件夹会从复选框扫描中排除。",
      "New Markdown notes opened from calendar tasks are created here. Leave blank for the vault root. Existing notes stay in place. Checkbox scans skip the specified folder."))
    .addText(input => {
      bindText("folder", input.inputEl);
      input.setValue(folder).onChange(value => {
        folder = value.trim();
        report.setDesc(reportHint);
        save("folder", { folder }, state.nativeEnabled ? "blur" : "typing", error => {
          if (error instanceof ApprovalCancelled) input.setValue(folder = state.folder);
        });
      });
    });
  const propertyLabel = (prefix: string) => t(`只同步 ${prefix}content 属性`, `Sync ${prefix}content only`);
  const prefixSetting = row("notePrefix", t("笔记属性前缀", "Note property prefix"), notes)
    .setDesc(t("新建或首次关联的笔记默认使用 k-。已有笔记保留原前缀。按回车或离开输入框自动保存，末尾没有 - 或 _ 时会补上 -。",
      "New and newly linked notes default to k-. Existing notes keep their prefixes. Press Enter or leave the field to save. A hyphen is added unless the prefix ends in - or _."))
    .addText(input => {
      bindText("notePrefix", input.inputEl);
      input.setValue(state.notePrefix ?? DEFAULT_NOTE_PREFIX).onChange(value => {
        cancel("notePrefix");
        try {
          const prefix = validateNotePrefix(value);
          // Don't keep partial prefixes in the vault's history while typing.
          save("notePrefix", { notePrefix: prefix }, "blur", undefined, () => {
            input.setValue(prefix);
            const option = descriptionMode.selectEl.querySelector("option[value=property]");
            if (option) option.textContent = propertyLabel(prefix);
          });
        } catch (error) { feedback("notePrefix", message(error)); }
      });
    });
  const prefixHelp = prefixSetting.settingEl.createDiv("setting-item-description kc-prefix-help");
  prefixHelp.createEl("strong", { text: t("换库提示　", "Moving notes to another vault? ") });
  prefixHelp.appendText(t(
    "自定义前缀只记录在当前库的设置里。只复制 Markdown 文件时，请在新库的此处逐个保存原来的自定义前缀。例如，看到 todo-id 就填 todo-。之后改回 k-，插件仍能识别 todo-。",
    "Each vault remembers its own custom prefixes. If you copy only Markdown files, save each custom prefix here in the new vault. For todo-id, enter todo-. You can switch back to k- and the plugin will still recognize todo-."));
  row("autoLinkNotes", t("自动补齐父子任务笔记", "Create notes for parents and subtasks"), notes)
    .setDesc(t("已打开或关联的任务会自动为直接父任务和子任务补建笔记。关闭后仅维护已有笔记间的双链。",
      "Opening or linking a task note also creates notes for its immediate parent and children. Turn off to maintain links only between existing notes."))
    .addToggle(input => input.setValue(state.autoLinkNotes !== false).onChange(autoLinkNotes => save("autoLinkNotes", { autoLinkNotes })));
  row("newNoteMode", t("新任务笔记的描述来源", "Description source for new notes"), notes)
    .setDesc(t("正文模式会同步整个 Markdown 正文。可在任务详情中为每篇笔记单独选择描述来源。",
      "Body sync includes the entire Markdown body. You can choose a source for each note in task details."))
    .addDropdown(input => {
      descriptionMode = input;
      input.addOptions({ body: t("同步笔记正文", "Sync note body"), property: propertyLabel(state.notePrefix ?? DEFAULT_NOTE_PREFIX) })
        .setValue(state.newNoteMode || "body").onChange(value => save("newNoteMode",
          { newNoteMode: value === "body" ? "body" : "property" }, "now", () => input.setValue(state.newNoteMode || "body")));
    });
  row("onDelete", t("删除任务时的关联笔记", "Linked notes when deleting tasks"), notes)
    .setDesc(t("删除前可以单独改选。若云端任务消失，请在「待处理」中核对后执行。删除笔记不会删除云端任务。",
      "You can change this before each deletion. If a remote task disappears, confirm the action in Review. Deleting a note keeps the cloud task."))
    .addDropdown(input => input.addOptions({ ask: t("每次询问", "Ask each time"), ...fileActions })
      .setValue(state.onDelete || "ask").onChange(value => save("onDelete", { onDelete: value as FileAction | "ask" })));
  new Setting(notes).setName(t("检查遗留笔记", "Review unmatched notes"))
    .setDesc(t("查找有任务 ID、但日历中找不到对应任务的笔记。可勾选一篇或多篇一起处理，不影响云端任务。",
      "Find notes with a task ID but no matching calendar task. Review one or more notes together. Cloud tasks stay unchanged."))
    .addButton(btn => btn.setButtonText(t("检查笔记", "Check notes")).onClick(prefs.leftovers));
  if (DIDA_ENABLED && didaPanel) row("historyDays", t("已完成任务回溯范围", "Completed task history"), didaPanel)
    .setDesc(t("仅限滴答清单。首次同步、修改范围、恢复联网、每天首次同步及手动同步时查询完整范围。其余自动同步只查最近 7 天。DAV 清单不受此限制。",
      "Dida365 only. The full range is checked on first sync, after changes, on reconnect, daily and on manual sync. Other polls check the past 7 days. DAV lists have no history cutoff."))
    .addDropdown(input => input.addOptions({ 7: t("最近 7 天", "Last 7 days"), 30: t("最近 30 天", "Last 30 days"),
      90: t("最近 90 天（默认）", "Last 90 days (default)"), 180: t("最近 180 天", "Last 180 days"),
      365: t("最近 1 年", "Last year"), 730: t("最近 2 年", "Last 2 years") })
      .setValue(String(historyDays(state.historyDays))).onChange(value => save("historyDays", { historyDays: historyDays(Number(value)) })));
  return finish;
}

export class SettingsDialog extends Modal {
  private finish?: () => void;
  constructor(app: App, private prefs: Preferences) { super(app); }
  onOpen() {
    this.setTitle(t("KotaraCal 设置", "KotaraCal settings"));
    this.finish = settings(this.contentEl, this.prefs, () => { this.close(); this.prefs.hotkeys(); });
    button(this.contentEl.createDiv("dida-controls"), t("关闭", "Close"), () => this.close());
  }
  onClose() {
    this.finish?.();
    this.finish = undefined;
    this.contentEl.empty();
  }
}

export type Decision = "mine" | "theirs" | "retry" | "forget" | "file" | "calendar" | "keep"
  | { action: "trash" | "archive"; note: ReviewedNote };
function showValue(state: State, task: Task, field: Field): string {
  switch (field) {
    case "project": return state.projects.find(p => p.id === task.projectId)?.name ?? task.projectId;
    case "parent": return state.entries.find(e => e.task.id === task.parentId)?.task.title || task.parentId || t("无", "None");
    case "items": return (task.items ?? []).map(item => (item.status ? "☑ " : "☐ ") + item.title).join("\n");
    case "schedule": return [task.startDate, task.dueDate, task.repeatFlag, task.timeZone].filter(Boolean).join(" · ");
    case "status": return task.status === 0 ? t("待办", "Open") : task.status === 2 ? t("已完成", "Completed") : t("已放弃", "Abandoned");
    case "tags": return task.tags.join(t("，", ", "));
    default: return String(task[field]);
  }
}

export class IssuesDialog extends Modal {
  constructor(app: App, private state: State,
    private decide: (entry: Entry, decision: Decision, snapshot: string) => Promise<void>,
    private openTask: (entry: Entry) => void) { super(app); }
  onOpen() {
    this.setTitle(t("同步待处理", "Review sync issues"));
    this.contentEl.empty();
    const entries = this.state.entries.filter(hasProblem);
    if (!entries.length) this.contentEl.createEl("p", { text: t("没有需要处理的任务。", "No tasks need review.") });
    for (const entry of entries) {
      const snapshot = JSON.stringify(entry);
      const card = this.contentEl.createDiv("dida-issue");
      card.createEl("strong", { text: entry.task.title });
      card.createEl("p", { text: entry.noteError || entry.problem?.message || t("请先核对上一次提交是否成功。", "Check whether the previous request succeeded.") });
      const remote = entry.noteConflict || entry.problem?.remote;
      if (remote) {
        for (const field of entry.problem?.fields && !entry.noteError ? entry.problem.fields : differences(entry.task, remote)) {
          const line = card.createDiv("dida-diff");
          line.createEl("b", { text: labels[field] });
          const empty = t("空", "(empty)");
          line.createDiv({ text: t("日历　", "Calendar · ") + (showValue(this.state, entry.task, field) || empty) });
          line.createDiv({ text: (entry.noteConflict ? t("笔记　", "Note · ") : !DIDA_ENABLED || dav(entry.task.projectId) ? "DAV · " : t("滴答　", "Dida365 · ")) + (showValue(this.state, remote, field) || empty) });
        }
      }
      const error = card.createDiv("dida-error");
      error.setAttribute("role", "alert");
      const bar = card.createDiv("dida-controls");
      const act = (title: string, choice: Decision) => button(bar, title, async () => {
        try {
          await this.decide(entry, choice, snapshot);
          this.onOpen();
        } catch (e) { error.setText(message(e)); }
      });
      if (entry.cleanup) {
        const picker = removalPicker(card, entry.cleanup, entry.path || t("原关联文件", "Previously linked file"));
        button(bar, t("重新处理笔记", "Retry note action"), async () => {
          if (picker.value === "archive" || picker.value === "trash") {
            return this.reviewRemoval(entry, snapshot, bar, error, picker.value, picker);
          }
          if (picker.value !== "keep") return error.setText(t("请先选择如何处理笔记。", "Choose what to do with the note."));
          try { await this.decide(entry, "keep", snapshot); this.onOpen(); }
          catch (e) { error.setText(message(e)); }
        });
        card.append(error, bar);
      } else if (entry.noteConflict) {
        act(t("使用笔记", "Use note"), "file");
        act(t("使用日历", "Use calendar"), "calendar");
      } else if (entry.noteError) {
        if (entry.path) button(bar, t("检查笔记", "Check note"), () => { this.close(); this.openTask(entry); });
        if (entry.checkbox?.missing && !entry.sending) act(entry.base
          ? t("解除关联，保留云端任务", "Unlink and keep remote task") : t("移除未上传的草稿", "Remove unsynced draft"), "forget");
        else if (entry.checkbox) button(bar, t("查看原行", "View source line"), () => { this.close(); this.openTask(entry); });
      } else if (DIDA_ENABLED && entry.problem?.groupMove) {
        act(t("核对后整组重试", "Retry group after review"), "retry");
        act(t("整组采用滴答清单和层级", "Use Dida365 list and hierarchy for the group"), "theirs");
      } else {
        if (entry.problem?.fields) act(t("保留本地修改", "Keep local changes"), "mine");
        if (entry.problem?.remote) act(!DIDA_ENABLED || dav(entry.task.projectId) ? t("使用 DAV 版本", "Use DAV version") : t("使用滴答", "Use Dida365"), "theirs");
        if (entry.sending || entry.problem?.canRetry) act(t("已核对，重新提交", "Verified, retry now"), "retry");
        if (entry.sending === "create" || entry.problem?.missing) {
          act(t("仅移除本地记录，保留笔记", "Remove local record and keep note"),
            entry.problem?.missing && entry.path && !entry.checkbox ? "keep" : "forget");
          if (!entry.checkbox) {
            if (entry.problem?.missing && entry.path) {
              button(bar, t("归档笔记并移除记录", "Archive note and remove record"),
                () => this.reviewRemoval(entry, snapshot, bar, error, "archive"));
            }
            button(bar, t("同时删除笔记和记录（不推荐）", "Delete note and record (not recommended)"),
              () => this.reviewRemoval(entry, snapshot, bar, error, "trash")).addClass("kc-issue-trash");
          }
        }
      }
    }
  }
  private async reviewRemoval(entry: Entry, snapshot: string, bar: HTMLElement, error: HTMLElement,
    action: "archive" | "trash", picker?: HTMLSelectElement) {
    const controls = bar.querySelectorAll("button");
    const lock = (busy: boolean) => {
      controls.forEach(btn => { btn.disabled = busy; });
      if (picker) picker.disabled = busy;
    };
    lock(true);
    error.setText("");
    try {
      const note = await reviewIssueNote(this.app, entry, this.state);
      if (!this.contentEl.contains(bar)) return;
      const trash = action === "trash";
      const review = bar.createDiv("kc-issue-confirm");
      review.createEl("strong", { text: note.path });
      review.createEl("p", { text: trash
        ? t("将整篇笔记移到库内回收站，并移除这条本地日历记录。", "Move the entire note to the vault trash and remove this local calendar record.")
        : t("将笔记移入原目录下的「已归档」，并移除这条本地日历记录。", "Move the note to the Archived subfolder and remove this local calendar record.") });
      review.createEl("p", { text: t("不会删除云端任务或子任务。若云端任务仍存在，下次同步时可能重新出现。",
        "Cloud tasks and subtasks will be kept. If the task still exists on the server, it may reappear after sync.") });
      review.createEl("p", { text: t("操作前会在本地备份记录和笔记。", "The record and note will be backed up locally first.") });
      const actions = review.createDiv("dida-controls");
      const reset = () => {
        review.remove();
        lock(false);
      };
      const cancel = button(actions, t("取消", "Cancel"), reset);
      const confirm = button(actions, trash ? t("移到回收站并移除记录", "Move to trash and remove record")
        : t("确认归档并移除记录", "Confirm archive and remove record"), async () => {
        confirm.disabled = cancel.disabled = true;
        try {
          await this.decide(entry, { action, note }, snapshot);
          this.onOpen();
        } catch (e) {
          if (this.state.entries.includes(entry) && JSON.stringify(entry) === snapshot) {
            reset();
            error.setText(message(e));
          } else {
            this.onOpen();
            this.contentEl.prepend(this.contentEl.createDiv({ cls: "dida-error", text: message(e) }));
          }
        }
      });
      if (trash) confirm.addClass("mod-warning");
      cancel.focus();
    } catch (e) {
      error.setText(message(e));
      lock(false);
    }
  }
  onClose() { this.contentEl.empty(); }
}
