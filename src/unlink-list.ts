import type { App, TFile } from "obsidian";
import { assertEditorSaved } from "./editor-snapshot";
import { LOCAL_INBOX, localList } from "./features";
import { parentProblem } from "./hierarchy";
import { t } from "./i18n";
import { same } from "./merge";
import type { Project, Task } from "./model";
import { TaskNotes } from "./notes";
import { readNote, updateNote } from "./notes-format";
import { assertRoute, didaList } from "./routing";
import { hasProblem, pending, type Entry, type State } from "./sync";

// Until the old ID is gone from the note, downloading that ID again could
// give two tasks ownership of the same file. Reconcile local notes first.
export function hasPendingUnlink(state: State) {
  return state.entries.some(e => localList(e.task.projectId) && e.written &&
    didaList(e.written.projectId) && e.written.id !== e.task.id);
}

export function unlinkEntries(state: State, id: string) {
  if (!didaList(id) || !state.didaInbox || state.didaDetachedIds?.includes(id) ||
      state.projects.filter(p => p.id === id).length !== 1) {
    throw new Error(t("滴答清单已变化，请重新选择。", "The Dida365 list changed. Choose again."));
  }
  const members = state.entries.filter(e => e.task.projectId === id);
  if (members.some(e => e.checkbox) || (state.nativeEnabled && (state.nativeProject || state.defaultProject) === id)) {
    throw new Error(t("此清单关联了原生复选框。请先处理复选框关联，或选择暂停同步。",
      "This list is linked to Markdown checkboxes. Review those links first or pause sync instead."));
  }
  const tasks = new Map(members.map(e => [e.task.id, e.task]));
  if (tasks.size !== members.length || state.entries.some(e => e.task.projectId !== id &&
      [e.task, e.base, e.written].some(row => row && (row.projectId === id || tasks.has(row.id) ||
        (row.parentId && tasks.has(row.parentId)))))) {
    throw new Error(t("存在重复任务或跨清单的关联。请先同步并核对。", "Sync and check duplicate tasks or links across lists first."));
  }
  for (const e of members) {
    assertRoute(e);
    if (pending(e) || hasProblem(e) || e.noteConflict || e.migratingFrom || e.moveGroup || e.verifyCreate ||
        e.rejectedContent !== undefined || (e.written && !same(e.task, e.written))) {
      throw new Error(t(`滴答任务未删除。请先同步并处理「${e.task.title}」的修改或冲突。`,
        `Nothing was deleted from Dida365. Sync and review edits or conflicts in “${e.task.title}” first.`));
    }
    const problem = parentProblem(e.task, tasks);
    if (problem) throw new Error(problem);
  }
  return members;
}

function localDestination(state: State, source: Project): Project {
  if (source.id === "inbox" && !state.entries.some(e =>
    e.task.projectId === LOCAL_INBOX || e.migratingFrom === LOCAL_INBOX)) {
    return state.projects.find(p => p.id === LOCAL_INBOX) ??
      { id: LOCAL_INBOX, name: t("本地收件箱", "Local inbox") };
  }
  const names = new Set(state.projects.filter(p => localList(p.id)).map(p => p.name));
  let name = source.name;
  for (let n = 2; names.has(name); n++) name = source.name + " (" + n + ")";
  return { ...source, id: "local:" + crypto.randomUUID(), name };
}

// No cloud API is needed. Check all files before committing, and preserve the
// previous written snapshot through the checkpoint. reconcileFile accepts
// either the old or new ID if Obsidian closes in the middle of the writes.
export async function unlinkDidaList(
  app: App, state: State, id: string, persist: (next: State) => Promise<void>,
  backup: (entries: Entry[]) => Promise<void>, stopped = () => false,
) {
  const members = unlinkEntries(state, id);
  const project = localDestination(state, state.projects.find(p => p.id === id)!);
  const ids = new Map(members.map(e => [e.task.id, "local-" + crypto.randomUUID()]));
  const notes = new TaskNotes(app, state);
  const occupied = new Set(state.entries.filter(e => e.task.projectId !== id).flatMap(e => [e.path, e.checkbox?.path]));
  const changes: { entry: Entry; file: TFile; before: string; after: string }[] = [];
  const copies = new Map<Entry, Entry>();
  const changed = () => new Error(t("任务笔记已变化，请先同步核对关联。", "A task note changed. Sync and review the link first."));
  for (const e of members) {
    if (stopped()) throw changed();
    const task: Task = { ...e.task, projectId: project.id, id: ids.get(e.task.id)! };
    if (task.parentId) task.parentId = ids.get(task.parentId);
    if (task.items) task.items = task.items.map(item => ({ ...item, id: "local-" + crypto.randomUUID() }));
    const entry: Entry = { ...e, task };
    if (e.ccfFollow?.project === id) entry.ccfFollow = { ...e.ccfFollow, project: project.id };
    delete entry.base;
    copies.set(e, entry);
    const file = await notes.locate(e.task.id, e.path);
    if (!file) {
      if (e.path || e.written) throw changed();
      continue;
    }
    const path = file.path;
    const before = await app.vault.read(file);
    if (occupied.has(path) || app.vault.getFileByPath(path) !== file || file.path !== path) throw changed();
    occupied.add(path);
    assertEditorSaved(app, file, before);
    if (!same(readNote(before, e.task, state), e.task)) throw changed();
    entry.written = e.task;
    entry.path = path;
    delete entry.noteRemoved;
    changes.push({ entry, file, before, after: updateNote(before, e.task, task, state) });
  }
  const next: State = {
    ...state, entries: state.entries.map(e => copies.get(e) ?? e),
    projects: state.projects.includes(project) ? state.projects : [...state.projects, project],
    didaDetachedIds: [...(state.didaDetachedIds ?? []), id],
    didaProjectIds: state.didaProjectIds?.filter(p => p !== id),
    defaultProject: state.defaultProject === id ? project.id : state.defaultProject,
  };
  if (project.id === LOCAL_INBOX) next.localInboxHidden = false;
  if ((state.nativeProject || state.defaultProject) === id) {
    next.nativeProject = "";
    if (state.uploads?.native) next.uploads = { body: state.uploads.body };
  }
  await backup(members);
  if (stopped()) throw changed();
  await persist(next);
  Object.assign(state, next);
  let pendingNotes = changes.length;
  for (const { entry, file, before, after } of changes) {
    if (stopped()) break;
    try {
      await app.vault.process(file, current => {
        if (stopped() || current !== before || file.path !== entry.path ||
            app.vault.getFileByPath(file.path) !== file) throw changed();
        assertEditorSaved(app, file, current);
        return after;
      });
      entry.written = entry.task;
      pendingNotes--;
    } catch {
      entry.noteError = t("任务已保留在本机，笔记尚未更新。请核对笔记并重新同步。",
        "The task is safe on this device. Check the pending note update and sync again.");
    }
  }
  if (changes.length && !stopped()) {
    try { await persist(state); }
    catch {
      throw new Error(t("清单已转为本地。笔记更新进度保存失败，重新打开后将继续核对。",
        "The list is local. Note progress could not be saved and will be checked on restart."));
    }
  }
  return { project, count: members.length, pendingNotes };
}
