import { t } from "./i18n";
import { DIDA_ENABLED } from "./features";
import { dav } from "./routing";
import type { App, TFile } from "obsidian";
import { noteId, TaskNotes } from "./notes";
import { isArchiveFolder, prepareRemoval } from "./removal";
import { message, type Entry, type FileAction } from "./sync";
import type { NotePrefixOptions } from "./note-keys";

function known(entries: Entry[]) {
  return new Set(entries.flatMap(e => e.written ? [e.task.id, e.written.id] : [e.task.id]));
}

function eligible(ids: Set<string>, id: string | undefined, path: string): id is string {
  return !!id && !ids.has(id) && !path.split("/").some(isArchiveFolder) &&
    (DIDA_ENABLED || dav(id) || id.startsWith("local-"));
}

export type Leftover = { id: string; path: string; file: TFile; mtime?: number };
export type LeftoverResult = { item: Leftover; ok: true } | { item: Leftover; ok: false; error: string };

export async function findLeftovers(app: App, entries: Entry[], options?: NotePrefixOptions,
  report?: (path: string, error: string) => void): Promise<Leftover[]> {
  const ids = known(entries);
  const candidates: Leftover[] = [];
  const notes = new TaskNotes(app, options);
  for (const file of app.vault.getMarkdownFiles()) {
    const path = file.path;
    const mtime = file.stat?.mtime;
    try {
      const id = noteId(app, file, options);
      if (!eligible(ids, id, path)) continue;
      if (await notes.locate(id, path) === file) candidates.push({ id, path, file, mtime });
    } catch (error) {
      if (!report) throw error;
      report(path, message(error));
    }
  }
  return candidates;
}

function currentFile(app: App, { file, path, mtime }: Leftover) {
  return file.path === path && app.vault.getFileByPath(path) === file &&
    (mtime === undefined || file.stat?.mtime === mtime);
}

const changed = () => new Error(t("关联、路径或笔记内容已发生变化，请重新检查。", "The link, path or note changed. Check again."));

// One index per validation pass. Never follow a moved file or replace a
// selected note with another file that happens to have the same path or ID.
function createLeftoverValidator(app: App, entries: Entry[], notes: TaskNotes) {
  const ids = known(entries);
  return async (item: Leftover) => {
    const { id, path, file } = item;
    if (!eligible(ids, id, path) || !currentFile(app, item) ||
        await notes.locate(id, path) !== file || !currentFile(app, item)) {
      throw changed();
    }
  };
}

export async function handleLeftovers(app: App, entries: Entry[], items: Leftover[], action: FileAction,
  options: NotePrefixOptions | undefined, backup: (paths: string[]) => Promise<void>): Promise<LeftoverResult[]> {
  if (action === "keep") return items.map(item => ({ item, ok: true }));

  const results: LeftoverResult[] = [];
  const fail = (index: number, error: unknown) => {
    results[index] = { item: items[index], ok: false, error: message(error) };
  };
  const notes = new TaskNotes(app, options);
  const validate = createLeftoverValidator(app, entries, notes);
  const prepared: { index: number; run: () => Promise<void> }[] = [];
  for (const [index, item] of items.entries()) {
    try {
      await validate(item);
      const run = await prepareRemoval(app, { task: { id: item.id }, path: item.path }, action, options, notes);
      prepared.push({ index, run });
    } catch (error) {
      fail(index, error);
    }
  }
  // Backups read by path. Exclude replacements that appeared while other
  // selected notes were still being prepared.
  const ready = prepared.filter(({ index }) => {
    if (currentFile(app, items[index])) return true;
    fail(index, changed());
    return false;
  });
  if (!ready.length) return results;

  try {
    await backup(ready.map(({ index }) => items[index].path));
  } catch (error) {
    for (const { index } of ready) fail(index, error);
    return results;
  }

  // A duplicate ID or a restored task can appear while writing the backup.
  // Each prepared operation also verifies the exact pre-backup file contents.
  const recheck = createLeftoverValidator(app, entries, new TaskNotes(app, options));
  for (const { index, run } of ready) {
    const item = items[index];
    try {
      await recheck(item);
      await run();
      results[index] = { item, ok: true };
    } catch (error) {
      fail(index, error);
    }
  }
  return results;
}

export async function handleLeftover(app: App, entries: Entry[], item: Leftover, action: FileAction, options?: NotePrefixOptions) {
  // Single-note callers manage their own backup.
  const [result] = await handleLeftovers(app, entries, [item], action, options, async () => {});
  if (!result.ok) throw new Error(result.error);
}
