import type { DidaApi } from "./api";
import { parentFirst } from "./hierarchy";
import { t } from "./i18n";
import { same } from "./merge";
import type { Task } from "./model";
import { historyDays, message, type State } from "./sync";
import { unlinkEntries } from "./unlink-list";

type LocalOnlyApi = Pick<DidaApi, "identifyInbox" | "projects" | "tasks" | "completed" | "get" | "remove" | "verifyChildren" | "verifyLocalCopy">;

const changed = () => new Error(t("任务或清单有变化。请先同步，再重新核对。", "Tasks or lists changed. Sync and review again."));

// There is deliberately no persistent deletion queue. After a restart or
// uncertain response, the user keeps the local copies and checks Dida365.
export async function convertToLocalOnly(state: State, id: string, api: LocalOnlyApi,
  saveLocal: () => Promise<void>, stopped: () => boolean): Promise<number> {
  const members = unlinkEntries(state, id);
  const source = state.projects.find(p => p.id === id)!;
  if (!members.length || members.some(e => !e.base || e.task.id.startsWith("local-") ||
      e.base.projectId !== id || !same(e.base, e.task))) throw changed();
  const tasks = structuredClone(parentFirst(members).reverse().map(e => e.task));
  const byId = new Map(tasks.map(task => [task.id, task]));
  const children = new Map<string, Set<string>>();
  for (const task of tasks) {
    if (!task.parentId) continue;
    const ids = children.get(task.parentId) ?? new Set<string>();
    ids.add(task.id);
    children.set(task.parentId, ids);
  }
  function checkActive() {
    if (stopped()) throw new Error(t("连接已中断。", "Connection interrupted."));
  }
  async function checkTask(task: Task, ids: ReadonlySet<string>) {
    checkActive();
    const fresh = await api.get(id, task.id);
    if (!fresh || fresh.projectId !== id || !same(task, fresh)) throw changed();
    api.verifyLocalCopy(fresh);
    api.verifyChildren(fresh, ids);
  }

  checkActive();
  const inbox = await api.identifyInbox();
  if (state.didaInbox !== "inbox" && inbox !== state.didaInbox) throw changed();
  const projects = (await api.projects([id])).filter(p => p.id === id);
  if (projects.length !== 1 || projects[0].name !== source.name) throw changed();
  const active = await api.tasks(id);
  const seen = new Set<string>();
  for (const task of active) {
    const local = byId.get(task.id);
    if (!local || seen.has(task.id) || !same(local, task)) throw changed();
    api.verifyLocalCopy(task);
    seen.add(task.id);
  }
  const now = new Date();
  const done = await api.completed(new Date(+now - historyDays(state.historyDays) * 86400000), now);
  for (const task of done) {
    if (task.projectId !== id || seen.has(task.id)) continue;
    if (byId.has(task.id)) api.verifyLocalCopy(task);
    if (task.parentId && byId.has(task.parentId) && !byId.has(task.id)) throw changed();
  }
  const none = new Set<string>();
  for (const task of tasks) {
    if (!task.status && !seen.has(task.id)) throw changed();
    await checkTask(task, children.get(task.id) ?? none);
  }
  checkActive();
  await saveLocal();

  let verified = 0;
  try {
    for (const task of tasks) {
      // Descendants are removed first. Recheck the current task, including
      // its children, immediately before issuing a single task DELETE.
      await checkTask(task, none);
      checkActive();
      await api.remove(id, task.id);
      if (await api.get(id, task.id)) throw new Error(t("滴答中仍能找到该任务。", "The task still exists in Dida365."));
      verified++;
    }
  } catch (error) {
    throw new Error(t(
      "本机已保留全部任务。滴答已确认删除 " + verified + "/" + tasks.length + " 项。已停止，不会自动重试，请到滴答核对剩余任务。",
      "All tasks are saved locally. Dida365 deletions verified: " + verified + "/" + tasks.length +
      ". No automatic retries. Check the remaining tasks in Dida365. ") + message(error));
  }
  return verified;
}
