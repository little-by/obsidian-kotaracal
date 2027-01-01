import { t } from "./i18n";
import { canMove, newTaskIn } from "./routing";
import { draft, reschedule, same } from "./merge";
import type { Task } from "./model";
import type { NativeTasks, NativeSource } from "./native-tasks";
import { message, type CheckboxBinding, type Entry, type State } from "./sync";

type Index = Pick<NativeTasks, "tasks" | "source" | "update" | "stampMissing">;
type Row = { task: Task; source: NativeSource };
type Choice = { entry: Entry; observed: Task; useFile: boolean };
const dateOf = (task: Task) => (task.startDate || task.dueDate).slice(0, 10);
const fields = (task: Task, parentKey?: string): CheckboxBinding["last"] => ({
  title: task.title, date: dateOf(task), done: !!task.status, parentKey,
});

export function checkboxRow(index: Index, key: string) {
  const rows = index.tasks.filter(item => index.source(item.id)?.key === key);
  if (rows.length !== 1) {
    throw new Error(t("原生复选框已移除或标识重复，请检查原文。", "The checkbox was removed or its marker is duplicated. Check the original note."));
  }
  return rows[0];
}

// A native row supplies only its title, day, and checked state. Cloud-only
// fields (including description and reminders) never come from the document.
async function reconcileRow(
  entry: Entry, row: Task, index: Index, parent: Entry | undefined, choice?: Choice,
) {
  const binding = entry.checkbox!;
  const last = binding.last;
  const local = fields(row, parent?.checkbox?.key);
  const calendar = fields(entry.task);
  let observed = { ...entry.task, title: local.title };
  if (local.date !== calendar.date) observed = reschedule(observed, local.date);
  if (local.done !== calendar.done) observed.status = local.done ? 2 : 0;
  if (choice && !same(observed, choice.observed)) throw new Error(t("原行已改变，请重新核对。", "The original line changed. Review it again."));
  const next = { ...entry.task };
  const conflicts = [];
  for (const key of ["title", "date", "done"] as const) {
    if (local[key] === last[key] || local[key] === calendar[key]) continue;
    if (last[key] !== calendar[key]) {
      if (!choice) conflicts.push(key);
      if (!choice?.useFile) continue;
    }
    if (key === "title") next.title = local.title;
    if (key === "done") next.status = local.done ? 2 : 0;
    if (key === "date") Object.assign(next, reschedule(next, local.date));
  }
  if (conflicts.length) {
    entry.noteConflict = observed;
    throw new Error(t(
      "原生任务与日历同时修改了同一字段，请选择保留的版本。",
      "The same field changed in both the checkbox task and the calendar. Choose which version to keep.",
    ));
  }
  // Never rearrange a user's paragraphs to represent an edit made in Dida.
  // An explicit local re-indent is the only event that publishes a new parent.
  if (last.parentKey !== local.parentKey) {
    if (parent && parent.task.projectId !== next.projectId) {
      throw new Error(t("请将父子任务移动到同一个清单。", "Move the parent task and its subtasks to the same list."));
    }
    next.parentId = parent?.task.id;
  }
  if (local.title !== next.title || local.date !== dateOf(next) || local.done !== !!next.status) {
    await index.update(row, {
      title: next.title, startDate: dateOf(next), status: next.status ? 2 : 0,
    });
  }
  binding.last = fields(next, local.parentKey);
  entry.task = next;
}

// The upload preview and the write pass must agree on which rows belong
// to other lists, including new children beneath an inactive parent.
export function checkboxPlan(
  state: State, index: Index, dormant: readonly Entry[], accepts?: (id: string) => boolean,
) {
  const bindings = new Map<string, Entry>();
  for (const entry of state.entries) {
    if (entry.checkbox) bindings.set(entry.checkbox.key, entry);
  }
  // A binding owns its marker even while its service is off. Never let a
  // scan for another service claim it, edit its line or clear its conflicts.
  const allowed = new Map<string, boolean>();
  function enabled(id: string) {
    if (!accepts) return true;
    if (!allowed.has(id)) allowed.set(id, accepts(id));
    return allowed.get(id)!;
  }
  const target = state.nativeProject || (accepts ? "" : state.defaultProject);
  const canAdd = !!target && enabled(target);
  const inactive = new Set(state.ignoredCheckboxes);
  for (const { checkbox } of dormant) if (checkbox) inactive.add(checkbox.key);
  for (const [key, entry] of bindings) {
    if (!enabled(entry.task.projectId) || (entry.base && !enabled(entry.base.projectId))) inactive.add(key);
  }
  // Removing a marker and adding a new checkbox in the same edit can be
  // indistinguishable. Do not guess by title or send a possible duplicate.
  const present = new Set<string>(), unstamped = new Set<string>(), hold = new Set<string>();
  const skipIds = new Set<string>();
  for (const task of index.tasks) {
    const source = index.source(task.id);
    if (source?.key) present.add(source.key);
    else if (source) unstamped.add(source.path);
    // NativeTasks visits each note in document order, parents first. Include
    // rows without markers so an entire new branch waits for its parent.
    const unbound = !source?.key || !bindings.has(source.key);
    if (accepts && ((!canAdd && unbound) || (source?.key && inactive.has(source.key)) ||
        (task.parentId && skipIds.has(task.parentId)))) {
      skipIds.add(task.id);
      if (source?.key) inactive.add(source.key);
    }
  }
  for (const [key, entry] of bindings) {
    const path = entry.checkbox!.path;
    if (!present.has(key) && unstamped.has(path)) hold.add(path);
  }
  // A lost marker from an inactive connection is just as ambiguous as a
  // missing active marker. Never assign a fresh identity and upload that line.
  for (const { checkbox } of dormant) {
    if (checkbox && !present.has(checkbox.key) && unstamped.has(checkbox.path)) hold.add(checkbox.path);
  }
  return { bindings, target, canAdd, hold, inactive, skipIds };
}

