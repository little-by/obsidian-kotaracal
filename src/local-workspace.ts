import { LOCAL_INBOX, localList } from "./features";
import { t } from "./i18n";
import { assertRoute, dav, withDav } from "./routing";
import { emptyState, type Entry, type State } from "./sync";

// Keep the original account's on-disk shape intact. In particular a previous
// build must not see new offline tasks in its upload queue after a downgrade.
// DAV entries are shared. The running plugin gets no inactive entries, pending
// changes, account-specific approvals or credential IDs.
type Profile = Pick<State, "entries" | "projects" | "folder" | "defaultProject" |
  "syncMethod" | "nativeEnabled" | "nativePath" | "nativeProject" | "uploads" | "interval">;
type Cache = State & { local?: Profile };

function invalid(): never {
  throw new Error(t("任务缓存中的清单来源异常，未覆盖原有数据。", "Inconsistent list sources in the cache. Your data was left unchanged."));
}

export function localWorkspace(stored?: Cache | null) {
  const defaults = emptyState();
  const original: State = stored ?? {
    ...defaults, projects: [{ id: "inbox", name: t("收集箱", "Inbox") }], defaultProject: "inbox",
  };
  const lists = original.davLists ?? [];
  const saved = stored?.local;
  if (saved !== undefined && (!saved || !Array.isArray(saved.entries) || !Array.isArray(saved.projects))) invalid();
  const legacy = original.entries.filter(e => !dav(e.task.projectId));
  // Before local lists existed, a never-connected vault stored offline drafts
  // in the synthetic inbox. Don't migrate even one draft from a used account.
  const offline = !saved && !original.secretId && !original.lastSync && !original.historyScan &&
    original.projects.every(p => dav(p.id) || p.id === "inbox") &&
    legacy.every(e => e.task.projectId === "inbox" && e.task.id.startsWith("local-") &&
      !e.base && !e.checkbox && !e.dav && !e.sending && !e.verifyCreate && !e.problem && !e.cleanup);
  const dormant = offline ? [] : legacy;
  const migrated = offline ? legacy.map(e => ({
    ...e, task: { ...e.task, projectId: LOCAL_INBOX },
    written: e.written && { ...e.written, projectId: LOCAL_INBOX },
  })) : [];
  const localEntries = saved?.entries ?? migrated;
  const localProjects = saved?.projects ?? [{ id: LOCAL_INBOX, name: "" }];
  if (!localProjects.some(p => p.id === LOCAL_INBOX) || localProjects.some(p => !localList(p.id)) ||
      localEntries.some(e => !localList(e.task.projectId))) invalid();
  const projects = withDav(localProjects.map(p => p.id === LOCAL_INBOX
    ? { ...p, name: t("本地收件箱", "Local inbox") } : p), lists);
  const entries = [...localEntries, ...original.entries.filter(e => dav(e.task.projectId))];
  entries.forEach(assertRoute);
  // A copied or partially edited cache must never let active rows claim an
  // inactive note by its current or provisional ID, or reuse its checkbox.
  const protectedIds = new Set(dormant.flatMap(e => [e.task.id, e.written?.id]).filter(Boolean));
  const reserved = dormant.flatMap(e => e.checkbox ? [e.checkbox.key] : []);
  const protectedKeys = new Set(reserved);
  if (entries.some(e => protectedIds.has(e.task.id) || (e.written && protectedIds.has(e.written.id)) ||
      (e.checkbox && protectedKeys.has(e.checkbox.key)))) invalid();
  const profile = saved ?? original;
  const nativeProject = profile.nativeProject || profile.defaultProject;
  const nativeList = lists.find(l => l.id === nativeProject);
  const state: State = {
    ...defaults,
    language: original.language, newNoteMode: original.newNoteMode ?? defaults.newNoteMode,
    onDelete: original.onDelete ?? defaults.onDelete, autoLinkNotes: original.autoLinkNotes !== false,
    continuous: original.continuous, levels: original.levels, theme: original.theme,
    background: original.background, backgroundOpacity: original.backgroundOpacity,
    entries, projects, davLists: lists, interval: profile.interval ?? defaults.interval,
    folder: !saved && ["滴答任务", "Dida Tasks"].includes(profile.folder) ? "KotaraCal" : profile.folder ?? "KotaraCal",
    defaultProject: projects.some(p => p.id === profile.defaultProject) ? profile.defaultProject : LOCAL_INBOX,
    syncMethod: profile.syncMethod === "caldav" ? "caldav" : "webdav",
    nativePath: saved || nativeList ? profile.nativePath ?? "" : "", nativeProject: nativeList?.id ?? "",
    nativeEnabled: !!nativeList && !!profile.nativeEnabled,
    uploads: nativeList && profile.uploads?.native ? { native: profile.uploads.native } : undefined,
    // Existing disabled bindings must not be imported as new DAV tasks.
    ignoredCheckboxes: [...(original.ignoredCheckboxes ?? []), ...reserved],
  };
  const startIgnored = state.ignoredCheckboxes!.length;
  function cache(): Cache {
    const { entries, projects, folder, defaultProject, syncMethod, nativeEnabled, nativePath, nativeProject,
      uploads, interval, language, newNoteMode, onDelete, autoLinkNotes, continuous, levels,
      theme, background, backgroundOpacity, davLists } = state;
    if (entries.some(e => !localList(e.task.projectId) && !dav(e.task.projectId))) invalid();
    const added = state.ignoredCheckboxes?.slice(startIgnored) ?? [];
    return {
      ...original, language, newNoteMode, onDelete, autoLinkNotes, continuous, levels, theme, background, backgroundOpacity,
      davLists, entries: [...dormant, ...entries.filter(e => dav(e.task.projectId))],
      projects: [...original.projects.filter(p => !dav(p.id)), ...projects.filter(p => dav(p.id))],
      ignoredCheckboxes: added.length ? [...(original.ignoredCheckboxes ?? []), ...added] : original.ignoredCheckboxes,
      local: {
        entries: entries.filter(e => localList(e.task.projectId)), projects: projects.filter(p => localList(p.id)),
        folder, defaultProject, syncMethod, nativeEnabled, nativePath, nativeProject, uploads, interval,
      },
    };
  }
  return { state, cache, dormant };
}

export function preservedEntries(data?: Cache | null): Entry[] {
  return data?.local?.entries ?? [];
}
