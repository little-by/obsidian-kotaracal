import { t, type LanguagePreference } from "./i18n";
import { DIDA_ENABLED, LOCAL_INBOX, localList } from "./features";
import { DEFAULT_NOTE_PREFIX } from "./note-keys";
import type { DidaApi } from "./api";
import { didaCatalog, didaEntrySelected, didaSelected, type DavList } from "./routing";
import type { Project, Task } from "./model";
import { differences, labels, merge, same, type Field } from "./merge";
import { moveFamily, parentFirst, parentProblem, remapParent } from "./hierarchy";

type Cloud = Pick<DidaApi, "projects" | "tasks" | "get" | "completed" | "create" | "update" | "move" | "complete">
  & Partial<Pick<DidaApi, "reopen" | "moveMany" | "identifyInbox">>;

export interface Problem {
  ambiguousCreate?: boolean;
  message: string;
  remote?: Task;
  fields?: Field[];
  missing?: boolean;
  canRetry?: boolean;
  groupMove?: boolean;
  groupMissing?: boolean;
}

export interface Entry {
  task: Task;
  // Local binding survives assignment of a server ID. Never serialized as
  // part of the remote task, its note, or a DAV object.
  ccfFollow?: import("./ccf-follow").CcfBinding;
  // One record moves from the local profile into the regular Dida365 queue.
  // Keep its original list until every upload and note write has settled.
  migratingFrom?: string;
  dav?: { resource: string; etag: string };
  moveGroup?: string;
  checkbox?: CheckboxBinding;
  // The last agreed cloud and file versions are independent. The file may be
  // edited offline, including while a request is in flight.
  base?: Task;
  written?: Task;
  path?: string;
  // A note made to complete a link does not trigger another generation of
  // notes until the user opens it. Respect local file deletion across restarts.
  linkOnly?: boolean;
  noteRemoved?: boolean;
  noteError?: string;
  noteConflict?: Task;
  problem?: Problem;
  sending?: "create" | "complete";
  verifyCreate?: boolean;
  // A 413 is a definitive rejection. Unrelated edits must not resubmit it.
  rejectedContent?: string;
  cleanup?: FileAction;
}

export interface CheckboxBinding {
  key: string;
  path: string;
  line: number;
  last: { title: string; date: string; done: boolean; parentKey?: string };
  paused?: boolean;
  missing?: boolean;
}

export type FileAction = "keep" | "archive" | "trash";
export type SyncMethod = "local" | "dida" | "caldav" | "webdav";
export type NativeTargets = Partial<Record<Exclude<SyncMethod, "local">, {
  project: string;
  enabled: boolean;
  approval?: string;
}>>;
export interface State {
  ccfEnabled?: boolean;
  ccf?: import("./ccf").CcfOptions;
  pluginVersion?: string;
  notePrefix?: string;
  notePrefixHistory?: string[];
  davLists?: DavList[];
  // Only this service can sync. Switching never overwrites each list's mode.
  syncMethod?: SyncMethod;
  defaultProjects?: Partial<Record<SyncMethod, string>>;
  language?: LanguagePreference;
  uploads?: { body?: boolean; native?: string };
  secretId?: string;
  // Set only after an explicit connection. "inbox" means the server did
  // not return an account-specific Inbox ID.
  didaInbox?: string;
  // Undefined includes future lists. An explicit empty selection pauses all.
  didaProjectIds?: string[];
  // Unlinking is stronger than pausing. "All" must not import another
  // copy of a list the user has just converted to a local one.
  didaDetachedIds?: string[];
  newListPreference?: "follow" | "local" | "ask";
  syncDefaultPrompted?: boolean;
  localInboxHidden?: boolean;
  entries: Entry[];
  projects: Project[];
  lastSync: string;
  historyDays?: number;
  historyScan?: { days: number; at: string };
  folder: string;
  defaultProject: string;
  interval: number;
  newNoteMode?: "property" | "body";
  autoLinkNotes?: boolean;
  continuous?: boolean;
  levels?: number;
  theme?: string;
  background?: string;
  backgroundOpacity?: number;
  nativeEnabled?: boolean;
  nativePath?: string;
  nativeProject?: string;
  nativeTargets?: NativeTargets;
  ignoredCheckboxes?: string[];
  onDelete?: FileAction | "ask";
}

const DAY = 86400000;
export function historyDays(value?: number): number {
  return typeof value === "number" && [7, 30, 90, 180, 365, 730].includes(value) ? value : 90;
}

