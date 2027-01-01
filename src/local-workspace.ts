import { LOCAL_INBOX, localList } from "./features";
import { loadDefaults, rememberedDefaults } from "./default-lists";
import { loadNativeTargets, rememberedNativeTargets } from "./native-targets";
import { t } from "./i18n";
import { assertRoute, dav, didaList, withDav } from "./routing";
import { emptyState, type Entry, type State } from "./sync";
import { DEFAULT_NOTE_PREFIX, validateNotePrefix } from "./note-keys";

// Keep the original account's on-disk shape intact. In particular a previous
// build must not see new offline tasks in its upload queue after a downgrade.
// DAV entries are shared. The running plugin gets no inactive entries, pending
// changes, account-specific approvals or credential IDs.
type Profile = Pick<State, "entries" | "projects" | "folder" | "defaultProject" |
  "syncMethod" | "defaultProjects" | "nativeTargets" | "nativeEnabled" | "nativePath" | "nativeProject" | "uploads" | "interval" | "didaInbox"> & { exclusiveSync?: boolean };
type Cache = State & { local?: Profile };

// 0.10.0 did not save its version. Only recognise a signature of the shipped
// build. 0.9.0 also used kotaracal-* and the same DAV profile format.
export function fromPrefixRelease(cache?: Cache | null) {
  if (!cache) return false;
  if (cache.pluginVersion !== undefined) return cache.pluginVersion === "0.10.0" || cache.pluginVersion === "0.10.00";
  if (!cache.local || cache.notePrefix !== undefined) return false;
  return !!cache.local.didaInbox || cache.local.syncMethod === "dida" ||
    (cache.nativeProject === "inbox" && ["滴答任务", "Dida Tasks"].includes(cache.folder));
}

// Only accept the expected root shape. Source IDs and list membership are
// checked separately by localWorkspace before any data is written.
export function isWorkspaceCache(value: unknown): value is Cache {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return Array.isArray(record.entries) && Array.isArray(record.projects) &&
    [record.didaProjectIds, record.didaDetachedIds].every(ids => ids === undefined ||
      (Array.isArray(ids) && ids.every(id => typeof id === "string" && didaList(id)))) &&
    (record.newListPreference === undefined || ["local", "follow", "ask"].some(mode => mode === record.newListPreference)) &&
    (record.language == null || ["auto", "en", "zh"].some(lang => record.language === lang)) &&
    (record.pluginVersion == null || typeof record.pluginVersion === "string") &&
    (record.notePrefix == null || typeof record.notePrefix === "string") &&
    (record.notePrefixHistory == null || (Array.isArray(record.notePrefixHistory) &&
      record.notePrefixHistory.every(prefix => typeof prefix === "string"))) &&
    (record.secretId == null || typeof record.secretId === "string");
}

function invalid(): never {
  throw new Error(t("任务缓存中的清单来源异常，未覆盖原有数据。", "Inconsistent list sources in the cache. Your data was left unchanged."));
}

