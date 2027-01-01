import { localList } from "./features";
import { t } from "./i18n";
import type { Project } from "./model";
import { dav, didaList, didaSelected } from "./routing";
import type { State, SyncMethod } from "./sync";

interface Destination {
  method: SyncMethod;
  project?: Project;
  create?: boolean;
  error?: string;
}

const namedCcf = (name: string) => name.trim().toLowerCase() === "ccf";

// Resolve a dedicated list before confirmation. A paused, detached or
// ambiguous match must not turn into permission to create a second list.
export function ccfDestination(state: State, didaConnected: boolean, davConnected: (id: string) => boolean): Destination {
  const method = state.syncMethod ?? "local";
  const fail = (zh: string, en: string): Destination => ({ method, error: t(zh, en) });
  if (method === "local") {
    const lists = state.projects.filter(p => localList(p.id) && p.name === "CCF");
    if (lists.length > 1) return fail("有多个名为 CCF 的本地清单，请先将其他清单改名。",
      "Multiple local lists are named CCF. Rename the others first.");
    return lists.length ? { method, project: lists[0] } : { method, create: true };
  }
  if (method === "dida") {
    if (!didaConnected) return fail("请先在「连接与同步」中连接滴答清单。", "Connect Dida365 in Connections and sync first.");
    const lists = state.projects.filter(p => didaList(p.id) && namedCcf(p.name));
    if (lists.length > 1) return fail("滴答中有多个名为 CCF 的清单，请将其他清单改名后重新同步。",
      "Multiple Dida365 lists are named CCF. Rename the others and sync again.");
    const project = lists[0];
    if (!project) return { method, create: true };
    if (state.didaDetachedIds?.includes(project.id)) return fail("请先在「清单管理」中重新导入滴答的 CCF 清单。",
      "Import the Dida365 CCF list again in Manage lists first.");
    if (!didaSelected(state, project.id)) return fail("请先在「清单管理」中恢复滴答 CCF 清单的同步。",
      "Resume sync for the Dida365 CCF list in Manage lists first.");
    return { method, project };
  }

  // DAV project labels include a service suffix. Only the connection's raw
  // name identifies the list, and only an existing collection can be used.
  const label = method === "caldav" ? "CalDAV" : "WebDAV";
  const lists = state.davLists?.filter(l => l.kind === method && namedCcf(l.name)) ?? [];
  if (lists.length > 1) return fail(label + " 中有多个名为 CCF 的连接，请先确认只保留一个同名连接。",
    "Multiple " + label + " connections are named CCF. Give the dedicated connection a unique CCF name first.");
  const list = lists[0];
  const project = list && dav(list.id) && state.projects.find(p => p.id === list.id);
  if (!project) return method === "caldav"
    ? fail("请在 CalDAV「添加清单」中连接已有的专用日历，名称填 CCF。该日历须支持 VTODO 任务。",
      "In CalDAV, choose Add list and connect an existing dedicated VTODO calendar named CCF.")
    : fail("请在 WebDAV「添加清单」中连接已有的专用文件夹，名称填 CCF。",
      "In WebDAV, choose Add list and connect an existing dedicated folder named CCF.");
  if (!davConnected(list.id)) return fail("请先重新连接 " + label + " 的 CCF 清单。",
    "Reconnect the " + label + " CCF list first.");
  if (!list.enabled) return fail("请先恢复 " + label + " 的 CCF 清单同步。",
    "Resume sync for the " + label + " CCF list first.");
  return { method, project };
}
