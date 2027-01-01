import type { App } from "obsidian";
import type { UploadReview } from "./dialogs";
import { checkboxPlan } from "./checkbox-sync";
import { t } from "./i18n";
import { NativeTasks } from "./native-tasks";
import { TaskNotes } from "./notes";
import { usesNoteBody } from "./notes-format";
import type { State } from "./sync";
import { dav, didaEntrySelected, didaSelected, serviceActive, syncedLists } from "./routing";
import { nativeApproved, nativeScope } from "./native-targets";
import { DIDA_ENABLED, localList } from "./features";

export class ApprovalPending extends Error {}
export class ApprovalCancelled extends ApprovalPending {}

export { nativeApproved };

// Snapshot only in memory. Comparing counts alone would miss someone replacing a
// row with a different task while the consent dialog was open.
export async function previewCheckboxes(app: App, state: State, path: string, folder: string) {
  const index = new NativeTasks(app, state);
  await index.scan(true, path, folder);
  const ignored = new Set(state.ignoredCheckboxes);
  const active = new Set(syncedLists(state, DIDA_ENABLED, () => true).map(p => p.id));
  const plan = checkboxPlan(state, index, [], state.syncMethod ? id => active.has(id) : undefined);
  const paths = new Set<string>();
  const rows = [];
  let completed = 0, fresh = 0;
  for (const task of index.tasks) {
    const source = index.source(task.id)!;
    if (source.key && ignored.has(source.key)) continue;
    paths.add(source.path);
    rows.push([source.path, source.line, source.key, task.title, task.startDate, task.status, task.parentId]);
    if (task.status) completed++;
    if (plan.canAdd && !plan.skipIds.has(task.id) &&
        (source.key ? !plan.bindings.has(source.key) : !plan.hold.has(source.path))) fresh++;
  }
  const summary = t(
    `${paths.size} 篇笔记中有 ${rows.length} 条任务，含 ${completed} 条已完成。预计新上传 ${fresh} 条。此次统计未修改笔记。`,
    `Found ${rows.length} ${rows.length === 1 ? "task" : "tasks"} in ${paths.size} ${paths.size === 1 ? "note" : "notes"} (${completed} completed). Estimated new uploads · ${fresh}. No notes changed.`);
  return { summary, signature: JSON.stringify(rows), index };
}

// Choosing property mode for future notes does not change the mode of
// existing notes. Read verified files even when the metadata cache is stale.
async function bodyScope(app: App, state: State, sources: readonly string[] = []) {
  const future = state.newNoteMode !== "property" && (sources.length > 0 || state.projects.some(p => didaSelected(state, p.id)));
  let count = 0, pending = 0;
  const notes = new TaskNotes(app, state);
  for (const entry of state.entries) {
    if (entry.checkbox || entry.cleanup || (!didaEntrySelected(state, entry) && !sources.includes(entry.task.projectId))) continue;
    const task = entry.written ?? entry.task;
    const file = await notes.locate(task.id, entry.path) ??
      (task.id !== entry.task.id ? await notes.locate(entry.task.id, entry.path) : null);
    if (file && usesNoteBody(await app.vault.read(file), state)) count++;
    // A removed file can still have a pending local description.
    if (!file && entry.noteRemoved && entry.task.content && entry.task.content !== entry.base?.content) pending++;
  }
  return future || count || pending ? { future, count, pending } : undefined;
}

export async function reviewUploads(app: App, candidate: State, confirm: (review: UploadReview) => Promise<boolean>,
  dida = true, context: "settings" | "sync" = "sync", resumeCount = 0,
  { lists, sources }: { lists?: UploadReview["lists"]; sources?: string[] } = {}) {
  const permissions = { ...candidate.uploads };
  const notes = DIDA_ENABLED && dida && !permissions.body ? await bodyScope(app, candidate, sources) : undefined;
  const targetId = candidate.nativeProject || candidate.defaultProject;
  const checkboxes = candidate.nativeEnabled && !nativeApproved(candidate) &&
    (localList(targetId) || serviceActive(candidate, targetId));
  if (!candidate.nativeEnabled) delete permissions.native;
  if (!notes && !checkboxes && !resumeCount && !lists) return { permissions };
  const review: UploadReview = { body: !!notes, notes, lists, notePrefix: candidate.notePrefix,
    when: context === "sync" ? "sync" : sources?.length ? "transfer" : candidate.interval ? "auto" : "manual" };
  const path = candidate.nativePath || "";
  if (resumeCount) review.resumeCount = resumeCount;
  let before: string | undefined;
  if (checkboxes) {
    const project = candidate.projects.find(p => p.id === (candidate.nativeProject || candidate.defaultProject));
    if (!project || (!dav(project.id) && !(DIDA_ENABLED && dida && didaSelected(candidate, project.id)))) throw new ApprovalPending(t("请重新选择原生任务的目标清单。", "Choose a destination list for checkbox tasks again."));
    const sample = await previewCheckboxes(app, candidate, path, candidate.folder);
    before = sample.signature;
    const target = DIDA_ENABLED && !dav(project.id) ? t("滴答清单 · ", "Dida365 · ") + project.name : project.name;
    review.native = { path, list: target, summary: sample.summary };
  }
  if (!await confirm(review)) throw new ApprovalCancelled(context === "settings"
    ? t("本次设置未保存，已保留原设置。", "These settings were not saved. Your previous settings are unchanged.")
    : t("本轮同步已暂停。点「立即同步」可重新确认。", "Sync paused. Choose Sync now to review again."));
  if (notes) permissions.body = true;
  if (checkboxes) {
    const verified = await previewCheckboxes(app, candidate, path, candidate.folder);
    if (before !== verified.signature) throw new ApprovalPending(t(
      "确认期间复选框任务有变化，请重新核对。", "Checkbox tasks changed during review. Check the scope again."));
    permissions.native = nativeScope(candidate);
    return { permissions, index: verified.index };
  }
  return { permissions };
}
