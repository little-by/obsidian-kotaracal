import { Modal, type App } from "obsidian";
import { LOCAL_INBOX } from "./features";
import { t } from "./i18n";
import { localSources } from "./local-transfer";
import { didaList, didaSelected } from "./routing";
import type { State } from "./sync";

// Unchecked lists are never part of sources or targets. A null destination
// explicitly creates a new list, never a fallback for a missing mapping.
export type TransferChoice = { sources: string[]; target: string | null; targets?: Record<string, string | null> };
type Result = TransferChoice | "skip" | undefined;
const PER_LIST = ":map";
const KEEP = ":local";

function sources(state: State) {
  const lists = new Map(localSources(state, true).map(p => [p.id, { ...p, total: 0, done: 0 }]));
  for (const { task } of state.entries) {
    const list = lists.get(task.projectId);
    if (!list) continue;
    list.total++;
    if (task.status === 2) list.done++;
  }
  return [...lists.values()];
}

class TransferDialog extends Modal {
  private result: Result;

  constructor(app: App, private state: State, private manual: boolean, private preferMapping: boolean, private done: (result: Result) => void) {
    super(app);
  }

  onOpen() {
    const { contentEl: root, state } = this;
    this.setTitle(t("将本地清单迁移到滴答", "Move local lists to Dida365"));
    root.addClass("kc-transfer");
    root.createEl("p", { cls: "dida-help", text: t(
      "只迁移你勾选的本地清单。迁移后，任务通过滴答双向同步。本次也会同步其他已启用的清单，包括 DAV。",
      "Only selected local lists move to Dida365 for two-way sync. This sync also runs for other enabled lists, including DAV.") });

    const local = sources(state);
    const actions = root.createDiv("dida-controls");
    if (this.manual) {
      actions.createEl("button", { type: "button", cls: "kc-transfer-skip",
        text: t("仅同步已连接清单", "Sync connected lists only") }).onclick = () => {
        this.result = "skip";
        this.close();
      };
    }
    actions.createEl("button", { type: "button", cls: "kc-transfer-cancel", text: t("取消", "Cancel") }).onclick = () => this.close();
    if (!local.length) {
      actions.before(t("当前没有可迁移的本地清单。", "No local lists are available to move."));
      return;
    }

    const field = root.createEl("label", { cls: "dida-field" });
    field.createSpan({ text: t("迁移方式", "How to move these lists") });
    const target = field.createEl("select", { cls: "dropdown kc-transfer-target" });
    target.createEl("option", { value: "", text: t("按原名分别新建滴答清单", "Create lists with the same names") });
    target.createEl("option", { value: PER_LIST, text: t("分别指定同步目标", "Choose a destination for each list") });
    const remote = state.projects.filter(p => didaList(p.id));
    const nameKey = (name: string) => name.trim().toLowerCase();
    const byName = new Map<string, string[]>();
    for (const p of remote) {
      const key = nameKey(p.name);
      byName.set(key, [...(byName.get(key) ?? []), p.id]);
    }
    const destinations = remote.filter(p => didaSelected(state, p.id)).map(p => {
      const label = byName.get(nameKey(p.name))!.length > 1 ? p.name + " · " + p.id.slice(-6) : p.name;
      const text = t(`合并到「${label}」`, `Merge into “${label}”`);
      target.createEl("option", { value: p.id, text });
      return { id: p.id, text };
    });
    const enabled = new Set(destinations.map(p => p.id));
    if (this.preferMapping) target.value = PER_LIST;
    const instructions = root.createEl("p", { cls: "dida-help", text: t(
      "勾选后优先推荐滴答收集箱或唯一的同名清单。可逐行更改，只有开启同步的滴答清单可选。",
      "Check a list to suggest the Inbox or a unique name match. Review each choice. Only enabled lists are available.") });
    const panel = root.createDiv("kc-transfer-panel");
    const head = panel.createDiv("kc-transfer-head");
    const selectAll = head.createEl("label");
    const all = selectAll.createEl("input", { type: "checkbox", cls: "kc-transfer-all" });
    selectAll.createSpan({ text: t("全选本地清单", "All local lists") });
    const count = head.createSpan("kc-transfer-count");
    count.setAttribute("role", "status");
    const rows = panel.createDiv("kc-transfer-rows");
    const items = local.map(project => {
      const line = rows.createDiv("kc-transfer-row");
      const row = line.createEl("label");
      const input = row.createEl("input", { type: "checkbox", cls: "kc-transfer-source", value: project.id });
      row.createSpan({ text: project.name });
      if (project.id === state.defaultProject) row.createSpan({ cls: "kc-transfer-default", text: t("默认", "Default") });
      row.createSpan({ cls: "kc-transfer-size", text: t(
        `${project.total} 项${project.done ? ` · 已完成 ${project.done}` : ""}`,
        `${project.total} ${project.total === 1 ? "task" : "tasks"}${project.done ? ` · ${project.done} done` : ""}`) });
      return { ...project, input, line, select: undefined as HTMLSelectElement | undefined };
    });
    // Build the per-list selectors only when needed. The ordinary bulk
    // modes cost one row per local list, regardless of the account size.
    function showMapping(item: typeof items[number]) {
      const matches = byName.get(nameKey(item.name)) ?? [];
      const preferred = item.id === LOCAL_INBOX ? "inbox" : matches.length === 1 ? matches[0] : "";
      const suggested = enabled.has(preferred) ? preferred : "";
      if (!item.select) {
        const select = item.line.createEl("select", { cls: "dropdown kc-transfer-map" });
        item.select = select;
        select.setAttribute("aria-label", t(`「${item.name}」的同步目标`, `Destination for “${item.name}”`));
        select.createEl("option", { value: KEEP, text: t("保留在本地", "Keep local") });
        select.createEl("option", { value: "", text: matches.length ? t("新建同名清单（重名）", "Create list (name taken)")
          : t("新建同名清单", "Create with the same name") }).disabled = !!matches.length;
        for (const p of destinations) select.createEl("option", {
          value: p.id, text: p.text + (suggested === p.id ? t("（推荐）", " (suggested)") : ""),
        });
        select.onchange = () => {
          item.input.checked = select.value !== KEEP;
          update();
        };
      }
      if (!item.input.checked) item.select.value = KEEP;
      else if (item.select.value === KEEP) item.select.value = suggested;
    }
    const error = root.createDiv("dida-error");
    error.setAttribute("role", "alert");
    const preview = root.createDiv("kc-transfer-preview");
    preview.setAttribute("aria-live", "polite");
    const summary = preview.createEl("strong");
    const effect = preview.createEl("p");
    const privacy = preview.createEl("p", { text: t(
      "将上传任务和描述。使用正文同步的笔记会上传完整正文，共享清单成员也可能看到这些内容。",
      "Task descriptions include the full text of notes set to sync their body. Members of shared lists may see this content.") });
    const consent = root.createEl("label", { cls: "kc-transfer-consent" });
    const confirm = consent.createEl("input", { type: "checkbox", cls: "kc-transfer-confirm" });
    const confirmation = consent.createSpan();
    root.append(actions);
    const submit = actions.createEl("button", { type: "button", cls: "mod-cta kc-transfer-submit", text: t("继续迁移", "Continue") });
    let choice: TransferChoice | undefined;
    function update() {
      const individual = target.value === PER_LIST;
      instructions.hidden = !individual;
      rows.classList.toggle("is-mapping", individual);
      for (const item of items) {
        if (individual) showMapping(item);
        if (item.select) item.select.hidden = !individual;
      }
      const selected = items.filter(item => item.input.checked).map(item => ({
        ...item, destination: (individual ? item.select!.value : target.value) || null,
      }));
      all.indeterminate = selected.length > 0 && selected.length < items.length;
      all.checked = selected.length === items.length;
      count.setText(t(`已选 ${selected.length} / ${items.length}`, `${selected.length} of ${items.length} selected`));
      const total = selected.reduce((n, p) => n + p.total, 0);
      const done = selected.reduce((n, p) => n + p.done, 0);
      const existing = new Set(byName.keys());
      const clash = selected.find(p => {
        if (p.destination !== null) return false;
        const name = nameKey(p.name);
        if (existing.has(name)) return true;
        existing.add(name);
        return false;
      });
      error.setText(clash ? t(
        `「${clash.name}」与其他清单同名。请选择合并到已开启同步的清单，或先修改本地清单名称。`,
        `“${clash.name}” matches another list. Merge into a synced list or rename the local list first.`) : "");
      const empty = !!selected.length && !total;
      privacy.hidden = empty;
      confirmation.setText(empty ? t("我已核对空清单的处理方式，同意迁移", "I reviewed how these empty lists will move") :
        t("我已核对迁移范围和目标，同意上传", "I reviewed the lists and destination and agree to upload these tasks"));
      summary.setText(!selected.length ? t("请选择要迁移的清单", "Select local lists to move") : empty ?
        t("所选本地清单为空，没有任务需要上传", "No tasks to upload from these empty local lists") :
        t(`将迁移 ${total} 项任务，含 ${done} 项已完成`, `Moving ${total} ${total === 1 ? "task" : "tasks"} including ${done} completed`));
      const effects = empty ? [] : [t("迁移前会在本地备份。笔记保留在原处，任务关联会更新。",
        "KotaraCal backs up the tasks locally first. Notes stay in place with updated task links.")];
      if (individual && selected.length && !clash) {
        const fresh = selected.filter(p => p.destination === null).length;
        effects.unshift(t(`新建 ${fresh} 份，合并 ${selected.length - fresh} 份，保留本地 ${items.length - selected.length} 份。`,
          `Create ${fresh}, merge ${selected.length - fresh}, keep ${items.length - selected.length} local.`));
      }
      if (selected.some(p => p.destination && p.total)) effects.push(t(
        "合并时会添加任务，不会按标题去重。", "Merging adds tasks. Tasks with matching titles are not deduplicated."));
      if (selected.some(p => p.id !== LOCAL_INBOX)) effects.push(t(
        "迁移成功的自建本地清单将被移除。", "Custom local lists are removed after a successful move."));
      if (selected.some(p => p.id === LOCAL_INBOX)) effects.push(t(
        "内置本地收件箱只会隐藏，断开滴答后可再次使用。", "The local inbox is only hidden. Disconnect Dida365 to use it again."));
      const current = selected.find(p => p.id === state.defaultProject);
      if (current && !clash) {
        const name = state.projects.find(p => p.id === current.destination)?.name ?? current.name;
        effects.push(t(`新任务将默认放入滴答的「${name}」。`, `New tasks will default to “${name}” in Dida365.`));
      }
      effect.setText(effects.join(t("", " ")));
      // Consent applies only to this exact selection and destination.
      choice = undefined;
      if (selected.length && !clash) {
        const sources = selected.map(p => p.id);
        choice = individual ? { sources, target: null, targets: Object.fromEntries(selected.map(p => [p.id, p.destination])) }
          : { sources, target: target.value || null };
      }
      confirm.checked = false;
      confirm.disabled = !choice;
      submit.disabled = true;
    }
    all.onchange = () => {
      for (const item of items) item.input.checked = all.checked;
      update();
    };
    for (const item of items) item.input.onchange = update;
    target.onchange = update;
    confirm.onchange = () => { submit.disabled = !choice || !confirm.checked; };
    submit.onclick = () => {
      if (!choice || !confirm.checked) return;
      this.result = choice;
      this.close();
    };
    update();
  }

  onClose() {
    this.contentEl.empty();
    this.done(this.result);
  }
}

export function chooseLocalTransfer(app: App, state: State, manual: boolean, preferMapping = false): Promise<Result> {
  return new Promise(done => new TransferDialog(app, state, manual, preferMapping, done).open());
}
