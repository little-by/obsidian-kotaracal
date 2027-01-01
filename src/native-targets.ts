import { DIDA_ENABLED } from "./features";
import { dav, didaList, serviceActive } from "./routing";
import type { NativeTargets, State } from "./sync";

export function nativeScope(state: State) {
  return JSON.stringify([state.nativePath, state.folder, state.nativeProject || state.defaultProject]);
}

export function nativeApproved(state: State) {
  const target = state.nativeProject || state.defaultProject;
  return !!state.nativeEnabled && !!state.nativePath && serviceActive(state, target) &&
    (dav(target) || (DIDA_ENABLED && didaList(target))) && state.uploads?.native === nativeScope(state);
}

// The live settings are authoritative. Keep inactive destinations separate
// from the active grant so no other service can claim it during sync.
export function rememberedNativeTargets(state: State): NativeTargets {
  const targets = { ...state.nativeTargets };
  const method = state.syncMethod;
  if (method && method !== "local") {
    const project = state.nativeProject || (state.nativeEnabled ? state.defaultProject : "");
    if (serviceActive(state, project)) {
      targets[method] = { project, enabled: !!state.nativeEnabled,
        approval: state.nativeEnabled ? state.uploads?.native : undefined };
    } else delete targets[method];
  }
  return targets;
}

function restore(state: State, targets: NativeTargets) {
  state.nativeTargets = targets;
  const method = state.syncMethod;
  const saved = method && method !== "local" ? targets[method] : undefined;
  state.nativeProject = saved?.project ?? "";
  // The scan path and excluded notes folder are shared. Never carry consent
  // over to a different scope, even if the list has the same display name.
  state.nativeEnabled = !!saved?.enabled && !!state.nativePath &&
    serviceActive(state, saved.project) && saved.approval === nativeScope(state);
  if (state.uploads || state.nativeEnabled) {
    state.uploads = { ...state.uploads };
    if (state.nativeEnabled) state.uploads.native = saved?.approval;
    else delete state.uploads.native;
  }
  return !!saved?.enabled && !state.nativeEnabled;
}

export function switchNativeTarget(previous: State, next: State) {
  return restore(next, rememberedNativeTargets(previous));
}

export function loadNativeTargets(state: State, saved: NativeTargets | undefined, activeDida: boolean) {
  const targets: NativeTargets = {};
  for (const method of ["dida", "caldav", "webdav"] as const) {
    const choice = saved?.[method];
    if ((method === "dida" && !activeDida) || !choice || typeof choice.project !== "string" ||
        !serviceActive({ ...state, syncMethod: method }, choice.project)) continue;
    targets[method] = { project: choice.project, enabled: choice.enabled === true,
      approval: typeof choice.approval === "string" ? choice.approval : undefined };
  }
  if (!saved) {
    // Migrate the old single target under its owner, even when starting in
    // local mode. Resolve implicit destinations before switching defaults.
    const project = state.nativeProject || (state.nativeEnabled ? state.defaultProject : "");
    const owner = didaList(project) && activeDida ? "dida" : state.davLists?.find(l => l.id === project)?.kind;
    if (owner) targets[owner] = { project, enabled: !!state.nativeEnabled, approval: state.uploads?.native };
  }
  restore(state, targets);
}