export function emptyState(): State {
  const inbox = DIDA_ENABLED ? "inbox" : LOCAL_INBOX;
  return {
    entries: [], projects: [{ id: inbox, name: DIDA_ENABLED ? t("收集箱", "Inbox") : t("本地收件箱", "Local inbox") }],
    lastSync: "", historyDays: historyDays(), folder: DIDA_ENABLED ? t("滴答任务", "Dida Tasks") : "KotaraCal", defaultProject: inbox, interval: 5,
    newNoteMode: "body", notePrefix: DEFAULT_NOTE_PREFIX, autoLinkNotes: true, onDelete: "ask",
    continuous: false, levels: 2, theme: "default", background: "", backgroundOpacity: 30,
    nativeEnabled: false, nativePath: "", nativeProject: DIDA_ENABLED ? "inbox" : "",
  };
}

export const pending = (entry: Entry) => !localList(entry.task.projectId) && !entry.checkbox?.paused && (!entry.base || !same(entry.task, entry.base));
export const hasProblem = (entry: Entry) => !entry.checkbox?.paused && !!(entry.problem || entry.noteError || entry.sending || entry.cleanup);
export const message = (error: unknown) => error instanceof Error ? error.message : t("操作失败，请重试", "The operation failed. Try again.");

function accept(entry: Entry, task: Task) {
  entry.base = entry.task = task;
  delete entry.rejectedContent;
  delete entry.problem;
  delete entry.sending;
  delete entry.verifyCreate;
}

function blocked(entry: Entry, message: string, remote?: Task, fields?: Field[]) {
  entry.problem = { message, remote, fields };
}

const oversized = () => t(
  "滴答拒绝了过大的请求（HTTP 413），已保留本地内容。请修改正文后同步，或核对后重试。",
  "Dida365 rejected the request because it was too large (HTTP 413). Your local copy is safe. " +
  "Shorten the note body and sync, or review it before retrying.",
);
const fieldNames = (fields: Field[]) => fields.map(field => labels[field]).join(t("、", ", "));
const normalizeContent = (value: string) => value.replace(/\r\n/g, "\n");

// A prefix is ambiguous: it can be a list summary, an intentional edit or
// a server limit. This is a readback heuristic, never an upload size cap.
function shorterPrefix(before: Task, after: Task, includeEmpty = false) {
  if (before.content.length < 1024 || (!includeEmpty && !after.content) || before.content === after.content) return false;
  const full = normalizeContent(before.content);
  const prefix = normalizeContent(after.content);
  return prefix.length < full.length && full.startsWith(prefix);
}

function protectContent(entry: Entry, remote: Task, conflicts?: Field[]) {
  if (!entry.base || !shorterPrefix(entry.base, remote) ||
      normalizeContent(entry.task.content) === normalizeContent(remote.content)) return false;
  conflicts ??= merge(entry.base, entry.task, remote).conflicts;
  const fields = conflicts.includes("content") ? conflicts : [...conflicts, "content" as const];
  blocked(entry, t(
    "滴答返回的描述仅为原文开头，可能被截短。已保留本地正文，请确认要使用的版本。",
    "Dida365 returned only the beginning of the description. The local note body is safe. Choose which version to keep.",
  ), remote, fields);
  return true;
}

// Only resolve the overlapping fields. Disjoint edits survive either decision.
export function resolve(entry: Entry, choice: "mine" | "theirs" | "retry") {
  const problem = entry.problem;
  if (problem?.groupMove) throw new Error(t("请整组处理父子任务的移动。", "Move the parent task and its subtasks together."));
  if (choice === "retry" && (entry.sending || problem?.canRetry)) {
    delete entry.sending;
    delete entry.problem;
    delete entry.rejectedContent;
    return;
  }
  if (!problem?.remote || !entry.base) throw new Error(t("请重新同步后处理。", "Sync again before resolving this issue."));
  // A DAV document with the draft's UID may already exist after a lost PUT
  // response. There is no agreed ancestor from which to infer field changes.
  if (problem.ambiguousCreate) {
    if (choice === "theirs") entry.task = problem.remote;
    entry.base = problem.remote;
    delete entry.dav;
    delete entry.problem;
    return;
  }
  if (entry.dav && !same(entry.base, problem.remote)) delete entry.dav;
  const result = merge(entry.base, entry.task, problem.remote);
  // For a suspected truncation local can still equal base, so the ordinary
  // merge would pick the short cloud value for both choices.
  if (problem.fields?.includes("content")) {
    result.mine.content = entry.task.content;
    result.theirs.content = problem.remote.content;
  }
  entry.task = problem.fields ? result[choice === "mine" ? "mine" : "theirs"] : problem.remote;
  entry.base = problem.remote;
  delete entry.rejectedContent;
  delete entry.problem;
  delete entry.sending;
}

function pauseMove(group: Entry[], reason: string, checked?: Map<string, Task>) {
  for (const entry of group) {
    if (entry.problem && !entry.problem.groupMove) continue;
    const remote = checked?.get(entry.task.id);
    entry.problem = {
      message: reason, groupMove: true, canRetry: true, remote,
      groupMissing: !!(checked && entry.base && !remote),
    };
  }
}

