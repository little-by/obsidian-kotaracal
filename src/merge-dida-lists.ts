import { parentFirst } from "./hierarchy";
import { t } from "./i18n";
import { same } from "./merge";
import { assertRoute, didaSelected } from "./routing";
import { hasProblem, pending, type State } from "./sync";

// The caller verifies the account and list names, backs up the linked files
// and persists this plan before SyncEngine performs any remote writes.
export function prepareDidaMerge(state: State, sources: string[], target: string): State {
  const from = new Set(sources);
  const lists = [...sources, target];
  if (!state.didaInbox || !sources.length || from.size !== sources.length || from.has(target) ||
      lists.some(id => !didaSelected(state, id) || state.projects.filter(p => p.id === id).length !== 1)) {
    throw new Error(t("请重新选择已开启同步的滴答来源和目标清单。", "Choose distinct Dida365 source and destination lists with sync enabled."));
  }
  const members = state.entries.filter(e => from.has(e.task.projectId));
  if (members.some(e => e.checkbox)) {
    throw new Error(t("所选清单含原生复选框任务，请先处理关联。", "Review Markdown checkbox links in the selected lists first."));
  }
  const tasks = new Map(members.map(e => [e.task.id, e.task]));
  const paths = members.flatMap(e => e.path ? [e.path] : []);
  const files = new Set(paths);
  const inconsistent = () => new Error(t("有重复的任务、笔记或不完整的父子关系，请先同步核对。",
    "Sync and check duplicate tasks, linked notes or incomplete parent links first."));
  if (tasks.size !== members.length || files.size !== paths.length ||
      state.entries.some(e => !from.has(e.task.projectId) && (
        (e.path && files.has(e.path)) || (e.checkbox && files.has(e.checkbox.path)) ||
        [e.task, e.base, e.written].some(row => row && (from.has(row.projectId) || tasks.has(row.id) ||
          (row.parentId && tasks.has(row.parentId))))))) throw inconsistent();

  // One group per tree, including a standalone root. A group spanning several
  // unrelated roots would fail the engine's complete-family preflight.
  const groups = new Map<string, string>();
  const occupied = new Set(state.entries.map(e => e.moveGroup));
  for (const entry of parentFirst(members)) {
    const { task, written } = entry;
    assertRoute(entry);
    if (!entry.base || !task.id || task.id.startsWith("local-") || pending(entry) || hasProblem(entry) ||
        entry.noteConflict || entry.moveGroup || entry.migratingFrom || entry.verifyCreate ||
        entry.rejectedContent !== undefined || ![-1, 0, 2].includes(task.status) ||
        (written && !same(written, task))) {
      throw new Error(t(`请先同步并核对「${task.title}」，再合并清单。`,
        `Sync and review “${task.title}” before merging lists.`));
    }
    const group = task.parentId ? groups.get(task.parentId) : "merge:" + task.id;
    // A cycle has no first parent. A parent in another selected list must
    // also be rejected before assigning both tasks the same destination.
    if (!group || occupied.has(group) || (task.parentId && tasks.get(task.parentId)?.projectId !== task.projectId)) {
      throw inconsistent();
    }
    groups.set(task.id, group);
  }
  return {
    ...state,
    entries: state.entries.map(e => from.has(e.task.projectId)
      ? { ...e, task: { ...e.task, projectId: target }, moveGroup: groups.get(e.task.id) } : e),
  };
}
