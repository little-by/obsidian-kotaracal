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
export function didaScope(state: State) {
  const entries = state.entries.filter(entry => didaList(entry.task.projectId));
  entries.forEach(assertRoute);
  const scoped: State = { ...state, entries, projects: state.projects.filter(p => didaList(p.id)), davLists: [] };
  let size = entries.length;
  function publish() {
    while (size < entries.length) state.entries.push(entries[size++]);
    state.projects = withDav([...state.projects.filter(p => localList(p.id)), ...scoped.projects], state.davLists);
    if (didaList(state.defaultProject)) state.defaultProject = scoped.defaultProject;
    state.lastSync = scoped.lastSync;
    state.historyScan = scoped.historyScan;
  }
  return { scoped, publish };
}
