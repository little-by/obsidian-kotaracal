import { LOCAL_INBOX, localList } from "./features";
import { t } from "./i18n";
import { dav, didaList, serviceActive, workspaceLists } from "./routing";
import type { State, SyncMethod } from "./sync";

export function methodLabel(method: SyncMethod) {
  switch (method) {
    case "local": return t("本地使用", "Local use");
    case "dida": return t("滴答清单", "Dida365");
    case "caldav": return "CalDAV";
    case "webdav": return "WebDAV";
  }
}

// Local lists are an explicit opt-out even while a cloud service is selected.
export function allowedDefault(state: State, id: string) {
  return localList(id) || serviceActive(state, id);
}

// The live default remains authoritative for the current method, including
// changes from creating, merging, transferring or detaching lists. An interim
// local destination before the first connection isn't a choice to skip sync.
export function rememberedDefaults(state: State) {
  const choices = { ...state.defaultProjects };
  const { syncMethod: method, defaultProject: id } = state;
  if (method && allowedDefault(state, id) &&
      (method === "local" || !localList(id) || state.syncDefaultPrompted)) choices[method] = id;
  return choices;
}

function setDestination(state: State, id: string) {
  // Some older checkbox subscriptions implicitly used the previous default.
  if (state.nativeEnabled && !state.nativeProject) state.nativeProject = state.defaultProject;
  state.defaultProject = id;
}

function showInbox(state: State) {
  // Hiding an empty inbox in the cloud view shouldn't remove the local
  // destination. Keep the preference so we can hide it again on return.
  const visible = state.syncMethod === "local" || state.defaultProject === LOCAL_INBOX ||
    !state.localInboxHidden || state.entries.some(e =>
      e.task.projectId === LOCAL_INBOX || e.migratingFrom === LOCAL_INBOX);
  if (visible && !state.projects.some(p => p.id === LOCAL_INBOX)) {
    state.projects = [{ id: LOCAL_INBOX, name: t("本地收件箱", "Local inbox") }, ...state.projects];
  } else if (!visible) {
    state.projects = state.projects.filter(p => p.id !== LOCAL_INBOX);
  }
}

function restore(state: State) {
  const method = state.syncMethod!;
  const choices = state.defaultProjects!;
  const saved = choices[method];
  const available = (id: string) => id === LOCAL_INBOX || workspaceLists(state).some(p => p.id === id);
  // Paused and disconnected lists remain valid destinations. Never redirect
  // edits to an arbitrary shared list just because it is currently online.
  const valid = saved && allowedDefault(state, saved) && available(saved);
  const local = choices.local;
  const fallback = method !== "local" && local && localList(local) && available(local) ? local : LOCAL_INBOX;
  if (!valid) delete choices[method];
  setDestination(state, valid ? saved : fallback);
  state.syncDefaultPrompted = method !== "local" && !!valid;
  showInbox(state);
  return !!saved && !valid;
}

export function switchDefault(previous: State, next: State) {
  next.defaultProjects = rememberedDefaults(previous);
  return restore(next);
}

export function loadDefaults(state: State, saved: State["defaultProjects"]) {
  const choices: NonNullable<State["defaultProjects"]> = {};
  for (const method of ["local", "dida", "caldav", "webdav"] as const) {
    const id = saved?.[method];
    if (typeof id === "string" && id) choices[method] = id;
  }
  state.defaultProjects = choices;
  const id = state.defaultProject;
  // Older vaults kept one global default. Recover it under its actual
  // provider, even if the vault was switched to local during migration.
  if (!allowedDefault(state, id)) {
    const owner = didaList(id) ? "dida" : dav(id) ? state.davLists?.find(l => l.id === id)?.kind : undefined;
    if (owner) choices[owner] ??= id;
    restore(state);
  } else {
    showInbox(state);
  }
}