function checkMoveFamily(state: State, group: Entry[], tasks: Map<string, Task>) {
  if (group.some(e => e.noteError || e.noteConflict || e.sending || e.verifyCreate || e.cleanup ||
      (e.problem && !e.problem.groupMove) || (e.checkbox && (!state.nativeEnabled || e.checkbox.paused || e.checkbox.missing)))) {
    throw new Error(t("组内有暂停同步或待处理的任务，请先核对。", "Some tasks in this group are paused or need review. Check them first."));
  }
  const ids = new Set(group.map(e => e.task.id));
  const outsideChild = (task?: Task) => !!task?.parentId && ids.has(task.parentId) && !ids.has(task.id);
  if (ids.size !== group.length || moveFamily(group[0].task, group.map(e => e.task)).length !== group.length ||
      state.entries.some(e => (ids.has(e.task.id) && e.moveGroup !== group[0].moveGroup) ||
        outsideChild(e.task) || outsideChild(e.base)) ||
      group.some(e => !e.base && tasks.has(e.task.id))) {
    throw new Error(t("本地父子任务组发生变化，请重新核对后移动。", "The local task hierarchy changed. Review the group before moving it."));
  }
  if ([...tasks.values()].some(outsideChild)) {
    throw new Error(t("滴答新增了子任务，请核对完整层级后移动。", "Dida365 has new subtasks. Review the entire hierarchy before moving it."));
  }
  return outsideChild;
}

export function resolveMoveGroup(entries: Entry[], member: Entry, choice: "retry" | "theirs") {
  if (!member.moveGroup || !member.problem?.groupMove || !entries.includes(member)) {
    throw new Error(t("移动状态已变化，请重新同步。", "The move status changed. Sync again."));
  }
  const group = parentFirst(entries.filter(e => e.moveGroup === member.moveGroup));
  if (choice === "retry") {
    for (const entry of group) if (entry.problem?.groupMove) delete entry.problem;
    return;
  }
  // Never use a pre-POST snapshot to cancel an unverified move. Wait for
  // a fresh scan of every member before accepting even one of them.
  if (group.some(e => e.base && (!e.problem?.groupMove ||
      (!e.problem.groupMissing && e.problem.remote?.id !== e.task.id)))) {
    throw new Error(t("整组移动结果尚未核实，请先同步再采用云端。", "The group move is unverified. Sync again before accepting the cloud version."));
  }
  const byId = new Map(group.map(e => [e.task.id, e]));
  for (const entry of group) {
    if (entry.base) {
      const { projectId, parentId } = entry.problem!.remote ?? entry.base;
      entry.task = { ...entry.task, projectId, parentId };
      entry.base = { ...entry.base, projectId, parentId };
    } else {
      const parent = byId.get(entry.task.parentId ?? "");
      if (parent) entry.task = { ...entry.task, projectId: parent.task.projectId };
    }
    delete entry.moveGroup;
    if (entry.problem?.groupMissing) {
      entry.problem = { message: t("滴答中找不到此任务，已保留本地记录和笔记。", "Task not found in Dida365. The local record and note were kept."), missing: true };
    } else if (entry.problem?.groupMove) delete entry.problem;
  }
}

function statusAllowed(task: Task, remote: Task) {
  return task.status === remote.status || (task.status === 2 && remote.status === 0);
}

function rolledForward(remote: Task, base: Task) {
  return !!base.repeatFlag && (remote.startDate !== base.startDate || remote.dueDate !== base.dueDate);
}

export class SaveFailure extends Error {}

// A local move needs both lists. A partially completed family move must be
// paused as a whole, including drafts already pointing at the destination.
function selectedEntries(state: State, tasks: Map<string, Task>, outside: Set<string>) {
  const paused = new Set<Entry>();
  const groups = new Set<string>();
  for (const entry of state.entries) {
    if (didaEntrySelected(state, entry) && (!outside.has(entry.task.id) || tasks.has(entry.task.id))) continue;
    paused.add(entry);
    if (entry.moveGroup) groups.add(entry.moveGroup);
  }
  return state.entries.filter(entry => {
    if (!paused.has(entry) && !(entry.moveGroup && groups.has(entry.moveGroup))) return true;
    // A server-side move into a selected list must not create a second
    // record for an ID that still belongs to a paused local entry.
    tasks.delete(entry.task.id);
    return false;
  });
}

/** A sync reads all selected lists before it sends any changes. A partial list
 * response must never be interpreted as a deletion or a new local task. */
export class SyncEngine {
  private readonly waitingChildren = new Map<Entry, Entry[]>();
  private readonly postponed: Entry[] = [];
  constructor(
    private state: State,
    private api: Cloud,
    private persist: () => Promise<void>,
  ) {}

