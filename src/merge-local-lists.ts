import { LOCAL_INBOX } from "./features";
import { parentProblem } from "./hierarchy";
import { t } from "./i18n";
import { localSources } from "./local-transfer";
import { assertRoute } from "./routing";
import { hasProblem, type State, type SyncMethod } from "./sync";

// The caller serializes the operation and reconciles linked notes on either
// side of this checkpoint. No cloud credentials or API calls are involved.
export async function mergeLocalLists(
  state: State, sources: string[], target: string, persist: (next: State) => Promise<void>,
): Promise<void> {
  const from = new Set(sources);
  const selected = new Set([...sources, target]);
  const available = new Set(localSources(state, true).map(p => p.id));
  if (!sources.length || selected.size !== sources.length + 1 ||
      [...selected].some(id => !available.has(id)) ||
      state.projects.filter(p => selected.has(p.id)).length !== selected.size) {
    throw new Error(t("本地清单已变化或正在迁移，请重新选择。", "Local lists changed or are being transferred. Choose again."));
  }

  const members = state.entries.filter(e => selected.has(e.task.projectId));
  const tasks = new Map(members.map(e => [e.task.id, e.task]));
  const paths = members.flatMap(e => e.path ? [e.path] : []);
  const files = new Set(paths);
  if (tasks.size !== members.length || paths.length !== files.size ||
      state.entries.some(e => !selected.has(e.task.projectId) && (
        (e.path && files.has(e.path)) || (e.checkbox && files.has(e.checkbox.path)) ||
        [e.task, e.base, e.written].some(row => row && (selected.has(row.projectId) || tasks.has(row.id) ||
          (row.parentId && tasks.has(row.parentId))))))) {
    throw new Error(t("请先核对重复的任务、笔记或跨清单的关联。", "Check duplicate tasks, notes or links across lists first."));
  }
  // Validate before changing a project ID so an invalid cross-list parent
  // relationship cannot become indistinguishable from a valid local tree.
  for (const entry of members) {
    assertRoute(entry);
    const { task, written } = entry;
    if (entry.checkbox || entry.migratingFrom || entry.moveGroup || entry.verifyCreate || hasProblem(entry) ||
        entry.noteConflict || entry.rejectedContent !== undefined || ![-1, 0, 2].includes(task.status) ||
        (written && (written.id !== task.id || written.projectId !== task.projectId))) {
      throw new Error(t(`请先核对「${task.title}」的状态和关联笔记。`, `Review “${task.title}” and its note before merging.`));
    }
    const problem = parentProblem(task, tasks);
    if (problem) throw new Error(problem);
  }

  // A purely offline profile requires an inbox on disk. An account profile
  // can hide it because localWorkspace.cache supplies the empty placeholder.
  const hideInbox = from.has(LOCAL_INBOX) && !!state.didaInbox;
  const next: State = {
    ...state,
    defaultProject: from.has(state.defaultProject) ? target : state.defaultProject,
    projects: state.projects.filter(p => !from.has(p.id) || (p.id === LOCAL_INBOX && !hideInbox)),
    entries: state.entries.map(e => from.has(e.task.projectId)
      ? { ...e, task: { ...e.task, projectId: target } } : e),
  };
  if (state.defaultProjects) {
    next.defaultProjects = { ...state.defaultProjects };
    for (const method of Object.keys(next.defaultProjects) as SyncMethod[]) {
      if (from.has(next.defaultProjects[method]!)) next.defaultProjects[method] = target;
    }
  }
  if (selected.has(LOCAL_INBOX)) next.localInboxHidden = hideInbox;
  await persist(next);
  Object.assign(state, next);
}
