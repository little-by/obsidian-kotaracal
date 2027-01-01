import type { DidaApi } from "./api";
import { LOCAL_INBOX, localList } from "./features";
import { t } from "./i18n";
import { localSources, transferEntries } from "./local-transfer";
import { same } from "./merge";
import { prepareDidaMerge } from "./merge-dida-lists";
import type { Project } from "./model";
import { didaList, didaSelected, workspaceLists } from "./routing";
import { historyDays, type State } from "./sync";

export type ListPlan = { sources: string[]; target: string | null };

export function mergeable(state: State, connected: boolean, id: string, moving: ReadonlySet<string | undefined>) {
  return localList(id) ? !moving.has(id) : connected && didaSelected(state, id);
}

// The order here is also the order offered by the dialog. A destination that
// is itself checked is retained. Never count it as a source or move it twice.
export function listChoices(state: State, connected: boolean, ids: string[], enable: boolean) {
  const lists = workspaceLists(state);
  const checked = new Set(ids);
  const selected = lists.filter(p => checked.has(p.id));
  const moving = new Set(state.entries.map(e => e.migratingFrom));
  if (!ids.length || checked.size !== ids.length || ids.length !== selected.length ||
      ids.some(id => !mergeable(state, connected, id, moving)) ||
      (enable && (ids.length !== 1 || !localList(ids[0]) || !connected))) {
    throw new Error(t("清单不可用或正在迁移，请重新核对。", "A list is unavailable or is being moved. Check the selection."));
  }
  const eligible = (p: Project) => selected.length > 1 || !checked.has(p.id);
  const cloud = lists.filter(p => connected && didaSelected(state, p.id) && eligible(p));
  const targets: (Project | null)[] = [...cloud];
  if (enable) {
    const source = selected[0];
    const key = (s: string) => s.trim().toLowerCase();
    const sameName = state.projects.filter(p => didaList(p.id) && key(p.name) === key(source.name));
    const preferred = source.id === LOCAL_INBOX ? cloud.find(p => p.id === "inbox") :
      sameName.length === 1 && cloud.includes(sameName[0]) ? sameName[0] : undefined;
    if (!sameName.length) targets.unshift(null);
    if (preferred) targets.unshift(...targets.splice(targets.indexOf(preferred), 1));
    if (!preferred && sameName.length) throw new Error(t("同名滴答清单已暂停、解除关联或不唯一。请先恢复该清单，或在表格勾选后合并到指定清单。",
      "The matching list is paused, unlinked or ambiguous. Restore it or use Merge to select a destination."));
  } else if (ids.every(localList)) {
    targets.push(...localSources(state, true).filter(eligible));
  }
  if (!targets.length) throw new Error(t("没有其他可用的目标清单。请先新建一份本地清单或开启目标滴答清单的同步。",
    "No other destination available. Create a local list or enable another Dida365 list."));
  return { selected, targets };
}

// Compare the exact task selection again after the consent UI and file reads.
export function planSnapshot(state: State, plan: ListPlan) {
  const lists = new Set([...plan.sources, plan.target]);
  return JSON.stringify([
    state.projects.filter(p => lists.has(p.id)).map(p => [p.id, p.name, didaSelected(state, p.id)]),
    state.entries.filter(e => plan.sources.includes(e.task.projectId)).map(e => [e.task, e.path, e.checkbox?.key]),
    state.defaultProject, state.didaInbox, state.secretId,
  ]);
}
const changed = () => new Error(t("其他设备或本机的清单、任务已变化。请先点「立即同步」，再核对合并范围。",
  "Lists or tasks changed on this or another device. Use Sync now and review the merge again."));

// All checked sources and the target must be verified before staging even the
// first local task. The sync engine subsequently rechecks each remote family.
export async function prepareCloudMerge(state: State, plan: ListPlan, api: Pick<DidaApi, "projects" | "identifyInbox" | "tasks" | "completed" | "get">) {
  const { target, sources } = plan;
  if (!target || !didaSelected(state, target) || !sources.length || sources.includes(target) ||
      new Set(sources).size !== sources.length || sources.some(id => !didaList(id) && !localList(id))) throw changed();
  const local = sources.filter(localList);
  const cloud = sources.filter(didaList);
  const moving = local.length ? new Set(transferEntries(state, { sources: local, target })) : new Set();
  const next = cloud.length ? prepareDidaMerge(state, cloud, target) : { ...state };
  await api.identifyInbox();
  const catalog = await api.projects([...cloud, target]);
  for (const id of [...cloud, target]) {
    const current = catalog.filter(p => p.id === id);
    if (current.length !== 1 || current[0].name !== state.projects.find(p => p.id === id)?.name) throw changed();
  }
  if (cloud.length) {
    const now = new Date();
    const recent = await api.completed(new Date(+now - historyDays(state.historyDays) * 86400000), now);
    const remote = new Map(recent.filter(task => cloud.includes(task.projectId)).map(task => [task.id, task]));
    const active = new Set<string>();
    for (const id of cloud) {
      for (const task of await api.tasks(id)) {
        if (task.projectId !== id || active.has(task.id)) throw changed();
        active.add(task.id);
        remote.set(task.id, task);
      }
    }
    for (const e of state.entries) {
      if (!cloud.includes(e.task.projectId)) continue;
      const found = remote.get(e.task.id) ?? await api.get(e.task.projectId, e.task.id);
      if (!found || found.id !== e.task.id || !same(e.task, found)) throw changed();
      remote.delete(e.task.id);
    }
    if (remote.size) throw changed();
  }
  next.entries = next.entries.map(e => moving.has(e)
    ? { ...e, migratingFrom: e.task.projectId, task: { ...e.task, projectId: target } } : e);
  for (const id of local) {
    if (state.entries.some(e => e.task.projectId === id)) continue;
    next.projects = next.projects.filter(p => p.id !== id);
    if (next.defaultProject === id) next.defaultProject = target;
    if (id === LOCAL_INBOX) next.localInboxHidden = true;
  }
  return next;
}