  private async checkpoint() {
    try { await this.persist(); }
    catch { throw new SaveFailure(t("无法保存同步记录，已暂停向滴答写入。", "Could not save the sync state. Writes to Dida365 are paused.")); }
  }

  // A second client can move a task between a write and its read-back. Do
  // not follow it with another write (e.g. complete) in a paused list.
  private checkedWrite(task: Task, created = false) {
    if (didaSelected(this.state, task.projectId)) return task;
    const error = new Error(t(
      "滴答返回的任务位于未开启同步的清单，已暂停后续操作。请核对任务所在清单。",
      "Dida365 returned a task outside the sync scope. Further changes are paused. Check which list the task is in.",
    ));
    throw created ? Object.assign(error, { createdId: task.id }) : error;
  }

  private async readMoveGroup(backed: Entry[], tasks: Map<string, Task>, available: Set<string>, to: string) {
    // A completed member may predate the history window. After an
    // interruption it may also be absent from its original project.
    const current = new Map<string, Task>();
    for (const entry of backed) {
      const id = entry.task.id;
      const locations = new Set([tasks.get(id)?.projectId, entry.base!.projectId, to]);
      for (const project of locations) {
        if (!project || !available.has(project)) continue;
        const found = await this.api.get(project, id);
        if (!found) continue;
        if (!didaSelected(this.state, found.projectId)) return;
        if (found.id !== id) throw new Error(t("滴答返回的任务 ID 不一致，请重新同步。", "Dida365 returned a different task ID. Sync again."));
        current.set(id, found);
        break;
      }
    }
    return current;
  }

  private async moveGroups(entries: Entry[], tasks: Map<string, Task>, available: Set<string>) {
    const groups = new Map<string, Entry[]>();
    for (const entry of entries) {
      if (!entry.moveGroup) continue;
      const list = groups.get(entry.moveGroup) ?? [];
      list.push(entry);
      groups.set(entry.moveGroup, list);
    }
    for (const members of groups.values()) {
      const group = parentFirst(members);
      const backed = group.filter(entry => entry.base);
      const from = backed[0]?.base?.projectId;
      const to = group[0].task.projectId;
      let checked: Map<string, Task> | undefined;
      try {
        const current = await this.readMoveGroup(backed, tasks, available, to);
        if (!current) continue;
        checked = current;
        if (!available.has(to)) throw new Error(t("整组移动的目标清单不可用。", "The destination list for this group is unavailable."));
        const outsideChild = checkMoveFamily(this.state, group, tasks);
        const pendingIds: string[] = [];
        for (const entry of backed) {
          const base = entry.base!;
          const remote = current.get(entry.task.id);
          if (!remote) {
            throw new Error(t("滴答中找不到组内的任务，已暂停整组移动。", "A task in this group is missing from Dida365. The group move is paused."));
          }
          if (base.id !== remote.id || base.projectId !== from || (remote.projectId !== from && remote.projectId !== to) ||
              (base.parentId || "") !== (entry.task.parentId || "") || (base.parentId || "") !== (remote.parentId || "")) {
            throw new Error(t("组内任务的清单或父子关系已有变化，请核对后移动。", "A task changed lists or parents. Review the group before moving it."));
          }
          if (remote.projectId !== to) pendingIds.push(remote.id);
        }
        if (from && pendingIds.length) {
          if (!available.has(from) || !this.api.moveMany) {
            throw new Error(t("无法从原清单整组移动，请核对。", "Could not move the group. Check the source list."));
          }
          if (group.some(e => e.problem?.groupMove)) {
            throw new Error(t(
              "整组移动尚未完成，已重新核对清单，请选择重试或采用云端。",
              "The group move is incomplete. The lists were checked again. Retry or accept the cloud version.",
            ));
          }
          // The project may have been read before a long scan of other lists.
          const latest = new Map((await this.api.tasks(from)).map(t => [t.id, t]));
          if ([...latest.values()].some(outsideChild)) {
            throw new Error(t("滴答新增了子任务，请核对完整层级后移动。", "Dida365 has new subtasks. Review the entire hierarchy before moving it."));
          }
          for (const task of current.values()) {
            const listed = latest.get(task.id);
            if (listed ? listed.projectId !== task.projectId || (listed.parentId || "") !== (task.parentId || "") :
                task.status === 0 && task.projectId === from) {
              checked = undefined;
              throw new Error(t("移动前任务清单或层级有变化，请重新同步核对。", "The list or hierarchy changed before the move. Sync again to check."));
            }
          }
          checked = undefined;
          pauseMove(group, t("整组移动尚未确认，请先重新同步核对。", "The group move is unconfirmed. Sync again to check."));
          await this.checkpoint();
          const moved = await this.api.moveMany(from, to, pendingIds);
          const remaining = new Set(pendingIds);
          // A prior partial move can leave some members in the destination.
          // Recheck those links as well after the remaining records move.
          for (const task of current.values()) {
            if (task.projectId !== to) continue;
            const fresh = await this.api.get(to, task.id);
            if (!fresh || fresh.id !== task.id || fresh.projectId !== to || (fresh.parentId || "") !== (task.parentId || "")) {
              throw new Error(t("移动后的清单或父子关系不一致，请同步核对。", "The list or parent links do not match after the move. Sync to check."));
            }
            current.set(task.id, fresh);
          }
          for (const task of moved) {
            if (!remaining.delete(task.id) || task.projectId !== to ||
                (task.parentId || "") !== (current.get(task.id)?.parentId || "")) {
              throw new Error(t("移动后的清单或父子关系不一致，请同步核对。", "The list or parent links do not match after the move. Sync to check."));
            }
            current.set(task.id, task);
          }
          if (remaining.size) throw new Error(t("部分任务的移动结果未确认，请同步核对。", "Some task moves are unconfirmed. Sync to check."));
        }
        for (const task of current.values()) tasks.set(task.id, task);
        for (const entry of group) {
          // Only the project change has been agreed. Normal three-way merge
          // below must still see the old baseline for every other field.
          if (entry.base) entry.base = { ...entry.base, projectId: to };
          delete entry.moveGroup;
          if (entry.problem?.groupMove) delete entry.problem;
        }
        await this.checkpoint();
      } catch (error) {
        if (error instanceof SaveFailure) throw error;
        pauseMove(group, message(error), checked);
        await this.checkpoint();
        const status = (error as { status?: number })?.status;
        if (status === 401 || status === 429 || status === 0 || (status && status >= 500)) throw error;
      }
    }
  }

