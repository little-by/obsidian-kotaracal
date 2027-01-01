import { t } from "./i18n";
import { fromDidaDate, localZone, toDidaDate } from "./api-dates";
import type { ChecklistItem, Project, Task } from "./model";

export type Transport = (options: {
  url: string;
  method: "GET" | "POST" | "DELETE";
  headers: Record<string, string>;
  body?: string;
  throw: false;
}) => Promise<{ status: number; text: string }>;

export class DidaApiError extends Error {
  constructor(message: string, readonly status = 0, readonly createdId?: string) {
    super(message);
  }
}

const messages: Record<number, () => string> = {
  400: () => t("请求无效，请检查清单或任务字段", "Invalid request. Check the list or task fields."),
  401: () => t("API 口令无效或已过期", "The API token is invalid or has expired."),
  403: () => t("没有操作此清单或任务的权限", "You do not have permission to change this list or task."),
  404: () => t("找不到清单或任务", "List or task not found."),
  429: () => t("请求过于频繁，请稍后重试", "Too many requests. Try again later."),
};

type Row = Record<string, unknown>;
const string = (value: unknown) => typeof value === "string" ? value : "";

function row(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new DidaApiError(t("滴答未返回预期的数据，请核对云端记录", "Unexpected data from Dida365. Check the cloud record."));
  }
  return value as Row;
}

function rows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new DidaApiError(t("滴答未返回预期的列表", "Dida365 did not return the expected list."));
  return value.map(row);
}

function identifier(value: unknown): string {
  if (typeof value !== "string" || !/^[\w-]+$/.test(value)) {
    throw new DidaApiError(t("滴答清单或任务 ID 无效", "Invalid Dida365 list or task ID."));
  }
  return value;
}

const checklist = (raw: Row) => raw.kind === "CHECKLIST" ||
  (!raw.kind && Array.isArray(raw.items) && raw.items.length > 0);

function description(raw: Row): string {
  // A checklist's desc can be empty even when content still holds an older
  // value. Only fall back to the other field when the primary one is absent.
  return string(checklist(raw) ? raw.desc ?? raw.content : raw.content ?? raw.desc);
}

// These values can be present in a list response, the individual task, or
// both. A normal sync leaves them on the server. A local-only conversion
// would remove their only usable copy, even when the tracked fields match.
const cloudDetails = [
  "reminders", "reminder", "reminderTime", "locationReminder", "locationReminders", "location",
  "attachments", "attachmentIds", "attachmentCount", "hasAttachments", "hasAttachment",
  "comments", "commentCount", "hasComments", "assignee", "assigneeId", "assignees",
];
function hasCloudDetails(raw: Row) {
  return cloudDetails.some(key => {
    const value = raw[key];
    return Array.isArray(value) ? value.length > 0 : !!value;
  });
}

function readItem(raw: Row): ChecklistItem {
  const status = Number(raw.status ?? 0);
  if (![0, 1].includes(status) || typeof raw.title !== "string") {
    throw new DidaApiError(t("滴答返回的清单项标题或状态无效", "Dida365 returned an invalid checklist item title or status."));
  }
  const item: ChecklistItem = { id: identifier(raw.id), title: raw.title, status };
  if (typeof raw.sortOrder === "number") item.sortOrder = raw.sortOrder;
  if (typeof raw.isAllDay === "boolean") item.isAllDay = raw.isAllDay;
  for (const key of ["timeZone", "startDate", "completedTime"] as const) {
    if (typeof raw[key] === "string") item[key] = raw[key];
  }
  return item;
}

function sameItems(wanted: Task, actual: Task, assignedIds = false): boolean {
  const left = wanted.items ?? [], right = actual.items ?? [];
  return left.length === right.length && left.every((item, index) => {
    const saved = right[index];
    return (item.id === saved.id || (assignedIds && item.id.startsWith("local-"))) &&
      item.title === saved.title && item.status === saved.status;
  });
}

