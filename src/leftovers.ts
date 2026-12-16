import { t } from "./i18n";
import { DIDA_ENABLED } from "./features";
import { dav } from "./routing";
import type { App, TFile } from "obsidian";
import { noteId, TaskNotes } from "./notes";
import { isArchiveFolder, prepareRemoval } from "./removal";
import type { Entry, FileAction } from "./sync";

function known(entries: Entry[]) {
  return new Set(entries.flatMap(e => [e.task.id, e.written?.id]).filter(Boolean));
}

export type Leftover = { id: string; path: string; file: TFile };

export async function findLeftovers(app: App, entries: Entry[]): Promise<Leftover[]> {
  const ids = known(entries);
  const candidates: Leftover[] = [];
  const notes = new TaskNotes(app);
  for (const file of app.vault.getMarkdownFiles()) {
    const id = noteId(app, file);
    if (!id || ids.has(id) || file.path.split("/").some(isArchiveFolder)) continue;
    if (!DIDA_ENABLED && !dav(id) && !id.startsWith("local-")) continue;
    if (await notes.locate(id, file.path) === file) candidates.push({ id, path: file.path, file });
  }
  return candidates;
}

export async function handleLeftover(app: App, entries: Entry[], item: Leftover, action: FileAction) {
  if (known(entries).has(item.id) || app.vault.getFileByPath(item.path) !== item.file ||
      item.file.path !== item.path || await new TaskNotes(app).locate(item.id, item.path) !== item.file) {
    throw new Error(t("关联或路径已发生变化，请重新检查。", "The link or file path changed. Check again."));
  }
  const run = await prepareRemoval(app, { task: { id: item.id }, path: item.path }, action);
  await run();
}
