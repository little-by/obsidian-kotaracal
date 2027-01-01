import { App, Modal } from "obsidian";
import { t } from "./i18n";
import { didaList, didaSelected, workspaceLists } from "./routing";
import { localSources } from "./local-transfer";
import type { State } from "./sync";

export type ListChoices = Pick<State, "didaProjectIds"> & {
  matchLocal: boolean;
};

// The same control is used before the first sync and when editing a connection.
// "All" is a mode. Manually checking every visible list does not opt into
// lists that might be shared with the account later.
export function didaListPicker(parent: HTMLElement, state: State, change: (ids?: string[]) => void) {
  const lists = workspaceLists(state).filter(p => didaList(p.id));
  const totals = new Map<string, number>();
  for (const { task, cleanup } of state.entries) {
    if (!cleanup) totals.set(task.projectId, (totals.get(task.projectId) ?? 0) + 1);
  }
  const box = parent.createDiv("kc-sync-lists");
  const top = box.createDiv("kc-sync-head");
  const count = top.createEl("strong");
  const all = top.createEl("button", { type: "button", text: t("全选（含新增）", "All, including new lists") });
  const none = top.createEl("button", { type: "button", text: t("全部暂停", "Pause all") });
  const rows = box.createDiv("kc-sync-rows");
  const items = lists.map(project => {
    const label = rows.createEl("label");
    const input = label.createEl("input", { type: "checkbox" });
    input.value = project.id;
    label.createSpan({ text: project.name });
    const total = totals.get(project.id);
    if (total) label.createSpan({ cls: "kc-scope-total", text: t(`本机 ${total} 项`, `${total} on device`) });
    input.onchange = () => {
      const next = new Set(current ?? lists.map(p => p.id));
      if (input.checked) next.add(project.id);
      else next.delete(project.id);
      choose([...next]);
    };
    return input;
  });
  let current = state.didaProjectIds;
  function display(ids?: string[]) {
    current = ids;
    for (const item of items) item.checked = didaSelected({ didaProjectIds: ids, didaDetachedIds: state.didaDetachedIds }, item.value);
    const selected = items.filter(item => item.checked).length;
    count.setText(t(`同步清单 · ${selected}/${items.length}`, `Lists to sync · ${selected}/${items.length}`));
    all.disabled = ids === undefined;
    none.disabled = ids?.length === 0;
  }
  function choose(ids?: string[]) {
    display(ids);
    change(ids);
  }
  all.onclick = () => choose();
  none.onclick = () => choose([]);
  display(current);
  box.createEl("p", { cls: "dida-help", text: t(
    "在此向导中勾选要同步的清单。其余清单暂停同步，保留已下载的任务和笔记。连接后可在「清单管理」逐行更改同步方式。自选范围时，其他设备新增的清单需在表格中开启同步。",
    "Select lists to sync in this wizard. Others pause and keep their downloaded tasks and notes. After connecting, change sync mode in Manage lists. With a custom selection, enable lists created on other devices there.") });
  return box;
}

class ConnectListsDialog extends Modal {
  private result?: ListChoices;
  constructor(app: App, private state: State, private done: (value?: ListChoices) => void) { super(app); }
  onOpen() {
    this.setTitle(t("选择要同步的滴答清单", "Choose Dida365 lists to sync"));
    const { state, contentEl } = this;
    const choices: ListChoices = { didaProjectIds: state.didaProjectIds, matchLocal: false };
    contentEl.createEl("p", { cls: "dida-help", text: t(
      "勾选要与滴答同步的清单。全选不会上传本地或 DAV 任务，也不会重新下载已转到本地的清单。",
      "Select lists to sync with Dida365. Selecting all won’t upload local or DAV tasks or reimport lists you made local.") });
    didaListPicker(contentEl, state, ids => { choices.didaProjectIds = ids; });
    const sources = localSources(state);
    if (sources.length) {
      const row = contentEl.createEl("label", { cls: "dida-check" });
      const input = row.createEl("input", { type: "checkbox", cls: "kc-connect-match" });
      input.onchange = () => { choices.matchLocal = input.checked; update(); };
      row.createSpan({ text: t(`下一步匹配本地清单（${sources.length}）`, `Match local lists next (${sources.length})`) });
      contentEl.createEl("p", { cls: "dida-help", text: t(
        "不勾选时，原有本地任务不会上传。勾选后可逐个选择目标、合并或新建同名清单，核对并确认后立即同步。",
        "Leave unchecked to keep local tasks private. Otherwise, match, merge or create lists and confirm to sync now.") });
    }
    const bar = contentEl.createDiv("dida-controls");
    bar.createEl("button", { type: "button", text: t("取消", "Cancel") }).onclick = () => this.close();
    const submit = bar.createEl("button", { type: "button", cls: "mod-cta" });
    submit.onclick = () => { this.result = choices; this.close(); };
    function update() {
      submit.setText(choices.matchLocal ? t("下一步 · 匹配清单", "Next · Match lists") : t("确认范围并继续", "Confirm scope and continue"));
    }
    update();
  }
  onClose() {
    this.contentEl.empty();
    this.done(this.result);
  }
}

export function chooseDidaLists(app: App, state: State) {
  return new Promise<ListChoices | undefined>(done => new ConnectListsDialog(app, state, done).open());
}

export function bindingSnapshot(state: State, id: string) {
  return JSON.stringify([state.secretId, state.didaInbox, id, state.projects.find(p => p.id === id)?.name,
    didaSelected(state, id), !!state.didaDetachedIds?.includes(id),
    state.entries.filter(e => e.task.projectId === id).map(e => [e.task, e.base, e.path])]);
}
