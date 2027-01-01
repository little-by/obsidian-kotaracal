import { localList } from "./features";
import { t } from "./i18n";
import { dav, davLabel, didaList, didaSelected, serviceActive, workspaceLists } from "./routing";
import { message, type State } from "./sync";
import { ApprovalCancelled } from "./upload-review";

interface ListActions {
  mode(id: string, sync: boolean): Promise<void>;
  binding(id: string, restore: boolean): Promise<void>;
  merge(ids: string[]): Promise<void>;
  refresh(warning?: string): void;
  canMerge(id: string): boolean;
  canSync(id: string): boolean;
}

function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, cls = "", text?: string) {
  const child = parent.ownerDocument.createElement(tag);
  if (cls) child.className = cls;
  if (text !== undefined) child.textContent = text;
  parent.append(child);
  return child;
}

function checkbox(parent: HTMLElement, cls: string, label: string) {
  const input = add(add(parent, "label", "kc-list-hit"), "input", cls);
  input.type = "checkbox";
  input.setAttribute("aria-label", label);
  input.title = label;
  return input;
}

// Selecting rows never changes a connection or starts a sync. Only the merge
// dialog, opened by an explicit button press, can use this transient selection.
export function listTable(parent: HTMLElement, state: State, connected: boolean, actions: ListActions,
  picked: ReadonlySet<string> = new Set()) {
  const root = add(parent, "div", "kc-list-table");
  const title = t("清单管理", "Manage lists");
  add(root, "strong", "", title);
  const lists = workspaceLists(state);
  const didaActive = serviceActive(state, "inbox");
  const inactive = (id: string) => !localList(id) && !serviceActive(state, id);
  add(root, "div", "kc-list-hint", state.syncMethod === "local"
    ? t("勾选本地清单后点「合并」。其他清单保留原来的同步方式。", "Select local lists and click Merge. Other lists keep their sync settings.")
    : t("左侧勾选要合并的清单，右侧选择同步方式。", "Select lists to merge on the left. Choose how each list syncs on the right."));
  if (lists.some(p => serviceActive(state, p.id))) {
    const legend = add(root, "dl", "kc-mode-guide");
    function explain(title: string, effect: string, tone: string) {
      const item = add(legend, "div", tone);
      add(item, "dt", "", title);
      add(item, "dd", "", effect);
    }
    explain(t("同步", "Sync"), t("两边的修改互相同步", "Changes sync both ways"), "kc-mode-sync");
    explain(t("暂停同步", "Pause sync"), t("两边都不删，恢复后再同步", "Keep both copies. Sync edits when resumed."), "kc-mode-pause");
    if (didaActive && lists.some(p => didaList(p.id))) {
      explain(t("仅本地（云端删除）", "Local only (delete cloud tasks)"),
        t("本机保留，确认后从滴答删除已核对的任务", "Keep tasks here. Delete reviewed tasks from Dida365 after confirmation."), "kc-mode-delete");
    }
  }
  const error = add(root, "div", "kc-list-error");
  error.setAttribute("role", "alert");
  const frame = add(root, "div", "kc-list-frame");
  const table = add(frame, "table");
  table.setAttribute("aria-label", title);
  const head = add(add(table, "thead"), "tr");
  const all = checkbox(add(head, "th", "kc-list-choice"), "kc-list-all", t("全选可合并的清单", "Select all mergeable lists"));
  const listHeader = add(head, "th");
  listHeader.scope = "col";
  listHeader.setAttribute("aria-label", t("清单", "List"));
  const tools = add(listHeader, "div", "kc-list-tools");
  add(tools, "span", "kc-list-heading", t("清单", "List"));
  const merge = add(tools, "button", "kc-list-merge", t("合并", "Merge"));
  merge.type = "button";
  merge.setAttribute("aria-haspopup", "dialog");
  merge.setAttribute("aria-live", "polite");
  const count = add(merge, "span", "kc-list-count");
  add(head, "th", "kc-list-size", t("任务", "Tasks")).title = t("本机已有任务数", "Tasks on this device");
  add(head, "th", "kc-list-setting", t("同步方式", "Sync mode"));
  const body = add(table, "tbody");

  const totals = new Map<string, number>();
  const moving = new Set<string>();
  for (const { task, cleanup, migratingFrom } of state.entries) {
    if (!cleanup) totals.set(task.projectId, (totals.get(task.projectId) ?? 0) + 1);
    if (migratingFrom) moving.add(migratingFrom);
  }
  const rows = lists.map(project => {
    const { id } = project;
    const collection = state.davLists?.find(l => l.id === id);
    const name = collection?.name ?? project.name;
    const source = collection ? davLabel(collection) : localList(id) ? t("本地", "Local") : t("滴答清单", "Dida365");
    const linked = collection ? collection.enabled : didaSelected(state, id);
    const off = inactive(id);
    const canSync = !off && (!localList(id) || didaActive) && actions.canSync(id);
    const canMerge = !off && actions.canMerge(id);
    const disconnected = didaList(id) ? !connected : dav(id) && !canSync;
    const description = [name, source].join(" · ");
    const row = add(body, "tr");
    const pick = checkbox(add(row, "td", "kc-list-choice"), "kc-list-pick", t("选择合并 ", "Select for merge · ") + description);
    pick.value = id;
    pick.checked = canMerge && picked.has(id);
    pick.onchange = () => { error.textContent = ""; update(); };
    const label = add(row, "th", "kc-list-name");
    label.scope = "row";
    const line = add(label, "div");
    add(line, "span", "", name);
    if (id === state.defaultProject) add(line, "span", "kc-list-default", t("默认", "Default"));
    const stateLabel = off ? (linked
      ? t("服务未启用，切回后恢复同步", "Service off. Sync resumes when selected.")
      : t("服务未启用，切回后仍暂停", "Service off. Stays paused when selected."))
      : moving.has(id) ? t("正在转移任务", "Moving tasks") : disconnected ? t("已断开，改动留在本机", "Disconnected, edits stay here")
      : localList(id) ? t("不会上传", "No uploads")
      : linked ? (state.interval ? t("自动同步", "Auto sync") : t("需点「立即同步」", "Use Sync now"))
      : t("已暂停，任务保留", "Paused, tasks kept");
    add(label, "small", "", [source, stateLabel].filter(Boolean).join(" · "));
    if (!canMerge) {
      const explanation = moving.has(id) ? t("请等待迁移完成", "Wait until the transfer completes")
        : dav(id) ? t("DAV 清单独立同步，不能合并", "DAV lists sync independently and cannot be merged")
        : off ? t("请先在「双向同步方式」选择滴答清单", "Select Dida365 under Two-way sync method first")
        : disconnected ? t("请先重新连接滴答", "Reconnect Dida365 to merge")
        : !linked && didaList(id) ? t("请先恢复同步再合并", "Resume sync before merging")
        : t("此清单暂不能参与合并", "This list is unavailable for merging");
      pick.title = explanation;
      pick.parentElement!.title = explanation;
      pick.setAttribute("aria-description", explanation);
    }
    const issue = add(label, "div", "kc-list-error");
    issue.setAttribute("role", "alert");
    add(row, "td", "kc-list-size", String(totals.get(id) ?? 0));
    const mode = add(add(row, "td", "kc-list-setting"), "select", "dropdown kc-list-mode");
    mode.dataset.id = id;
    mode.setAttribute("aria-label", t("同步方式 · ", "Sync mode · ") + description);
    if (off) {
      mode.title = t("请先在「双向同步方式」选择「" + source + "」", "Select " + source + " under Two-way sync method first");
      mode.setAttribute("aria-description", stateLabel);
    }
    const sync = add(mode, "option", "", t("同步", "Sync"));
    sync.value = "sync";
    sync.disabled = !canSync && !linked;
    if (!localList(id)) add(mode, "option", "", t("暂停同步", "Pause sync")).value = "pause";
    if (localList(id)) add(mode, "option", "", t("仅本地", "Local only")).value = "local";
    if (didaList(id)) {
      const local = add(mode, "option", "", t("仅本地（云端删除）", "Local only (delete cloud tasks)"));
      local.value = "localize";
      local.disabled = !connected || off;
    }
    const saved = localList(id) ? "local" : linked ? "sync" : "pause";
    mode.value = saved;
    mode.onchange = () => {
      const change = mode.value;
      mode.value = saved;
      if (busy || mode.disabled || inactive(id) || change === saved || (change === "sync" && !canSync)) return;
      if (change === "localize" && didaList(id) && connected) {
        void run(() => actions.binding(id, false), issue);
      } else if (change === "sync" || (change === "pause" && !localList(id))) {
        void run(() => actions.mode(id, change === "sync"), issue);
      }
    };
    return { row, pick, mode, issue, canMerge, canSync, linked, off };
  });

  // Older vaults may have independent local copies. A detached cloud list
  // has no local task count and cannot be selected as a merge source.
  const imports = state.projects.filter(p => didaList(p.id) && state.didaDetachedIds?.includes(p.id)).map(p => {
    const row = add(body, "tr", "kc-list-detached");
    add(row, "td");
    const label = add(row, "th", "kc-list-name");
    label.scope = "row";
    add(label, "div", "", p.name);
    add(label, "small", "", didaActive ? t("滴答清单 · 不再同步", "Dida365 · No longer syncing")
      : t("滴答清单 · 服务未启用，切回后可重新导入", "Dida365 · Service off. Select it to import again."));
    const issue = add(label, "div", "kc-list-error");
    issue.setAttribute("role", "alert");
    add(row, "td", "kc-list-size", "—");
    const restore = add(add(row, "td", "kc-list-setting"), "button", "kc-list-restore", t("重新导入…", "Import again…"));
    restore.type = "button";
    restore.setAttribute("aria-label", t("重新导入「" + p.name + "」", "Import “" + p.name + "” again"));
    restore.onclick = () => {
      if (connected && serviceActive(state, p.id)) void run(() => actions.binding(p.id, true), issue);
    };
    return { restore, issue };
  });
  let busy = false;
  const chosen = () => rows.filter(r => r.canMerge && r.pick.checked).map(r => r.pick.value);
  function update() {
    const total = rows.filter(r => r.canMerge).length;
    const n = chosen().length;
    count.textContent = n ? String(n) : "";
    merge.classList.toggle("mod-cta", n > 0);
    merge.setAttribute("aria-label", t("合并清单，已选 " + n + " 份", "Merge lists, " + n + " selected"));
    merge.title = n ? t("选择合并到哪份清单", "Choose a destination list") : t("先勾选要合并的清单", "Select lists to merge first");
    all.checked = n > 0 && n === total;
    all.indeterminate = n > 0 && n < total;
    all.disabled = busy || !total;
    merge.disabled = busy || n === 0;
    for (const r of imports) r.restore.disabled = busy || !connected || !didaActive;
    for (const r of rows) {
      r.row.classList.toggle("is-picked", r.pick.checked && r.canMerge);
      r.pick.disabled = busy || !r.canMerge;
      r.mode.disabled = busy || r.off || (!r.canSync && !r.linked);
    }
  }
  async function run(action: () => Promise<void>, feedback: HTMLElement) {
    if (busy) return;
    busy = true;
    root.setAttribute("aria-busy", "true");
    error.textContent = "";
    for (const r of [...rows, ...imports]) r.issue.textContent = "";
    update();
    const detached = state.didaDetachedIds;
    try {
      await action();
      actions.refresh();
    } catch (e) {
      if (detached !== state.didaDetachedIds) actions.refresh(message(e));
      else if (!(e instanceof ApprovalCancelled)) feedback.textContent = message(e);
    } finally {
      root.removeAttribute("aria-busy");
      busy = false;
      update();
    }
  }
  all.onchange = () => {
    error.textContent = "";
    for (const r of rows) r.pick.checked = r.canMerge && all.checked;
    update();
  };
  merge.onclick = () => {
    const ids = chosen();
    if (ids.length) void run(async () => {
      await actions.merge(ids);
      for (const r of rows) r.pick.checked = false;
    }, error);
  };
  update();
  return root;
}