// Dida replaces the entire array on an items update. Retain the last remote
// metadata by ID so checking one row doesn't erase its siblings' timestamps.
function writeItems(items: ChecklistItem[], previous?: Row): Row[] {
  const originals = new Map(rows(previous?.items ?? []).map(raw => [identifier(raw.id), raw]));
  const seen = new Set<string>();
  return items.map(item => {
    if (!item.title.trim() || ![0, 1].includes(item.status) || seen.has(item.id)) {
      throw new DidaApiError(t("请检查清单项的标题、状态和重复 ID", "Check checklist item titles and statuses, and look for duplicate IDs."), 400);
    }
    seen.add(item.id);
    const existing = originals.get(item.id);
    if (previous && !existing && !item.id.startsWith("local-")) {
      throw new DidaApiError(t("清单项已变更，请重新同步后再编辑", "Checklist items changed. Sync again before editing."), 409);
    }
    const raw: Row = { ...existing, title: item.title, status: item.status };
    if (!existing) {
      for (const key of ["sortOrder", "startDate", "isAllDay", "timeZone"] as const) {
        if (item[key] != null) raw[key] = item[key];
      }
    }
    if (item.status === 1 && Number(existing?.status) !== 1) {
      raw.completedTime = new Date().toISOString().slice(0, 19) + "+0000";
    } else if (item.status === 0 && Number(existing?.status) === 1) {
      raw.completedTime = null;
    }
    return raw;
  });
}

function snapshot(task: Task): Task {
  const copy = { ...task, tags: [...task.tags] };
  if (task.items) copy.items = task.items.map(item => ({ ...item }));
  return copy;
}

const sortedTags = (task: Task) => JSON.stringify([...task.tags].sort());
function acceptedFields(request: Task, result: Task): boolean {
  return request.projectId === result.projectId && request.title === result.title &&
    request.content.replace(/\r\n/g, "\n") === result.content.replace(/\r\n/g, "\n") &&
    request.priority === result.priority &&
    request.startDate === result.startDate && request.dueDate === result.dueDate &&
    request.repeatFlag === result.repeatFlag && sortedTags(request) === sortedTags(result) &&
    sameItems(request, result, true);
}

/** Keep one instance for a single sync. Project data contains only undone tasks. */
export class DidaApi {
  private readonly token: string;
  private readonly snapshots = new Map<string, { task: Task; raw: Row }>();
  private inbox = "inbox";

  constructor(token: string, private readonly transport: Transport, private readonly expectedInbox?: string) {
    this.token = token.trim().replace(/^Bearer\s+/i, "");
    if (!this.token || /\s/.test(this.token)) throw new DidaApiError(t("请先设置有效的滴答 API 口令", "Enter a valid Dida365 API token first."));
  }

