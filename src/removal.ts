import { t } from "./i18n";
import { assertEditorSaved } from "./editor-snapshot";
import type { App } from "obsidian";
import { TaskNotes } from "./notes";
import { linkedId } from "./notes-format";
import type { FileAction } from "./sync";
import type { NotePrefixOptions } from "./note-keys";

export const fileActions: Record<FileAction, string> = {
  get keep() { return t("保留原文件", "Keep the original file"); },
  get archive() { return t("移入原目录下的「已归档」", "Move to the Archived subfolder"); },
  get trash() { return t("移到 Obsidian 回收站", "Move to Obsidian trash"); },
};

// Recognize earlier archives even when the interface language has changed.
const archives = { zh: "已归档", en: "Archived" };
export const isArchiveFolder = (name: string) => name === archives.zh || name === archives.en;

// Capture the exact note before sending DELETE, then check it again. A path
// alone is never sufficient, e.g. after a rename followed by file replacement.
export async function prepareRemoval(app: App, entry: { task: { id: string }; path?: string }, action: FileAction,
  options?: NotePrefixOptions, notes = new TaskNotes(app, options)) {
  if (action === "keep") return async () => {};
  if (action !== "archive" && action !== "trash") throw new Error(t("未知的笔记处理方式。", "Unknown note action."));
  const { vault } = app;
  const id = entry.task.id;
  const file = await notes.locate(id, entry.path);
  if (!file) {
    if (entry.path && vault.getAbstractFileByPath(entry.path)) {
      throw new Error(t("笔记关联已改变，请先核对。", "The linked note changed. Check the link first."));
    }
    return async () => {};
  }
  const path = file.path;
  const before = await vault.read(file);
  assertEditorSaved(app, file, before);
  if (linkedId(before, options) !== id) throw new Error(t("关联 ID 不匹配，已保留文件。", "The linked IDs do not match. The file was kept."));
  const assertUnchanged = async () => {
    if (await vault.read(file) !== before || vault.getFileByPath(path) !== file || file.path !== path) {
      throw new Error(t("删除期间笔记被修改或移动，已保留原文件。", "The note changed or moved during deletion. The original file was kept."));
    }
    assertEditorSaved(app, file, before);
  };
  return async () => {
    await assertUnchanged();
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
    await assertUnchanged();
    const stem = archive + "/" + file.basename;
    let target = stem + ".md";
    for (let i = 2; vault.getAbstractFileByPath(target); i++) target = stem + " (" + i + ").md";
    await app.fileManager.renameFile(file, target);
  };
}
