import { t } from "./i18n";
import { assertEditorSaved } from "./editor-snapshot";
import type { App, TFile } from "obsidian";
import { TaskNotes } from "./notes";
import { linkedId } from "./notes-format";
import type { Entry, FileAction } from "./sync";
import type { NotePrefixOptions } from "./note-keys";

export const fileActions: Record<FileAction, string> = {
  get keep() { return t("保留原文件", "Keep the original file"); },
  get archive() { return t("移入原目录下的「已归档」", "Move to the Archived subfolder"); },
  get trash() { return t("移到 Obsidian 回收站", "Move to Obsidian trash"); },
};

// Recognize earlier archives even when the interface language has changed.
const archives = { zh: "已归档", en: "Archived" };
export const isArchiveFolder = (name: string) => name === archives.zh || name === archives.en;

type Link = { task: { id: string }; path?: string };
export type ReviewedNote = { file: TFile; path: string; before: string };

async function linkedNote(app: App, entry: Link, notes: TaskNotes, options?: NotePrefixOptions): Promise<ReviewedNote | null> {
  const { vault } = app;
  const id = entry.task.id;
  const file = await notes.locate(id, entry.path);
  if (!file) {
    if (entry.path && vault.getAbstractFileByPath(entry.path)) {
      throw new Error(t("笔记关联已改变，请先核对。", "The linked note changed. Check the link first."));
    }
    return null;
  }
  const path = file.path;
  const before = await vault.read(file);
  if (file.path !== path || vault.getFileByPath(path) !== file) {
    throw new Error(t("笔记已移动或替换，请重新核对。", "The note moved or was replaced. Review it again."));
  }
  assertEditorSaved(app, file, before);
  if (linkedId(before, options) !== id) throw new Error(t("关联 ID 不匹配，已保留文件。", "The linked IDs do not match. The file was kept."));
  return { file, path, before };
}

// A missing server task may have no cached path. Never create a note just to
// remove it, and never treat a Markdown checkbox as a whole-note binding.
export async function reviewIssueNote(app: App, entry: Entry, options?: NotePrefixOptions) {
  if (entry.checkbox || entry.noteError || entry.noteConflict ||
      !(entry.cleanup || entry.problem?.missing || entry.sending === "create") || (entry.written && entry.written.id !== entry.task.id)) {
    throw new Error(t("任务或笔记关联待核对，请先重新同步。", "Sync again to check the task and its note link."));
  }
  const note = await linkedNote(app, entry, new TaskNotes(app, options), options);
  if (!note) throw new Error(entry.cleanup
    ? t("未找到关联笔记。选择「保留原文件」即可完成清理。", "No linked note was found. Choose “Keep the original file” to finish cleanup.")
    : t("未找到关联的任务笔记。可选择「仅移除本地记录，保留笔记」。",
      "No linked task note was found. You can choose “Remove local record and keep note”."));
  return note;
}

export async function assertNoteUnchanged(app: App, { file, path, before }: ReviewedNote) {
  const { vault } = app;
  if (await vault.read(file) !== before || vault.getFileByPath(path) !== file || file.path !== path) {
    throw new Error(t("删除期间笔记被修改或移动，已保留原文件。", "The note changed or moved during deletion. The original file was kept."));
  }
  assertEditorSaved(app, file, before);
}

// Capture the exact note before sending DELETE, then check it again. A path
// alone is never sufficient, e.g. after a rename followed by file replacement.
export async function prepareRemoval(app: App, entry: Link, action: FileAction,
  options?: NotePrefixOptions, notes = new TaskNotes(app, options), reviewed?: ReviewedNote) {
  if (action === "keep") return async () => {};
  if (action !== "archive" && action !== "trash") throw new Error(t("未知的笔记处理方式。", "Unknown note action."));
  const note = await linkedNote(app, entry, notes, options);
  if (reviewed && (note?.file !== reviewed.file || note.path !== reviewed.path || note.before !== reviewed.before)) {
    throw new Error(t("确认期间笔记已修改、移动或替换，请重新核对。", "The note changed, moved or was replaced. Review it again."));
  }
  if (!note) return async () => {};
  const { vault } = app;
  const { file, path } = note;
  return async () => {
    await assertNoteUnchanged(app, note);
    if (action === "trash") {
      // This action promises recoverable vault trash. FileManager.trashFile
      // follows the global preference, which can permanently delete files.
      await vault.trash(file, false);
      return;
    }
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    if (isArchiveFolder(folder.slice(0, -1).split("/").pop() ?? "")) return;
    const archive = folder + t(archives.zh, archives.en);
    if (!vault.getFolderByPath(archive)) await vault.createFolder(archive);
    await assertNoteUnchanged(app, note);
    const stem = archive + "/" + file.basename;
    let target = stem + ".md";
    for (let i = 2; vault.getAbstractFileByPath(target); i++) target = stem + " (" + i + ").md";
    await app.fileManager.renameFile(file, target);
  };
}