  async sync(now = new Date(), manual = false) {
    const projects = await this.api.projects();
    const selected = projects.filter(p => didaSelected(this.state, p.id));
    const available = new Set(selected.map(p => p.id));
    const updateProjects = () => {
      this.state.projects = didaCatalog(this.state, projects);
      // Keep an unavailable default until the user chooses a replacement.
      // Falling back to another account list could upload private drafts.
    };
    if (!selected.length) {
      updateProjects();
      await this.checkpoint();
      return;
    }
    // Normally the Inbox scan verifies the account before writing. Preserve
    // this check for shared lists even if the Inbox itself is paused.
    if (!available.has("inbox") && this.state.didaInbox && this.state.didaInbox !== "inbox") {
      await this.api.identifyInbox?.();
    }
    const tasks = new Map<string, Task>();
    const outside = new Set<string>();
    const collect = (task: Task) => {
      if (available.has(task.projectId)) tasks.set(task.id, task);
      else if (!didaSelected(this.state, task.projectId)) {
        outside.add(task.id);
        if (task.status === 0) tasks.delete(task.id);
      }
    };
    // A full scan every day catches older edits. Shorter automatic polls
    // overlap by a week to include delayed completions from offline clients.
    const days = historyDays(this.state.historyDays);
    const previousScan = this.state.historyScan;
    const age = now.valueOf() - Date.parse(previousScan?.at ?? "");
    const full = manual || previousScan?.days !== days || !(age >= 0 && age < DAY);
    const history = await this.api.completed(new Date(now.valueOf() - (full ? days : 7) * DAY), now);
    for (const item of history) collect(item);
    // A completed occurrence can have the same id as the active recurrence.
    for (const project of selected) {
      for (const task of await this.api.tasks(project.id)) collect(task);
    }

    updateProjects();
    const entries = selectedEntries(this.state, tasks, outside);
    // A new task must not take over an existing ID, even when merging
    // into a subset of lists and the other task is paused on this device.
    const knownIds = new Set([...this.state.entries.map(e => e.task.id), ...tasks.keys(), ...outside]);
    await this.moveGroups(entries, tasks, available);
    const active = new Map(tasks);
    // Dida will not attach children to an already completed parent. Materialise
    // every new edge first, then complete checked ancestors from the leaves up.
    this.waitingChildren.clear();
    this.postponed.length = 0;
    const byId = new Map(entries.map(e => [e.task.id, e]));
    for (const child of entries) {
      const id = child.task.parentId;
      if (!id || child.base?.parentId === id || child.checkbox?.paused) continue;
      const parent = byId.get(id);
      if (parent) {
        const children = this.waitingChildren.get(parent) ?? [];
        children.push(child);
        this.waitingChildren.set(parent, children);
      }
    }
    for (const entry of parentFirst(entries)) {
      const id = entry.task.id;
      const item = tasks.get(id);
      tasks.delete(id);
      if (entry.moveGroup || entry.noteError || entry.cleanup || (entry.checkbox && (!this.state.nativeEnabled || entry.checkbox.paused))) continue;
      try {
        if (entry.rejectedContent !== undefined) {
          if (entry.rejectedContent === normalizeContent(entry.task.content)) {
            entry.problem = { message: oversized(), canRetry: true };
            if (!entry.base) continue;
          } else {
            delete entry.rejectedContent;
            if (entry.problem?.canRetry) delete entry.problem;
          }
        }
        if (entry.task.parentId && (!entry.base || entry.task.parentId !== entry.base.parentId)) {
          const parent = active.get(entry.task.parentId);
          const issue = parentProblem(entry.task, active);
          if (entry.task.parentId.startsWith("local-") || !parent || parent.status || issue) {
            blocked(entry, issue || t("父任务尚未成功同步或已结束，请先核对父任务。", "Check the parent task. It has not synced yet or is no longer active."), item);
            continue;
          }
        }
        if (!entry.base) {
          if (entry.sending === "create") {
            entry.problem = { message: t(
              "上次创建没有收到确认。请到滴答核实，避免重复创建。",
              "Task creation was not confirmed. Check Dida365 before retrying to avoid duplicates.",
            ) };
            continue;
          }
          if (!available.has(entry.task.projectId)) {
            blocked(entry, t("目标清单不可用，请编辑任务并选择其他清单。", "The destination list is unavailable. Edit the task to choose another list."));
            continue;
          }
          if (![0, 2].includes(entry.task.status)) {
            blocked(entry, t("新任务只能是待办或完成状态，请修改笔记属性。", "New tasks must be open or completed. Update the note properties."));
            continue;
          }
          await this.create(entry, entries, knownIds);
          if (entry.base) active.set(entry.task.id, entry.base);
          continue;
        }
        let remote = item;
        // A long scan may already be stale by the time a local edit reaches
        // the front of the queue. Read that individual task again before POST.
        if (remote && ((pending(entry) && !same(entry.task, remote)) || shorterPrefix(entry.base, remote, true))) {
          remote = await this.api.get(remote.projectId, id) ?? undefined;
          if (remote && !didaSelected(this.state, remote.projectId)) continue;
        }
        if (!remote) {
          if (entry.base.status !== 0 && !pending(entry) && !entry.sending) continue;
          if (!item && available.has(entry.base.projectId)) {
            remote = await this.api.get(entry.base.projectId, id) ?? undefined;
            if (remote && !didaSelected(this.state, remote.projectId)) continue;
          }
          if (!remote || remote.status === 0) {
            entry.problem = {
              message: this.state.didaProjectIds === undefined && !this.state.didaDetachedIds?.length ? t(
                "滴答中找不到此任务，可能已删除或清单已关闭。已保留本地记录和笔记。",
                "This task may have been deleted in Dida365 or its list may have closed. The local record and note were kept.",
              ) : t(
                "同步范围内找不到此任务。任务可能已移到其他清单、已删除或原清单已关闭。已保留本地记录和笔记，请先在「清单管理」核对同步方式。",
                "This task may have moved outside the sync scope, been deleted, or belonged to a closed list. The local record and note were kept. Check sync modes in Manage lists.",
              ),
              missing: true,
            };
            continue;
          }
        }
        if (entry.verifyCreate) {
          await this.confirmCreated(entry, entry.task, remote);
          active.set(id, remote);
          continue;
        }
        if (entry.sending === "complete") {
          if (remote.status === 2 || rolledForward(remote, entry.base)) {
            // Further offline edits may have arrived after the timeout.
            delete entry.sending;
            entry.task = { ...entry.task, status: remote.status };
          } else {
            entry.problem = { message: t(
              "上次完成操作没有收到确认。请核对是否仍需完成。",
              "Completion was not confirmed. Check whether the task still needs to be completed.",
            ), remote };
          }
          if (entry.sending) continue;
        }
        const { mine, conflicts } = merge(entry.base, entry.task, remote);
        if (protectContent(entry, remote, conflicts)) continue;
        if (mine.parentId && (mine.parentId !== remote.parentId || mine.projectId !== remote.projectId)) {
          const issue = parentProblem(mine, active);
          if (issue) { blocked(entry, issue, remote); continue; }
        }
        if (conflicts.length) {
          blocked(entry, t("两端同时修改了", "Changed in both places — ") + fieldNames(conflicts), remote, conflicts);
          continue;
        }
        if (mine.status === 2 && remote.status === 0 && rolledForward(remote, entry.base)) {
          blocked(entry, t(
            "滴答中的重复任务已改期，已暂停勾选以免完成下一次。",
            "The recurring task was rescheduled in Dida365. Completion is paused to avoid checking off the next occurrence.",
          ), remote);
          continue;
        }
        if (entry.checkbox && mine.status === 0 && remote.status === 2 && !remote.repeatFlag && this.api.reopen) {
          if (entry.problem?.canRetry) continue;
          // Save the intent before the POST. If the process stops, the next
          // read will verify the result instead of blindly retrying it.
          entry.problem = { message: t(
            "取消勾选尚未确认，请先核对滴答中的状态。",
            "Reopening the task was not confirmed. Check its status in Dida365 first.",
          ), remote, canRetry: true };
          await this.checkpoint();
          const reopened = await this.api.reopen(remote.projectId, id);
          if (!reopened || reopened.status !== 0 || !didaSelected(this.state, reopened.projectId)) continue;
          if (differences(remote, reopened).some(field => field !== "status")) {
            blocked(entry, t("取消勾选时云端任务有变更，请重新同步。", "The task changed in Dida365 while being reopened. Sync again."), reopened);
            continue;
          }
          remote = reopened;
          active.set(id, reopened);
        }
        if (!statusAllowed(mine, remote)) {
          blocked(entry, t("恢复或放弃任务请在滴答中操作。", "Reopen or abandon tasks in Dida365."), remote);
          continue;
        }
        if (same(mine, remote)) {
          accept(entry, remote);
          continue;
        }
        if (entry.rejectedContent !== undefined) continue;
        // An unrelated remote edit is not consent to resubmit a description
        // that was already shortened on creation or update.
        if (entry.problem?.canRetry && entry.problem.remote && shorterPrefix(entry.task, remote, true) &&
            normalizeContent(remote.content) === normalizeContent(entry.base.content)) {
          entry.task = mine;
          entry.base = remote;
          entry.problem.remote = remote;
          entry.problem.fields = ["content"];
          continue;
        }
        if (!available.has(mine.projectId)) {
          blocked(entry, t("目标清单不可用，请改选清单。", "The destination list is unavailable. Choose another list."), remote);
          continue;
        }
        if (entry.problem?.canRetry && same(remote, entry.base)) continue;
        delete entry.problem;
        entry.task = mine;
        entry.base = remote;
        await this.push(entry, mine, remote);
        active.set(id, entry.base);
      } catch (error) {
        if (error instanceof SaveFailure) throw error;
        const createdId = (error as {createdId?: string})?.createdId;
        if (entry.sending === "create" && createdId && !knownIds.has(createdId)) {
          knownIds.add(createdId);
          remapParent(entries, entry.task.id, createdId);
          entry.task = { ...entry.task, id: createdId };
          entry.base = { ...entry.task, status: 0 };
          entry.verifyCreate = true;
          delete entry.sending;
          await this.checkpoint();
        }
        const status = (error as { status?: number })?.status;
        // Missing responses after a POST can mean that the server committed it.
        if (status && status >= 400 && status < 500 && status !== 408) delete entry.sending;
        if (status === 413) {
          entry.rejectedContent = normalizeContent(entry.task.content);
          entry.problem = { message: oversized(), canRetry: true };
          await this.checkpoint();
          continue;
        }
        entry.problem = {
          message: message(error) + (entry.sending
            ? t("。提交结果未知，请在滴答核对后再重试。", " The result is unknown. Check Dida365 before retrying.")
            : ""),
          ...(entry.checkbox && entry.problem?.canRetry ? { canRetry: true, remote: entry.problem.remote } : {}) };
        if (status === 401 || status === 429 || status === 0 || (status && status >= 500)) {
          await this.checkpoint();
          throw error;
        }
      }
    }
    for (const entry of this.postponed.reverse()) {
      const current = entry.base!;
      if (this.waitingChildren.get(entry)?.some(child => child.base?.parentId !== current.id || hasProblem(child))) {
        blocked(entry, t("部分子任务尚未同步，父任务暂缓完成。", "Some subtasks have not synced yet. Completion of the parent task is paused."), current);
        continue;
      }
      try {
        const fresh = await this.api.get(current.projectId, current.id);
        if (fresh && !didaSelected(this.state, fresh.projectId)) continue;
        if (fresh && protectContent(entry, fresh)) continue;
        if (fresh && fresh.status === 2) accept(entry, fresh);
        else if (fresh && same(current, fresh)) await this.completeConfirmed(entry, fresh);
        else blocked(entry, t("创建子任务期间父任务有变化，请先同步核对。", "The parent task changed while creating subtasks. Sync to check."), fresh ?? undefined);
      } catch (error) {
        if (error instanceof SaveFailure) throw error;
        entry.problem = { message: message(error) };
        await this.checkpoint();
        throw error;
      }
    }
    for (const task of tasks.values()) this.state.entries.push({ task, base: task });
    const previousSync = this.state.lastSync;
    this.state.lastSync = now.toISOString();
    if (full) this.state.historyScan = { days, at: this.state.lastSync };
    try {
      await this.checkpoint();
    } catch (error) {
      // A later save by the plugin must not advance an unsuccessful scan.
      this.state.lastSync = previousSync;
      if (previousScan) this.state.historyScan = previousScan;
      else delete this.state.historyScan;
      throw error;
    }
  }