export async function reconcileCheckboxes(
  state: State, index: Index, choice?: Choice, dormant: readonly Entry[] = [], accepts?: (id: string) => boolean,
): Promise<boolean> {
  for (const entry of state.entries) if (entry.checkbox) entry.checkbox.paused = true;
  if (!state.nativeEnabled || !state.nativePath) return false;
  const { bindings, target, canAdd, hold, inactive, skipIds } = checkboxPlan(state, index, dormant, accepts);
  if (canAdd) await index.stampMissing(hold, skipIds);
  const byKey = new Map<string, Row[]>();
  for (const task of index.tasks) {
    const source = index.source(task.id);
    if (!source?.key || inactive.has(source.key) || skipIds.has(task.id)) continue;
    const rows = byKey.get(source.key) ?? [];
    rows.push({ task, source });
    byKey.set(source.key, rows);
  }

  let changed = false;
  for (const [key, rows] of byKey) {
    const { task, source } = rows[0];
    if (bindings.has(key) || !canAdd) continue;
    const parentKey = task.parentId ? index.source(task.parentId)?.key : undefined;
    const parent = parentKey ? bindings.get(parentKey) : undefined;
    if (accepts && task.parentId && !parent) continue;
    const project = accepts && parent ? parent.task.projectId : target;
    const entry: Entry = {
      task: { ...newTaskIn(draft(project, task.startDate), project), title: task.title, status: task.status },
      checkbox: { key, path: source.path, line: source.line, last: fields(task) },
    };
    state.entries.push(entry);
    bindings.set(key, entry);
    changed = true;
  }

  for (const [key, entry] of bindings) {
    if (inactive.has(key)) continue;
    const binding = entry.checkbox!;
    const rows = byKey.get(key);
    if (!rows && binding.path !== state.nativePath && !binding.path.startsWith(state.nativePath + "/")) continue;
    delete binding.paused;
    delete binding.missing;
    delete entry.noteConflict;
    delete entry.noteError;
    if (!rows) {
      binding.missing = true;
      entry.noteError = hold.has(binding.path)
        ? t(
          `在 ${binding.path} 找不到原标识，已暂缓导入该文件的新行。若误删标识，请在原行末尾恢复 <!-- kotaracal-task:${key} -->。若已删行，请解除关联后重新扫描。`,
          `Marker missing in ${binding.path}. Importing new lines from this note is paused. ` +
          `Restore <!-- kotaracal-task:${key} --> at the end of the original line. If you deleted the line, unlink the task and rescan.`,
        )
        : t(
          `找不到原生任务，已暂停此项同步。请检查 ${binding.path} 或解除关联。`,
          `Checkbox task not found. Sync is paused for this task. Check ${binding.path} or unlink it.`,
        );
      continue;
    }
    if (rows.length !== 1) {
      entry.noteError = t("复选框标识重复，请从副本删除重复的任务标识注释后重新同步。", "Duplicate checkbox marker. Remove the duplicate task marker from the copy and sync again. ") +
        rows.map(row => row.source.path + " #" + (row.source.line + 1)).join(t("、", ", "));
      continue;
    }
    const { task, source } = rows[0];
    binding.path = source.path;
    binding.line = source.line;
    const parentKey = task.parentId ? index.source(task.parentId)?.key : undefined;
    if (task.parentId && !parentKey) {
      entry.noteError = t("请先恢复或确认原文中父任务的标识。", "Restore or verify the parent task marker in the note first.");
      continue;
    }
    const parent = parentKey ? bindings.get(parentKey) : undefined;
    if (parentKey && byKey.has(parentKey) && byKey.get(parentKey)!.length > 1) {
      entry.noteError = t("父任务的复选框标识重复，请先核对原文。", "The parent task has a duplicate checkbox marker. Check the original note first.");
      continue;
    }
    if (parent && !entry.base && !entry.sending && canMove(entry.task.projectId, parent.task.projectId)) {
      entry.task = { ...entry.task, projectId: parent.task.projectId };
    }
    const before = entry.task;
    try {
      await reconcileRow(entry, task, index, parent, choice?.entry === entry ? choice : undefined);
      if (!same(before, entry.task)) changed = true;
    } catch (error) {
      entry.noteError = message(error);
    }
  }
  return changed;
}
