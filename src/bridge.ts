import { t } from "./i18n";
import { merge, same } from "./merge";
import type { Task } from "./model";
import type { TaskNotes } from "./notes";
import { message, type Entry } from "./sync";

type Files = Pick<TaskNotes, "locate" | "read" | "write">;

// Synchronize existing files only. Rendering a month should never create a
// month of notes. File edits are a third version, independent of the cloud.
export async function reconcileFile(
  entry: Entry, files: Files, resolve?: { observed: Task; useFile: boolean },
) {
  if (entry.checkbox) return;
  delete entry.noteError;
  delete entry.noteConflict;
  try {
    const previous = entry.written;
    // Related-note links are derived, not editable task fields. Don't
    // restore stale local item IDs after a cloud round trip.
    const { items: _items, parentId: _parentId, ...managed } = previous ?? entry.task;
    let baseline = { ...entry.task, ...managed };
    let file = await files.locate(baseline.id, entry.path);
    if (!file && baseline.id !== entry.task.id) {
      // The app may have closed after updating the YAML but before saveData.
      baseline = entry.task;
      file = await files.locate(baseline.id, entry.path);
    }
    if (!file) {
      if (entry.path || entry.written) entry.noteRemoved = true;
      delete entry.path;
      delete entry.written;
      return;
    }
    delete entry.noteRemoved;
    entry.path = file.path;
    const observed = await files.read(file, baseline);
    if (resolve && !same(resolve.observed, observed)) {
      throw new Error(t("笔记刚刚已变更，请重新同步后核对。", "The note just changed. Sync again to check it."));
    }
    const { mine, theirs, conflicts } = merge(baseline, entry.task, observed);
    const differs = !previous && !same(observed, entry.task);
    if ((conflicts.length || differs) && !resolve) {
      entry.noteConflict = observed;
      entry.noteError = differs
        ? t("发现已关联的笔记，首次同步请选择保留的属性。", "An existing linked note was found. Choose which properties to keep for the first sync.")
        : t("笔记和日历同时修改了同一属性。", "The same property changed in both the note and the calendar.");
      return;
    }
    const chosen = differs ? (resolve?.useFile ? observed : entry.task) : resolve?.useFile ? theirs : mine;
    const task = { ...chosen, id: entry.task.id };
    if (!same(observed, task)) await files.write(file, observed, task);
    entry.task = task;
    entry.written = task;
  } catch (error) {
    entry.noteError = message(error);
  }
}

export async function reconcileFiles(entries: Entry[], files: Files) {
  for (const entry of entries) if (!entry.cleanup) await reconcileFile(entry, files);
}