export function localWorkspace(stored?: Cache | null, supportDida = false) {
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
  const nativeProject = profile.nativeProject || (profile.nativeEnabled ? profile.defaultProject : "");
  const nativeList = lists.find(l => l.id === nativeProject);
  const state: State = {
    ...defaults,
    ccfEnabled: original.ccfEnabled === true, ccf: original.ccf,
    language: original.language, newNoteMode: original.newNoteMode ?? defaults.newNoteMode,
    newListPreference: original.newListPreference,
    onDelete: original.onDelete ?? defaults.onDelete, autoLinkNotes: original.autoLinkNotes !== false,
    continuous: original.continuous, levels: original.levels, theme: original.theme,
    background: original.background, backgroundOpacity: original.backgroundOpacity,
    entries, projects, davLists: lists, interval: profile.interval ?? defaults.interval,
    folder: !saved && ["滴答任务", "Dida Tasks"].includes(profile.folder) ? "KotaraCal" : profile.folder ?? "KotaraCal",
    defaultProject: projects.some(p => p.id === profile.defaultProject) ? profile.defaultProject : LOCAL_INBOX,
    nativePath: saved || nativeList ? profile.nativePath ?? "" : "", nativeProject: nativeList?.id ?? "",
    nativeEnabled: !!nativeList && !!profile.nativeEnabled,
    uploads: nativeList && profile.uploads?.native ? { native: profile.uploads.native } : undefined,
    // Existing disabled bindings must not be imported as new DAV tasks.
    ignoredCheckboxes: [...(original.ignoredCheckboxes ?? []), ...reserved],
  };
  const startIgnored = state.ignoredCheckboxes!.length;
  // Older offline builds kept a *separate*, inactive account in the root
  // object. Its credential and approvals alone must never turn on sync.
  // Only the marker written in the local profile by an explicit connection
  // makes that account part of the running workspace.
  const active = supportDida && !!saved?.didaInbox;
  if (supportDida) state.historyDays = original.historyDays ?? defaults.historyDays;
  if (active) {
    dormant.forEach(assertRoute);
    const { local, ...account } = stored!;
    Object.assign(state, account, {
      didaInbox: saved.didaInbox,
      projects: withDav([...projects.filter(p => localList(p.id)), ...account.projects.filter(p => didaList(p.id))], lists),
      entries: [...entries, ...dormant],
      ignoredCheckboxes: [...(original.ignoredCheckboxes ?? [])],
    });
    if (state.entries.some(e => state.didaDetachedIds?.includes(e.task.projectId) ||
        (e.base && state.didaDetachedIds?.includes(e.base.projectId)))) invalid();
  }
  // Older builds stored a settings panel, not consent to prefer one service
  // over another. Never guess between multiple previously active services.
  const method = profile.syncMethod;
  const services = new Set<NonNullable<State["syncMethod"]>>(lists.filter(l => l.enabled).map(l => l.kind));
  if (active && original.secretId && original.didaProjectIds?.length !== 0) services.add("dida");
  const chooseService = !saved?.exclusiveSync && services.size > 1;
  state.syncMethod = "local";
  if (method !== "local" && !chooseService) {
    if (!saved?.exclusiveSync && services.size === 1) state.syncMethod = [...services][0];
    else if (method === "caldav" || method === "webdav" || (supportDida && saved && method === "dida")) state.syncMethod = method;
  }
  state.syncDefaultPrompted = original.syncDefaultPrompted === true;
  loadNativeTargets(state, saved?.nativeTargets, active);
  loadDefaults(state, saved?.defaultProjects);
  // Prefixes belong to the vault, independently of the active account.
  state.pluginVersion = original.pluginVersion;
  state.notePrefix = validateNotePrefix(original.notePrefix ?? DEFAULT_NOTE_PREFIX);
  state.notePrefixHistory = original.notePrefixHistory?.map(validateNotePrefix);
  function resume() {
    dormant.forEach(assertRoute);
    const keys = new Set(reserved);
    return {
      entries: [...state.entries, ...dormant],
      projects: [...state.projects.filter(p => !didaList(p.id)), ...original.projects.filter(p => didaList(p.id))],
      didaProjectIds: original.didaProjectIds,
      didaDetachedIds: original.didaDetachedIds,
      ignoredCheckboxes: state.ignoredCheckboxes?.filter(key => !keys.has(key) || original.ignoredCheckboxes?.includes(key)),
    };
  }
  function cache(value = state): Cache {
    const { entries, projects, folder, defaultProject, syncMethod, nativeEnabled, nativePath, nativeProject,
      uploads, interval, language, newNoteMode, onDelete, autoLinkNotes, continuous, levels,
      theme, background, backgroundOpacity, davLists } = value;
    const local = {
      entries: entries.filter(e => localList(e.task.projectId)), projects: projects.filter(p => localList(p.id)),
      defaultProjects: rememberedDefaults(value),
      nativeTargets: rememberedNativeTargets(value),
      folder, defaultProject, syncMethod, exclusiveSync: true, nativeEnabled, nativePath, nativeProject, uploads, interval,
    };
    if (supportDida && value.didaInbox) {
      // Preserve the required empty offline inbox for older plugin builds.
      if (value.localInboxHidden && !local.projects.some(p => p.id === LOCAL_INBOX)) {
        local.projects.unshift({ id: LOCAL_INBOX, name: t("本地收件箱", "Local inbox") });
      }
      // Keep local lists outside the Dida365 upload queue on disk, too.
      const { didaInbox, defaultProjects, nativeTargets, ...account } = value;
      return {
        ...account, entries: entries.filter(e => !localList(e.task.projectId)),
        projects: projects.filter(p => !localList(p.id)), local: { ...local, didaInbox },
      };
    }
    if (entries.some(e => !localList(e.task.projectId) && !dav(e.task.projectId))) invalid();
    const added = value.ignoredCheckboxes?.slice(startIgnored) ?? [];
    return {
      ...original, language, newNoteMode, newListPreference: value.newListPreference,
      syncDefaultPrompted: value.syncDefaultPrompted,
      ccfEnabled: value.ccfEnabled, ccf: value.ccf,
      onDelete, autoLinkNotes, continuous, levels, theme, background, backgroundOpacity,
      pluginVersion: value.pluginVersion, notePrefix: value.notePrefix, notePrefixHistory: value.notePrefixHistory,
      davLists, entries: [...dormant, ...entries.filter(e => dav(e.task.projectId))],
      projects: [...original.projects.filter(p => !dav(p.id)), ...projects.filter(p => dav(p.id))],
      ignoredCheckboxes: added.length ? [...(original.ignoredCheckboxes ?? []), ...added] : original.ignoredCheckboxes,
      historyDays: supportDida ? value.historyDays : original.historyDays, local,
    };
  }
  return { state, cache, dormant: active ? [] : dormant, resume, chooseService };
}

export function preservedEntries(data?: Cache | null): Entry[] {
  return data?.local?.entries ?? [];
}
