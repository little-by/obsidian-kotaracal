import { t } from "./i18n";
import { reconcileFile } from "./bridge";
import { parentProblem } from "./hierarchy";
import { refreshLinks } from "./note-links";
import type { TaskNotes } from "./notes";
import { hasProblem, message, type Entry, type State } from "./sync";

// Only a note opened or bound by the user can cause its immediate neighbours
// to be created. Neither a full sync nor vault events should fan out down a tree.
export async function maintainLinks(state: State, notes: TaskNotes) {
  const entries = state.entries.filter(entry => !entry.checkbox);
  const errors: string[] = [];
  if (state.autoLinkNotes !== false) {
    const byId = new Map(entries.map(entry => [entry.task.id, entry]));
    const tasks = new Map(entries.map(entry => [entry.task.id, entry.task]));
    const wanted = new Set<Entry>();
    for (const child of entries) {
      const parent = child.task.parentId && byId.get(child.task.parentId);
      if (!parent || hasProblem(child) || hasProblem(parent) || parentProblem(child.task, tasks)) continue;
      if (parent.path && !parent.linkOnly && !child.path) wanted.add(child);
      if (child.path && !child.linkOnly && !parent.path) wanted.add(parent);
    }
    for (const entry of wanted) {
      if (entry.noteRemoved) continue;
      try {
        // A file from another device may not have been in the last snapshot.
        await reconcileFile(entry, notes);
        if (entry.path || entry.noteRemoved || hasProblem(entry)) continue;
        const file = await notes.ensure(entry.task, state.folder, undefined, state.newNoteMode);
        entry.path = file.path;
        entry.written = entry.task;
        entry.linkOnly = true;
      } catch (error) {
        errors.push(entry.task.title + " · " + message(error));
      }
    }
  }
  await refreshLinks(entries, notes);
  if (errors.length) throw new Error(t(
    `有 ${errors.length} 篇关联笔记未能创建。`,
    `Could not create ${errors.length} linked ${errors.length === 1 ? "note" : "notes"}. `,
  ) + errors[0]);
}
