import type { DavClient } from "./dav-client";
import { readTodo, writeTodo } from "./dav-ical";
import { readWeb, writeWeb } from "./dav-web";
import { assertRoute, davId, type DavList } from "./routing";
import { differences, merge, same } from "./merge";
import { parentFirst, parentProblem } from "./hierarchy";
import { t } from "./i18n";
import type { Task } from "./model";
import type { Entry } from "./sync";

export interface Collection {
  url: string;
  client: Pick<DavClient, "list" | "get" | "put" | "remove">;
}
type Remote = { task: Task; href: string; etag: string; text?: string };
const file = (href: string) => new URL(href).pathname.split("/").at(-1)!;
const changed = () => new Error(t("DAV 任务已变更，请重新同步核对。", "A DAV task changed. Sync again to review."));
const uidOf = (task: Task, id = task.id) => decodeURIComponent(id.slice(task.projectId.length + 1));
const binding = (item: Remote) => ({ resource: file(item.href), etag: item.etag });
// Some file servers (including WsgiDAV) derive the validator from the path,
// a one-second timestamp and the size. Checking a box can keep all three.
const coarseTag = (list: DavList, tag: string) =>
  list.kind === "webdav" && /^"(?:[a-f0-9]{32}|\d+)-\d+-\d+"$/i.test(tag);

function decode(list: DavList, href: string, etag: string, text: string): Remote {
  const row = list.kind === "caldav" ? readTodo(text) : readWeb(text, file(href));
  if (!row) throw new Error(t("日历未返回有效的 VTODO 任务。", "The calendar did not return a VTODO task."));
  const task: Task = { ...row.task, projectId: list.id, id: davId(list.id, row.uid) };
  if (row.parentUid) task.parentId = davId(list.id, row.parentUid);
  return { task, href, etag, text };
}

// Finish a complete inventory before proposing any deletion or sending edits.
// Unchanged records reuse only an agreed base, never unsent local content.
async function inventory(list: DavList, { client }: Collection, entries: Entry[]) {
  const known = new Map<string, Entry>();
  for (const entry of entries) {
    assertRoute(entry);
    if (entry.dav && entry.base) known.set(entry.dav.resource, entry);
  }
  const remote = new Map<string, Remote>();
  for (const { href, etag } of await client.list()) {
    const cached = known.get(file(href));
    let item: Remote;
    if (cached?.dav?.etag === etag && cached.base && !coarseTag(list, etag)) {
      item = { task: cached.base, href, etag };
    } else {
      const value = await client.get(href);
      if (!value || value.etag !== etag) throw changed();
      item = decode(list, href, etag, value.text);
    }
    if (remote.has(item.task.id)) throw new Error(t("DAV 清单中有重复 UID，已停止同步。", "Duplicate UID in this DAV collection. Sync stopped."));
    remote.set(item.task.id, item);
  }
  return remote;
}

function accept(entry: Entry, item: Remote) {
  entry.task = entry.base = item.task;
  entry.dav = binding(item);
  delete entry.problem;
}

async function send(list: DavList, { client, url }: Collection, task: Task, before?: Remote) {
  const uid = uidOf(task);
  const parent = task.parentId ? uidOf(task, task.parentId) : undefined;
  const calendar = list.kind === "caldav";
  const href = before?.href ?? new URL("kotaracal-" + uid + (calendar ? ".ics" : ".json"), url).href;
  if (!before && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(uid)) throw changed();
  let previous = before?.text;
  if (before && ((calendar && previous === undefined) || coarseTag(list, before.etag))) {
    const fresh = await client.get(href);
    if (!fresh || fresh.etag !== before.etag || !same(decode(list, href, fresh.etag, fresh.text).task, before.task)) throw changed();
    previous = fresh.text;
  }
  const text = calendar ? writeTodo(task, uid, parent, previous) : writeWeb(task, uid, parent);
  // Check our own serialization before issuing a conditional PUT.
  const encoded = decode(list, href, "", text).task;
  const expected = { ...task, timeZone: encoded.timeZone };
  if (!same(expected, encoded)) throw new Error(t("无法完整保存该任务，已取消上传。", "Cannot represent all task fields. Upload canceled."));
  await client.put(href, text, before?.etag);
  const fresh = await client.get(href);
  if (!fresh) throw changed();
  const verified = decode(list, href, fresh.etag, fresh.text);
  if (!same(encoded, verified.task)) throw changed();
  return verified;
}