  private async create(entry: Entry, entries: Entry[], knownIds: Set<string>) {
    const task = entry.task;
    entry.sending = "create";
    await this.checkpoint();
    const created = this.checkedWrite(await this.api.create(task), true);
    if (knownIds.has(created.id)) {
      throw new Error(t("滴答返回的任务 ID 与现有记录重复，已保留原关联", "Dida365 returned an existing task ID. Original links were kept."));
    }
    knownIds.add(created.id);
    remapParent(entries, task.id, created.id);
    await this.confirmCreated(entry, task, created);
  }

  private async confirmCreated(entry: Entry, task: Task, created: Task) {
    accept(entry, created);
    const rejected = differences(created, task).filter(key => {
      if (key === "status") return false;
      if (key !== "schedule") return true;
      return (task.startDate && task.startDate !== created.startDate) ||
        (task.dueDate && task.dueDate !== created.dueDate) ||
        (task.repeatFlag && !created.repeatFlag);
    });
    if (rejected.length) {
      entry.task = { ...task, id: created.id };
      entry.problem = {
        message: t(
          `任务已创建，但滴答返回的${fieldNames(rejected)}与本地不一致。`,
          `Task created. These fields differ in Dida365 — ${fieldNames(rejected)}.`,
        ),
        remote: created, canRetry: true,
      };
      await this.checkpoint();
      return;
    }
    // Save the server ID before further writes, especially a possible complete.
    if (task.status === 2) entry.task = { ...created, status: 2 };
    await this.checkpoint();
    if (created.status === 0 && task.status === 2) await this.finish(entry, created);
  }

