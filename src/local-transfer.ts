import type { DidaApi } from "./api";
import { LOCAL_INBOX, localList } from "./features";
import { parentProblem } from "./hierarchy";
import { t } from "./i18n";
import { assertRoute, didaList, didaSelected } from "./routing";
import { hasProblem, pending, type Entry, type State } from "./sync";
import type { TransferChoice } from "./transfer-dialog";

export function localSources(state: State, includeEmpty = false) {
  const busy = new Set(state.entries.map(e => e.migratingFrom));
  const populated = new Set(state.entries.map(e => e.task.projectId));
  return state.projects.filter(p => localList(p.id) && !busy.has(p.id) && (includeEmpty || populated.has(p.id)));
}

function transferPlan(state: State, choice: TransferChoice) {
  const available = new Map(localSources(state, true).map(p => [p.id, p]));
  const sources = new Set(choice.sources);
  const { targets } = choice;
  if (!sources.size || sources.size !== choice.sources.length || choice.sources.some(id => !available.has(id)) ||
      (targets !== undefined && (choice.target !== null || !targets || Object.keys(targets).length !== sources.size ||
        choice.sources.some(id => !Object.prototype.hasOwnProperty.call(targets, id))))) {
    throw new Error(t("本地清单已变化，请重新选择。", "Local lists changed. Choose again."));
  }
  const plans = choice.sources.map(id => {
    const target = targets ? targets[id] : choice.target;
    const destination = state.projects.find(p => p.id === target);
    if (target !== null && (!destination || !didaSelected(state, target))) {
      throw new Error(t("请先为目标滴答清单开启同步。", "Enable sync for the destination list first."));
    }
    return { source: available.get(id)!, destination };
  });
  const entries = state.entries.filter(e => sources.has(e.task.projectId));
  const tasks = new Map(entries.map(e => [e.task.id, e.task]));
  if (tasks.size !== entries.length || state.entries.some(({ task }) => !sources.has(task.projectId) &&
      (tasks.has(task.id) || (task.parentId && tasks.has(task.parentId))))) {
    throw new Error(t("请先核对重复的任务标识和跨清单的父子关系。", "Check duplicate task IDs and parent links across lists first."));
  }
  for (const entry of entries) {
    assertRoute(entry);
    const { task } = entry;
    if (entry.checkbox || entry.base || entry.migratingFrom || entry.moveGroup || entry.verifyCreate || hasProblem(entry) ||
        entry.noteConflict || entry.rejectedContent !== undefined || ![0, 2].includes(task.status)) {
      throw new Error(t(`请先核对「${task.title}」的状态和关联笔记。`, `Review “${task.title}” and its note before transferring.`));
    }
    const problem = parentProblem(task, tasks);
    if (problem) throw new Error(problem);
  }
  return { plans, entries };
}

export function transferEntries(state: State, choice: TransferChoice) {
  return transferPlan(state, choice).entries;
}

function retire(state: State, source: string, target: string) {
  state.projects = state.projects.filter(p => p.id !== source);
  if (state.defaultProject === source) state.defaultProject = target;
  if (source === LOCAL_INBOX) state.localInboxHidden = true;
}

// Only the existing sync engine creates tasks. Checkpoint each list mapping
// first so a restart never queues another copy of the same local task.
export async function stageLocalTransfer(state: State, choice: TransferChoice,
  api: Pick<DidaApi, "projects" | "identifyInbox" | "createProject">,
  persist: (next: State) => Promise<void>) {
  const { plans, entries: reviewed } = transferPlan(state, choice);
  const approved = new Set(reviewed);
  await api.identifyInbox();
  const remote = await api.projects(plans.flatMap(p => p.destination ? [p.destination.id] : []));
  // Check the ENTIRE plan against one fresh account snapshot before the
  // first write. A stale destination must not partially stage other lists.
  const names = new Set(remote.map(p => p.name.trim().toLowerCase()));
  for (const { source, destination } of plans) {
    if (destination) {
      const matches = remote.filter(p => p.id === destination.id);
      if (matches.length !== 1 || matches[0].name !== destination.name) {
        throw new Error(t("滴答目标清单已变化，请同步后重新选择。", "The destination changed. Sync and choose again."));
      }
    } else {
      const name = source.name.trim().toLowerCase();
      if (names.has(name)) throw new Error(t(`已有同名清单「${source.name}」。请改选合并或先重命名。`,
        `“${source.name}” already exists. Merge into an existing list or rename it first.`));
      names.add(name);
    }
  }
  for (const { source, destination } of plans) {
    const target = destination ?? await api.createProject(source.name, source.color);
    if (!didaList(target.id) || (!destination && (state.projects.some(p => p.id === target.id) ||
        remote.some(p => p.id === target.id) || target.name !== source.name.trim()))) {
      throw new Error(t("滴答返回的清单标识异常，请先同步核对。", "Unexpected list ID. Sync and check Dida365."));
    }
    const entries = state.entries.map(entry => {
      if (entry.task.projectId !== source.id || !approved.has(entry)) return entry;
      const moved = { ...entry, migratingFrom: source.id, task: { ...entry.task, projectId: target.id } };
      if (entry.ccfFollow?.project === source.id && target.name.trim().toLowerCase() === "ccf") {
        moved.ccfFollow = { ...entry.ccfFollow, project: target.id };
      }
      return moved;
    });
    const next: State = { ...state, entries, projects: destination ? state.projects : [...state.projects, target] };
    if (!destination && state.didaProjectIds) next.didaProjectIds = [...state.didaProjectIds, target.id];
    if (!entries.some(e => e.migratingFrom === source.id || e.task.projectId === source.id)) retire(next, source.id, target.id);
    await persist(next);
    Object.assign(state, next);
  }
}

// Keep a partial transfer recoverable. Newly added local tasks were never
// reviewed, so they must neither be uploaded nor lose their list.
export function finishLocalTransfers(state: State, sources?: readonly string[]) {
  let completed = 0;
  const groups = new Map<string, Entry[]>();
  for (const entry of state.entries) {
    const id = entry.migratingFrom;
    if (!id || !localList(id) || (sources && !sources.includes(id))) continue;
    const members = groups.get(id) ?? [];
    members.push(entry);
    groups.set(id, members);
  }
  for (const [source, group] of groups) {
    const target = group[0].task.projectId;
    if (!didaSelected(state, target) || !state.projects.some(p => p.id === target) ||
        group.some(e => !e.base || e.task.projectId !== target || e.task.id.startsWith("local-") ||
          hasProblem(e) || pending(e) || e.verifyCreate || e.moveGroup ||
          (e.path && (e.written?.id !== e.task.id || e.written.projectId !== target)))) continue;
    for (const entry of group) delete entry.migratingFrom;
    completed += group.length;
    if (!state.entries.some(e => e.task.projectId === source)) retire(state, source, target);
  }
  return completed;
}