export async function syncDav(list: DavList, connection: Collection, all: Entry[], save: () => Promise<void>) {
  if (!list.enabled) return;
  const entries = all.filter(e => e.task.projectId === list.id);
  const remote = await inventory(list, connection, entries);
  const existing = new Set(entries.map(e => e.task.id));
  if (existing.size !== entries.length) throw changed();
  for (const item of remote.values()) {
    if (existing.has(item.task.id)) continue;
    const entry = { task: item.task, base: item.task, dav: binding(item) };
    entries.push(entry);
    all.push(entry);
  }
  const tasks = new Map([...remote].map(([id, item]) => [id, item.task]));
  for (const entry of parentFirst(entries)) {
    if (entry.cleanup || entry.noteError || entry.checkbox?.paused || entry.checkbox?.missing) continue;
    const current = remote.get(entry.task.id);
    if (!current && entry.base) {
      entry.problem = { missing: true, message: t("DAV 清单中找不到该任务，已保留本地内容。", "Task missing from the DAV list. Local data was kept.") };
      continue;
    }
    let next = entry.task;
    if (current) {
      if ((!entry.base || entry.problem?.ambiguousCreate) && !same(next, current.task)) {
        // A previous create may have succeeded just before the connection
        // dropped. Keep both versions and never repeat it under another UID.
        entry.base = current.task;
        entry.problem = { remote: current.task, ambiguousCreate: true, fields: differences(next, current.task),
          message: t("服务器已有同一标识的任务，请选择要保留的版本。", "A task with this ID already exists. Choose a version.") };
        continue;
      }
      if (entry.problem?.remote && entry.problem.fields && same(current.task, entry.problem.remote)) continue;
      const result = merge(entry.base ?? next, next, current.task);
      if (result.conflicts.length) {
        entry.problem = { message: t("本地和 DAV 同时修改了相同字段。", "The same fields changed locally and on DAV."),
          fields: result.conflicts, remote: current.task };
        continue;
      }
      next = result.mine;
      if (same(next, current.task)) {
        accept(entry, current);
        continue;
      }
    }
    const issue = parentProblem(next, tasks);
    if (issue && (!current || current.task.parentId !== next.parentId)) {
      entry.problem = { message: issue, canRetry: true };
      continue;
    }
    const verified = await send(list, connection, next, current);
    accept(entry, verified);
    tasks.set(verified.task.id, verified.task);
    await save();
  }
  const priorSync = list.lastSync;
  list.lastSync = new Date().toISOString();
  delete list.error;
  try { await save(); }
  catch (error) { list.lastSync = priorSync; throw error; }
}

// Capture a fresh, checked deletion plan. The caller deletes leaves first and
// checkpoints each result before touching the next task or its local note.
export async function prepareDavDeletion(list: DavList, connection: Collection, members: Entry[]) {
  const remote = await inventory(list, connection, []);
  const ids = new Set(members.map(e => e.task.id));
  for (const { task } of remote.values()) {
    if (task.parentId && ids.has(task.parentId) && !ids.has(task.id)) throw changed();
  }
  for (const entry of members) {
    assertRoute(entry);
    const item = remote.get(entry.task.id);
    if (entry.task.projectId !== list.id || (entry.base ? !item || !same(item.task, entry.task)
        || item.etag !== entry.dav?.etag || file(item.href) !== entry.dav.resource : item)) throw changed();
  }
  return async (entry: Entry) => {
    const item = remote.get(entry.task.id);
    if (!item || !ids.has(entry.task.id)) throw changed();
    if (coarseTag(list, item.etag)) {
      const fresh = await connection.client.get(item.href);
      if (!fresh || fresh.etag !== item.etag || fresh.text !== item.text) throw changed();
    }
    await connection.client.remove(item.href, item.etag);
    if (await connection.client.get(item.href)) throw changed();
  };
}
