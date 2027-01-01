import type { State, Entry } from "./sync";
import { localList } from "./features";
import { t } from "./i18n";
import { hasControlChars } from "./text-safety";
import type { Project, Task } from "./model";
import type { DavKind } from "./dav-client";

export interface DavList {
  id: string;
  kind: DavKind;
  name: string;
  host: string;
  identity: string;
  enabled: boolean;
  lastSync?: string;
  error?: string;
}

export const dav = (id: string) => id.startsWith("dav:");
export const didaList = (id: string) => !!id && !dav(id) && !localList(id);
type ServiceState = Pick<State, "syncMethod" | "davLists">;
export function serviceActive(state: ServiceState, id: string): boolean {
  if (!id || localList(id)) return false;
  // The workspace resolves legacy caches to one explicit mode before use.
  if (state.syncMethod === undefined) return true;
  return didaList(id) ? state.syncMethod === "dida"
    : state.davLists?.some(l => l.id === id && l.kind === state.syncMethod) ?? false;
}
export function listService(state: ServiceState, id: string) {
  const list = state.davLists?.find(l => l.id === id);
  return list ? davLabel(list) : didaList(id) ? t("滴答清单", "Dida365") : "DAV";
}
export function inactiveService(state: ServiceState, id: string) {
  const name = listService(state, id);
  return t("当前未启用" + name + "。修改保存在本地，切回该服务后按原设置同步。",
    name + " is inactive. Changes stay here until you switch back and sync.");
}
type DidaScope = Pick<State, "didaProjectIds" | "didaDetachedIds">;
export function workspaceLists(state: Pick<State, "projects" | "didaDetachedIds">) {
  return state.didaDetachedIds?.length
    ? state.projects.filter(p => !state.didaDetachedIds!.includes(p.id)) : state.projects;
}
// Omitted on existing installations. An explicit selection never silently
// expands when a new or shared list appears in the account.
export function didaSelected(state: DidaScope, id: string) {
  return didaList(id) && !state.didaDetachedIds?.includes(id) &&
    (state.didaProjectIds === undefined || state.didaProjectIds.includes(id));
}
// A configured, enabled list still syncs when the device comes back online.
// A cached list without credentials is not a destination for a new upload.
export function syncedLists(state: State, didaConnected: boolean, davConnected: (id: string) => boolean) {
  const enabledDav = new Set(state.davLists?.filter(l => l.kind === state.syncMethod && l.enabled && davConnected(l.id)).map(l => l.id));
  const targets = workspaceLists(state).filter(p => enabledDav.has(p.id) ||
    (didaConnected && state.syncMethod === "dida" && didaSelected(state, p.id)));
  const inbox = targets.findIndex(p => p.id === "inbox");
  if (inbox > 0) targets.unshift(...targets.splice(inbox, 1));
  return targets;
}
// A paused or detached list may be absent from the account's latest response.
// Keep its name and ID for managing cached tasks across syncs and reconnects.
export function didaCatalog(state: DidaScope & Pick<State, "projects">, projects: Project[]) {
  const ids = new Set(projects.map(p => p.id));
  return [...projects, ...state.projects.filter(p => didaList(p.id) && !ids.has(p.id) && !didaSelected(state, p.id))];
}
export function didaEntrySelected(state: DidaScope, entry: Entry) {
  return didaSelected(state, entry.task.projectId) && (!entry.base || didaSelected(state, entry.base.projectId));
}

export function syncLabel(state: State, id: string, connected: boolean, offline = false) {
  if (localList(id)) return t("仅本地", "Local only");
  const list = state.davLists?.find(item => item.id === id);
  const name = list ? davLabel(list) : t("滴答", "Dida365");
  if (!serviceActive(state, id)) return name + t(" · 未启用，修改留在本地", " · Inactive, edits stay here");
  if (!connected) return name + t(" · 已断开", " · Disconnected");
  if (list ? !list.enabled : !didaSelected(state, id)) return name + t(" · 已暂停", " · Paused");
  if (offline) return name + t(" · 离线", " · Offline");
  return name + (state.interval ? t(" · 自动同步", " · Auto sync") : t(" · 仅手动", " · Manual sync"));
}
export function listLabel(project: Project) {
  if (dav(project.id)) return project.name;
  return project.name + " · " + (localList(project.id) ? t("本地", "Local") : t("滴答清单", "Dida365"));
}
export const canMove = (from: string, to: string) => from === to || (!dav(from) && !dav(to) && localList(from) === localList(to));
export const davLabel = (list: DavList) => list.kind === "caldav" ? "CalDAV" : "WebDAV";
export function withDav(projects: Project[], lists: DavList[] = []): Project[] {
  return [...projects.filter(p => !dav(p.id)), ...lists.map(list => ({
    id: list.id, color: list.kind === "caldav" ? "#198679" : "#4879cc",
    name: list.name + " · " + davLabel(list) + (list.enabled ? "" : t("（暂停）", " (paused)")),
  }))];
}

// Dida IDs never contain a colon. A DAV UID is unique only within its
// collection, may contain punctuation, and cannot be trusted as a file name.
export function davId(projectId: string, uid: string) {
  if (!uid.trim() || uid.length > 2048 || hasControlChars(uid)) {
    throw new Error(t("DAV 任务标识无效。", "Invalid DAV task identifier."));
  }
  return projectId + ":" + encodeURIComponent(uid);
}

export function newTaskIn(task: Task, projectId: string): Task {
  if (task.projectId === projectId && dav(projectId) === dav(task.id)) return task;
  const id = dav(projectId) ? davId(projectId, crypto.randomUUID())
    : dav(task.id) ? "local-" + crypto.randomUUID() : task.id;
  return { ...task, id, projectId };
}

export function assertRoute(entry: Entry) {
  const { task, base } = entry;
  const inList = (id: string) => dav(task.projectId) ? id.startsWith(task.projectId + ":") : !dav(id);
  if (!inList(task.id) || (task.parentId && !inList(task.parentId)) || (localList(task.projectId) && (base || !task.id.startsWith("local-"))) ||
      (base && (!canMove(base.projectId, task.projectId) || !inList(base.id))) ||
      (entry.dav && !dav(task.projectId))) {
    throw new Error(t("任务与清单来源不一致，已停止同步。", "Task and list sources differ. Sync stopped."));
  }
}

// The Dida365 engine owns a view of just its account. Share entries
// for in-flight checkpoints, and publish newly downloaded rows exactly once.
export function didaScope(state: State, selected?: string[]) {
  const entries = state.entries.filter(entry => didaList(entry.task.projectId));
  entries.forEach(assertRoute);
  const scoped: State = { ...state, entries, projects: state.projects.filter(p => didaList(p.id)), davLists: [] };
  if (selected) scoped.didaProjectIds = selected;
  let size = entries.length;
  function publish() {
    while (size < entries.length) state.entries.push(entries[size++]);
    state.projects = withDav([...state.projects.filter(p => localList(p.id)), ...scoped.projects], state.davLists);
    if (didaList(state.defaultProject)) state.defaultProject = scoped.defaultProject;
    // A merge only refreshes the affected lists. The remaining lists still
    // need the previous account-wide cursor on the next normal sync.
    if (!selected) {
      state.lastSync = scoped.lastSync;
      state.historyScan = scoped.historyScan;
    }
  }
  return { scoped, publish };
}
