import { t } from "./i18n";
import type { TFile } from "obsidian";
import { parentProblem } from "./hierarchy";
import type { Task } from "./model";
import type { NoteLinks } from "./notes-format";
import type { TaskNotes } from "./notes";
import { message, type Entry } from "./sync";

function wiki(path: string, title: string) {
  // Use the complete vault path, including disambiguating file-name suffixes.
  // The rendered alias may change without renaming the actual note.
  const alias = title.replaceAll("[", "［").replaceAll("]", "］").replaceAll("|", "｜")
    .replace(/[\r\n]+/g, " ").trim();
  return "[[" + path.replace(/\.md$/i, "") + (alias ? "|" + alias : "") + "]]";
}

/** Only direct edges. A checklist item has no separate task or note. */
export function buildLinks(tasks: readonly Task[], paths: ReadonlyMap<string, string>): Map<string, NoteLinks> {
  const byId = new Map(tasks.map(task => [task.id, task]));
  const links = new Map<string, NoteLinks>();
  for (const id of paths.keys()) links.set(id, { children: [] });
  for (const task of tasks) {
    if (!task.parentId) continue;
    const parent = byId.get(task.parentId);
    const childPath = paths.get(task.id);
    const parentPath = paths.get(task.parentId);
    if (!parent || !childPath || !parentPath || parentProblem(task, byId)) continue;
    links.get(task.id)!.parent = wiki(parentPath, parent.title);
    links.get(parent.id)!.children.push(wiki(childPath, task.title));
  }
  return links;
}

/** Resolve actual file identities before linking. A sync or a file deletion
 * can repair links, but neither is a request to create a missing note. */
export async function refreshLinks(entries: readonly Entry[], notes: TaskNotes): Promise<void> {
  const files = new Map<string, TFile>();
  const paths = new Map<string, string>();
  const uncertain = new Set<string>();
  const parents = new Set(entries.map(e => e.task.parentId));
  const errors: string[] = [];
  for (const entry of entries) {
    if (entry.cleanup) continue;
    const { id, parentId } = entry.task;
    if (entry.noteError || entry.noteConflict || entry.problem) {
      uncertain.add(id);
      continue;
    }
    if (!entry.path) continue;
    try {
      const file = await notes.locate(id, entry.path);
      if (!file) continue;
      if ((parentId || parents.has(id)) && /[#^|\[\]\r\n]/.test(file.path)) {
        throw new Error(t(
          "路径含有无法用于双链的字符，请改名后重试。",
          "The path contains characters that cannot be used in links. Rename the file or folder and try again.",
        ));
      }
      paths.set(id, file.path);
      files.set(id, file);
    } catch (error) {
      uncertain.add(id);
      errors.push(entry.path + " " + message(error));
    }
  }
  // A conflict or duplicate ID is not a deletion. Keep existing links on
  // both sides of that relationship until its identity is resolved.
  for (const { task } of entries) {
    if (!task.parentId) continue;
    if (uncertain.has(task.id)) files.delete(task.parentId);
    if (uncertain.has(task.parentId)) files.delete(task.id);
  }
  const links = buildLinks(entries.map(entry => entry.task), paths);
  for (const [id, file] of files) {
    try {
      if (file.path !== paths.get(id)) throw new Error(t("笔记路径已变化。", "The note path changed."));
      await notes.writeLinks(file, id, links.get(id)!);
    } catch (error) {
      errors.push(file.path + " " + message(error));
    }
  }
  if (errors.length) throw new Error(t(
    `有 ${errors.length} 篇笔记未更新双链。`,
    `Could not update links in ${errors.length} ${errors.length === 1 ? "note" : "notes"}. `,
  ) + errors[0]);
}

export async function clearLinks(entry: Entry, notes: TaskNotes): Promise<void> {
  if (entry.noteError || entry.noteConflict || !entry.path) return;
  const file = await notes.locate(entry.task.id, entry.path);
  if (file) await notes.writeLinks(file, entry.task.id, { children: [] });
}