  private async request(path: string, method: "GET" | "POST" | "DELETE" = "GET", body?: unknown): Promise<unknown> {
    const headers: Record<string, string> = { Authorization: "Bearer " + this.token };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await this.transport({
        url: "https://api.dida365.com/open/v1" + path,
        method, headers, body: JSON.stringify(body), throw: false,
      });
    } catch {
      // A transport exception may include its headers or response body.
      throw new DidaApiError(t("连接滴答清单失败，请检查网络", "Could not reach Dida365. Check your network connection."));
    }
    const { status, text } = response;
    if (status < 200 || status >= 300) {
      const reason = messages[status]?.() ?? t("请稍后重试", "Try again later.");
      throw new DidaApiError(t(`滴答清单 HTTP ${status}，${reason}`, `Dida365 (HTTP ${status}). ${reason}`), status);
    }
    // Local notes may be moved to trash only after a definitive deletion.
    if (method === "DELETE" && ![200, 201, 204].includes(status)) {
      throw new DidaApiError(t(
        "滴答尚未确认删除，已保留本地记录，请先重新同步",
        "Dida365 did not confirm deletion. The local record is safe. Sync again first.",
      ), status);
    }
    if (!text.trim()) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      throw new DidaApiError(t("滴答返回了无法解析的数据，请核对云端记录", "Could not read the Dida365 response. Check the cloud record."), status);
    }
  }

  private rememberInbox(id: string) {
    if (this.expectedInbox && this.expectedInbox !== "inbox" && id !== this.expectedInbox) {
      throw new DidaApiError(t("收集箱与当前库绑定的滴答账号不符。请使用原账号，或在其他库连接新账号。",
        "This vault is linked to a different Dida365 account. Use the original account or a separate vault."));
    }
    this.inbox = id;
  }

  private localProject(value: unknown): string {
    const id = identifier(value);
    if (id === this.inbox) return "inbox";
    if (!/^inbox\d+$/.test(id)) return id;
    this.rememberInbox(id);
    return "inbox";
  }

  private remoteProject(id: string) {
    return id === "inbox" ? this.inbox : identifier(id);
  }

  private decode(raw: Row, fallbackProject?: string, fromHistory = false): Task {
    const isAllDay = raw.isAllDay === true;
    const timeZone = string(raw.timeZone) || localZone();
    const task: Task = {
      id: identifier(raw.id),
      projectId: this.localProject(raw.projectId ?? fallbackProject),
      title: string(raw.title),
      content: description(raw),
      startDate: fromDidaDate(raw.startDate, isAllDay, timeZone),
      dueDate: fromDidaDate(raw.dueDate, isAllDay, timeZone),
      isAllDay, timeZone,
      priority: Number(raw.priority ?? 0),
      tags: Array.isArray(raw.tags) ? raw.tags.filter((tag): tag is string => typeof tag === "string") : [],
      repeatFlag: string(raw.repeatFlag),
      status: Number(raw.status ?? 0),
    };
    if (raw.parentId) task.parentId = identifier(raw.parentId);
    const items = rows(raw.items ?? []);
    if (items.length) task.items = items.map(readItem);
    if (typeof raw.title !== "string" || ![-1, 0, 2].includes(task.status)) {
      throw new DidaApiError(t("滴答返回的任务标题或状态无效", "Dida365 returned an invalid task title or status."));
    }
    // A recurrence may leave a completed occurrence alongside the active one.
    if (!fromHistory || this.snapshots.get(task.id)?.task.status !== 0) {
      this.snapshots.set(task.id, { raw, task: snapshot(task) });
    }
    return task;
  }

  private readProject(item: Row): Project | undefined {
    if (item.closed === true || (item.kind && string(item.kind).toUpperCase() !== "TASK")) return;
    const id = this.localProject(item.id);
    if (id === "inbox") return;
    return { id, name: string(item.name) || id, color: string(item.color) || undefined };
  }

  async projects(writable: readonly string[] = []): Promise<Project[]> {
    const result: Project[] = [{ id: "inbox", name: t("收集箱", "Inbox") }];
    for (const item of rows(await this.request("/project"))) {
      const project = this.readProject(item);
      if (!project) continue;
      if (writable.includes(project.id) && ["read", "comment"].includes(string(item.permission).toLowerCase())) {
        throw new DidaApiError(t("没有编辑此清单的权限", "You do not have permission to edit this list."), 403);
      }
      result.push(project);
    }
    return result;
  }

  createProject(name: string, color = ""): Promise<Project> {
    return this.saveProject(name.trim(), color.trim());
  }

  updateProject(before: Project, name: string, color = ""): Promise<Project> {
    return this.saveProject(name.trim(), color.trim(), before);
  }

  private async saveProject(name: string, color: string, before?: Project): Promise<Project> {
    if (!name || /[\r\n\t]/.test(name)) throw new DidaApiError(t("请输入单行清单名称", "Enter a list name on one line."), 400);
    if (color && !/^#[\da-f]{6}$/i.test(color)) throw new DidaApiError(t("清单颜色应为 #RRGGBB 格式", "Use #RRGGBB for the list color."), 400);
    if (before && identifier(before.id).startsWith("inbox")) throw new DidaApiError(t("不能编辑收集箱", "You cannot edit the Inbox."), 400);
    const previous = await this.projects(before ? [before.id] : []);
    const current = previous.find(p => p.id === before?.id);
    if (before && !current) throw new DidaApiError(t("该任务清单已不可用，请重新同步", "This list is no longer available. Sync again."), 404);

    // Three-way comparison protects edits from other clients. In particular,
    // a local rename must not reset the remote colour, sort order or view.
    const sameColor = (a?: string, b?: string) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();
    const rename = name !== before?.name && name !== current?.name;
    const recolor = color && !sameColor(color, before?.color) && !sameColor(color, current?.color);
    if ((rename && current?.name !== before?.name) ||
        (recolor && !sameColor(current?.color, before?.color))) {
      throw new DidaApiError(t("滴答中的清单已更改，请先同步后再编辑", "The list changed in Dida365. Sync before editing it."), 409);
    }
    if (current && !rename && !recolor) return current;
    if (rename && previous.some(p => p.id !== current?.id && p.name.trim().toLowerCase() === name.toLowerCase())) {
      throw new DidaApiError(t(
        "已有同名任务清单，请先同步核对或换个名称",
        "A list with this name already exists. Sync to check or choose another name.",
      ), 409);
    }
    // List edits can run outside a sync. Some servers omit the Inbox from
    // /project, so the list read alone may not have checked the saved account.
    if (this.expectedInbox && this.expectedInbox !== "inbox") await this.identifyInbox();
    const body: Row = current ? {} : { kind: "TASK", viewMode: "list" };
    if (rename) body.name = name;
    if (recolor) body.color = color;

    // Creation is not idempotent. Never reissue a POST on timeout or when
    // Dida replies with 201 and no body. Only accept a unique new list ID.
    const uncertain = () => new DidaApiError(current
      ? t("清单修改结果未确认，请先同步核对", "Could not verify the list changes. Sync to check.")
      : t("清单创建结果未确认，请先同步核对，避免重复创建", "Could not verify the new list. Sync before trying again to avoid duplicates."));
    let result: unknown;
    try {
      result = await this.request(current ? "/project/" + current.id : "/project", "POST", body);
    } catch (error) {
      if (error instanceof DidaApiError && error.status >= 400 && error.status < 500) throw error;
      throw uncertain();
    }
    try {
      const raw = result == null ? undefined : row(result);
      const id = raw?.id == null ? current?.id : identifier(raw.id);
      const matches = (p: Project) => (!id || p.id === id) &&
        (current ? p.id === current.id : !previous.some(old => old.id === p.id)) &&
        (!rename || p.name === name) && (!recolor || sameColor(p.color, color));
      if (raw?.id && string(raw.name) && (raw.color != null || !current?.color)) {
        const project = this.readProject(raw);
        if (project && matches(project)) return project;
      }
      const candidates = (await this.projects()).filter(matches);
      if (candidates.length === 1) return candidates[0];
    } catch {
      // A failed verification cannot establish whether a write took effect.
    }
    throw uncertain();
  }

  private async listTasks(projectId: string) {
    const data = row(await this.request(`/project/${identifier(projectId)}/data`));
    const tasks = rows(data.tasks);
    if (projectId === "inbox") {
      const id = (data.project && row(data.project).id) || tasks[0]?.projectId;
      if (id && id !== "inbox") this.rememberInbox(identifier(id));
      else this.rememberInbox(this.inbox);
    }
    return tasks;
  }

  // The synthetic name "inbox" is the same on every account. Resolve the
  // server's own ID on connection without importing or altering any tasks.
  async identifyInbox() {
    if (this.inbox === "inbox") await this.listTasks("inbox");
    return this.inbox;
  }

  async tasks(projectId: string): Promise<Task[]> {
    const tasks = await this.listTasks(projectId);
    return tasks.filter(raw => raw.kind !== "NOTE").map(raw => this.decode(raw, projectId));
  }

  async completed(start: Date, end: Date): Promise<Task[]> {
    if (!(start <= end)) throw new DidaApiError(t("已完成任务的查询区间无效", "Invalid date range for completed tasks."));
    const result = new Map<string, Task>();
    const stamp = (ms: number) => new Date(ms).toISOString().replace("Z", "+0000");
    const scan = async (from: number, to: number): Promise<void> => {
      const page = rows(await this.request("/task/completed", "POST", {
        startDate: stamp(from), endDate: stamp(to),
      }));
      // The API caps results at 200, with inclusive bounds and no offset.
      if (page.length >= 200) {
        if (to <= from) {
          throw new DidaApiError(t(
            "同一时刻完成的任务达到滴答查询上限",
            "Too many tasks were completed at the same instant for Dida365 to return them all.",
          ));
        }
        const mid = Math.floor((from + to) / 2);
        await scan(from, mid);
        await scan(mid + 1, to);
        return;
      }
      for (const raw of page) {
        if (raw.kind === "NOTE") continue;
        const task = this.decode({ ...raw, status: raw.status ?? 2 }, undefined, true);
        result.set(task.id, task);
      }
    };
    // Keep the outer requests bounded even when a large window has fewer
    // than 200 records. Endpoints are inclusive down to the millisecond.
    const limit = 30 * 86400000;
    const last = end.valueOf();
    for (let from = start.valueOf(); from <= last;) {
      const next = from + limit;
      const to = next < last ? next - 1 : last;
      await scan(from, to);
      from = to + 1;
    }
    return [...result.values()];
  }

  async get(projectId: string, id: string): Promise<Task | null> {
    try {
      const value = await this.request(`/project/${this.remoteProject(projectId)}/task/${identifier(id)}`);
      const raw = row(value);
      if (raw.kind === "NOTE" || raw.id !== id) throw new DidaApiError(t("滴答返回的记录与请求的任务不一致", "Dida365 returned the wrong task."));
      return this.decode(raw, projectId);
    } catch (error) {
      if (error instanceof DidaApiError && error.status === 404) return null;
      throw error;
    }
  }

  // Used exclusively before converting a list to local-only. Check the
  // original response because decode() deliberately omits cloud-only fields.
  verifyLocalCopy(task: Task): void {
    const current = this.snapshots.get(task.id);
    if (!current || current.task.projectId !== task.projectId) {
      throw new DidaApiError(t("无法核对云端任务，已停止删除。", "Could not verify the cloud task. Deletion stopped."));
    }
    const { raw } = current;
    const extraDescription = raw.content != null && raw.desc != null && raw.content !== raw.desc &&
      (checklist(raw) ? raw.content : raw.desc);
    if (hasCloudDetails(raw) || extraDescription || rows(raw.items ?? []).some(item =>
        item.startDate || item.dueDate || item.endDate || hasCloudDetails(item))) {
      throw new DidaApiError(t(
        "「" + task.title + "」含本机无法完整保留的资料，已停止删除。请在滴答核对提醒、附件、评论、指派、位置、额外描述或检查项日期。",
        "“" + task.title + "” has details this device cannot fully preserve. Deletion stopped. Check reminders, attachments, comments, assignments, locations, extra descriptions or checklist dates in Dida365."));
    }
  }

  // Deleting a parent can also remove children outside the history window.
  // Never infer that a task is a leaf just because a list query omitted them.
  verifyChildren(task: Task, allowed: ReadonlySet<string>): void {
    const snapshot = this.snapshots.get(task.id);
    const raw = snapshot?.raw;
    const reject = () => new DidaApiError(t(
      "无法确认「" + task.title + "」是否还有未保存的子任务。已停止删除，请在滴答核对。",
      "Could not rule out unsaved subtasks of “" + task.title + "”. Deletion stopped. Check Dida365."));
    if (!raw || !snapshot || snapshot.task.projectId !== task.projectId) throw reject();
    const sets = [raw.childIds, raw.children].filter(value => value !== undefined);
    if (!sets.length && (allowed.size || (raw.childCount !== 0 && raw.hasChildren !== false))) throw reject();
    if (raw.childCount !== undefined && raw.childCount !== allowed.size) throw reject();
    if (raw.hasChildren !== undefined && raw.hasChildren !== (allowed.size > 0)) throw reject();
    for (const value of sets) {
      if (!Array.isArray(value)) throw reject();
      const ids = value.map(v => identifier(typeof v === "string" ? v : row(v).id));
      if (ids.length !== allowed.size || new Set(ids).size !== ids.length || ids.some(id => !allowed.has(id))) throw reject();
    }
  }

  private payload(task: Task, previous?: { task: Task; raw: Row }): Row {
    const base = previous?.task;
    const body: Row = { projectId: this.remoteProject(task.projectId) };
    if (base) body.id = identifier(task.id);
    // Dida accepts partial updates. Do not resubmit unchanged nested items,
    // reminders, sort order, recurrence rules or timestamps rounded to minutes.
    for (const key of ["title", "priority", "repeatFlag"] as const) {
      if (task[key] !== base?.[key]) body[key] = task[key];
    }
    if ((task.parentId || "") !== (base?.parentId || "")) {
      const visited = new Set([task.id]);
      let ancestor = task.parentId;
      while (ancestor) {
        if (visited.has(ancestor)) {
          throw new DidaApiError(t("任务不能成为自己或其子任务的下级", "A task cannot be nested under itself or one of its subtasks."), 400);
        }
        if (ancestor.startsWith("local-") || ancestor.startsWith("demo-")) {
          throw new DidaApiError(t("请先同步父任务", "Sync the parent task first."), 400);
        }
        visited.add(ancestor);
        const parent = this.snapshots.get(identifier(ancestor))?.task;
        if (parent && parent.projectId !== task.projectId) {
          throw new DidaApiError(t("父子任务需要位于同一清单", "The parent task and its subtasks must be in the same list."), 400);
        }
        ancestor = parent?.parentId;
      }
      body.parentId = task.parentId || "";
    }
    const wasChecklist = !!previous && checklist(previous.raw);
    const hasItems = !!task.items?.length;
    const convert = hasItems && !wasChecklist && !base?.items?.length;
    if (convert) body.kind = "CHECKLIST";
    if (base?.content !== task.content || convert) {
      body[wasChecklist || convert ? "desc" : "content"] = task.content;
    }
    if (base ? !sameItems(task, base) : hasItems) {
      body.items = writeItems(task.items ?? [], previous?.raw);
    }
    if (JSON.stringify(base?.tags) !== JSON.stringify(task.tags)) body.tags = task.tags;
    const zoneChanged = base?.isAllDay !== task.isAllDay || base.timeZone !== task.timeZone;
    if (zoneChanged || base?.startDate !== task.startDate || base.dueDate !== task.dueDate) {
      const zone = task.timeZone || localZone();
      body.isAllDay = task.isAllDay;
      body.timeZone = zone;
      for (const key of ["startDate", "dueDate"] as const) {
        if (base ? zoneChanged || base[key] !== task[key] : task[key]) {
          body[key] = toDidaDate(task[key], task.isAllDay, zone);
        }
      }
    }
    return body;
  }

  // Some servers return an incomplete task in the POST response. A failed
  // readback must never cause another POST /task for the same draft.
  private async result(task: Task, id: string, data: unknown, previous?: Task): Promise<Task> {
    const parent = task.parentId || "";
    const oldParent = previous?.parentId || "";
    let response: Task | undefined;
    if (data) {
      try {
        const raw = row(data);
        if (raw.id === id) response = this.decode(raw, task.projectId);
      } catch {
        // The individual task endpoint below is authoritative.
      }
    }
    if (response && (response.parentId || "") === parent && acceptedFields(task, response)) return response;
    let current: Task | null;
    try {
      current = await this.get(task.projectId, id);
      if (!current) throw new DidaApiError(t("无法核实任务更新结果", "Could not verify the task update."), 404);
    } catch (error) {
      if (previous) throw error;
      if (response) return response;
      throw new DidaApiError(t(
        "滴答已分配任务 ID，但暂时无法核实内容，请重新同步",
        "Dida365 assigned a task ID, but the contents could not be verified. Sync again.",
      ), 0, id);
    }
    // The documented /task/batch update accepts Task.parentId. Some versions
    // ignore that field in a single-task POST. Only patch an unchanged parent
    // after confirming the rest of the record, never retry a creation.
    const stable = acceptedFields(task, current) || (response && response.projectId === task.projectId &&
      (response.parentId || "") === oldParent && acceptedFields(response, current));
    if (parent !== oldParent && (current.parentId || "") === oldParent &&
        current.status === 0 && stable) {
      try {
        const update = { id, projectId: this.remoteProject(task.projectId), parentId: parent };
        const batch = row(await this.request("/task/batch", "POST", { update: [update] }));
        if (batch.id2error && row(batch.id2error)[id]) return current;
        return await this.get(task.projectId, id) ?? current;
      } catch (error) {
        // Creation already succeeded; sync can retain the known ID and report
        // the parent mismatch, even if verification is temporarily unavailable.
        if (previous) throw error;
      }
    }
    return current;
  }

  async create(task: Task): Promise<Task> {
    const data = await this.request("/task", "POST", this.payload(task));
    if (!data || !row(data).id) {
      throw new DidaApiError(t(
        "滴答未返回新任务 ID，请先核对是否已创建，避免重复提交",
        "Dida365 returned no new task ID. Check for the task before trying again to avoid duplicates.",
      ));
    }
    return this.result(task, identifier(row(data).id), data);
  }

  async update(task: Task): Promise<Task> {
    if (!this.snapshots.has(task.id)) await this.get(task.projectId, task.id);
    const previous = this.snapshots.get(task.id);
    if (!previous) throw new DidaApiError(t("滴答任务不存在", "Task not found in Dida365."), 404);
    if (previous.task.projectId !== task.projectId) {
      throw new DidaApiError(t("请先移动任务到目标清单", "Move the task to the destination list first."));
    }
    const body = this.payload(task, previous);
    if (Object.keys(body).length === 2) return snapshot(previous.task);
    const data = await this.request(`/task/${identifier(task.id)}`, "POST", body);
    return this.result(task, task.id, data, previous.task);
  }

  async move(fromProjectId: string, toProjectId: string, id: string): Promise<Task> {
    return (await this.moveMany(fromProjectId, toProjectId, [id]))[0];
  }

  async moveMany(from: string, to: string, ids: string[]): Promise<Task[]> {
    if (!ids.length) return [];
    const fromProjectId = this.remoteProject(from);
    const toProjectId = this.remoteProject(to);
    if (fromProjectId === toProjectId || new Set(ids).size !== ids.length) {
      throw new DidaApiError(t("请检查移动清单和重复任务 ID", "Check the source and destination lists and look for duplicate task IDs."), 400);
    }
    const moves = ids.map(id => ({ fromProjectId, toProjectId, taskId: identifier(id) }));
    // A 201 has no body and a 200 may contain only etags. Neither confirms
    // the complete set of task records and parent IDs in the destination.
    await this.request("/task/move", "POST", moves);
    const moved: Task[] = [];
    for (const { taskId } of moves) {
      const current = await this.get(to, taskId);
      if (!current || current.projectId !== to) throw new DidaApiError(t("无法核实任务移动结果", "Could not verify the task move."), 409);
      moved.push(current);
    }
    return moved;
  }

  async complete(projectId: string, id: string): Promise<void> {
    await this.request(`/project/${this.remoteProject(projectId)}/task/${identifier(id)}/complete`, "POST");
    this.snapshots.delete(id);
  }

  async reopen(projectId: string, id: string): Promise<Task | null> {
    const patch = { id: identifier(id), projectId: this.remoteProject(projectId), status: 0 };
    const result = await this.request("/task/batch", "POST", { update: [patch] });
    if (result && row(result).id2error && row(row(result).id2error)[id]) return null;
    // A batch can return HTTP 200 even when a field was silently ignored.
    const current = await this.get(projectId, id);
    const status = this.snapshots.get(id)?.raw.status;
    return (status === 0 || status === "0") && current?.status === 0 && current.projectId === projectId ? current : null;
  }

  async remove(projectId: string, id: string): Promise<void> {
    const result = await this.request(`/project/${this.remoteProject(projectId)}/task/${identifier(id)}`, "DELETE");
    if (result != null && result !== true) {
      throw new DidaApiError(t(
        "滴答删除结果不明确，已保留本地记录，请先重新同步",
        "Could not verify deletion in Dida365. The local record is safe. Sync again first.",
      ));
    }
    this.snapshots.delete(id);
  }
}