  private async push(entry: Entry, want: Task, cloud: Task) {
    let current = cloud;
    if (current.projectId !== want.projectId) {
      current = this.checkedWrite(await this.api.move(current.projectId, want.projectId, want.id));
      if (want.status === 2 && current.status === 0 && rolledForward(current, cloud)) {
        blocked(entry, t("移动期间重复任务已改期，请核对本次完成操作。", "The recurring task was rescheduled during the move. Check which occurrence to complete."), current);
        return;
      }
      const moved = merge(cloud, want, current);
      if (protectContent(entry, current, moved.conflicts)) return;
      if (moved.conflicts.length) {
        blocked(entry, t("移动期间任务已变更。", "The task changed during the move."), current, moved.conflicts);
        return;
      }
      entry.base = current;
      entry.task = want = moved.mine;
      await this.checkpoint();
    }
    const edited: Field[] = differences(current, want).filter(field => field !== "status");
    if (edited.length) {
      const saved = this.checkedWrite(await this.api.update(want));
      if (want.status === 2 && saved.status === 0 && rolledForward(saved, want)) {
        blocked(entry, t("保存期间重复任务已改期，请核对本次完成操作。", "The recurring task was rescheduled while saving. Check which occurrence to complete."), saved);
        return;
      }
      // A metadata-only POST can still return a truncated description. Do
      // not advance its baseline just because content was omitted in the POST.
      if (protectContent(entry, saved)) return;
      const rejected = differences(saved, want).filter(field => edited.includes(field) ||
        (field === "content" && shorterPrefix(want, saved, true)));
      entry.base = saved;
      if (rejected.length) {
        entry.problem = {
          message: t(
            `滴答返回的${fieldNames(rejected)}与本地不一致，请核对。`,
            `Review the fields that differ in Dida365 — ${fieldNames(rejected)}.`,
          ),
          remote: saved, canRetry: true,
        };
        return;
      }
      current = saved;
      entry.task = { ...saved, status: want.status };
      await this.checkpoint();
    }
    if (want.status === 2 && current.status === 0) await this.finish(entry, current);
    else accept(entry, current);
  }

  private async finish(entry: Entry, current: Task) {
    if (this.waitingChildren.has(entry)) {
      this.postponed.push(entry);
      return;
    }
    await this.completeConfirmed(entry, current);
  }

  private async completeConfirmed(entry: Entry, current: Task) {
    entry.sending = "complete";
    await this.checkpoint();
    await this.api.complete(current.projectId, current.id);
    const done = { ...current, status: 2 };
    accept(entry, done);
    await this.checkpoint();
    if (current.repeatFlag) {
      const next = await this.api.get(current.projectId, current.id);
      if (next && didaSelected(this.state, next.projectId) &&
          (next.status === 2 || rolledForward(next, current)) && !protectContent(entry, next)) accept(entry, next);
    }
  }
}
