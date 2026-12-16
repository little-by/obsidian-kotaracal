import { t } from "./i18n";
import type { Task } from "./model";
import type { Entry } from "./sync";

// Only descend from the selected task. A subtask deletion must never
// include its ancestors or the other branches of the same parent.
export function subtree(id: string, tasks: Task[]): Task[] {
  const root = tasks.find(item => item.id === id);
  if (!root) throw new Error(t("任务已移除，请重新打开日历。", "This task was removed. Reopen the calendar."));
  const children = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.parentId) continue;
    const list = children.get(task.parentId) ?? [];
    list.push(task);
    children.set(task.parentId, list);
  }
  const found = [root], seen = new Set<string>();
  for (const task of found) {
    if (seen.has(task.id) || root.projectId !== task.projectId) {
      throw new Error(t("任务层级有误，请先同步核对。", "The task hierarchy is inconsistent. Sync to check."));
    }
    seen.add(task.id);
    for (const child of children.get(task.id) ?? []) found.push(child);
  }
  return found;
}

// A list change keeps both ends of every parent link together. Resolve the
// same tree for the confirmation prompt and immediately before applying it.
export function moveFamily(selected: Task, tasks: Task[]): Task[] {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const seen = new Set<string>();
  let root = selected;
  while (root.parentId) {
    if (seen.has(root.id)) throw new Error(t("父子任务关系存在循环，请先核对层级。", "A task links back to itself. Check the task hierarchy."));
    seen.add(root.id);
    const parent = byId.get(root.parentId);
    if (!parent) throw new Error(t("尚未加载完整的父子任务，请先同步后再移动。", "Some related tasks have not loaded. Sync before moving the group."));
    root = parent;
  }
  if (root.projectId !== selected.projectId) {
    throw new Error(t("父子任务分属不同清单，请先同步核对。", "The parent task and subtasks are in different lists. Sync to check."));
  }
  return subtree(root.id, tasks);
}

// A task can only have one parent in its own project. Do not guess relationships
// from titles, which need not be unique.
export function parentProblem(task: Task, tasks: Map<string, Task>): string {
  if (!task.parentId) return "";
  const seen = new Set([task.id]);
  let id: string | undefined = task.parentId;
  while (id) {
    if (seen.has(id)) return t("不能把任务放在自己或自己的子任务下面。", "A task cannot be nested under itself or one of its subtasks.");
    seen.add(id);
    const parent: Task | undefined = tasks.get(id);
    if (!parent) return id === task.parentId ? t("找不到父任务，请重新选择。", "Parent task not found. Choose another parent.") : "";
    if (parent.projectId !== task.projectId) return t("父子任务必须在同一个清单中。", "The parent task and its subtasks must be in the same list.");
    id = parent.parentId;
  }
  return "";
}

export function parentFirst(entries: Entry[]) {
  const byId = new Map(entries.map(e => [e.task.id, e]));
  const seen = new Set<Entry>();
  const sorted: Entry[] = [];
  for (const entry of entries) {
    let current: Entry | undefined = entry;
    const path: Entry[] = [];
    while (current && !seen.has(current)) {
      seen.add(current);
      path.push(current);
      current = current.task.parentId ? byId.get(current.task.parentId) : undefined;
    }
    sorted.push(...path.reverse());
  }
  return sorted;
}

export function remapParent(entries: Entry[], oldId: string, id: string) {
  for (const child of entries) {
    if (child.task.parentId === oldId) child.task = { ...child.task, parentId: id };
  }
}
