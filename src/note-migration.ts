import type { App, TFile } from "obsidian";
import { backupNotePrefixes } from "./backups";
import { assertEditorSaved } from "./editor-snapshot";
import { fields, noteIdKeys, upgradePrefixes, type NotePrefixOptions } from "./note-keys";
import { linkedId, noteFrontmatter, upgradeNotePrefix } from "./notes-format";
import { isArchiveFolder } from "./removal";
import type { Entry } from "./sync";

type ScanOptions = NotePrefixOptions & { entries?: readonly Entry[] };
const oldIds = upgradePrefixes.map(prefix => fields(prefix).id);
export interface PrefixMigrationItem {
  file: TFile;
  path: string;
  id: string;
  source: string;
}

/** Only run on the eligible upgrade or on a user's explicit request. The
 * metadata cache narrows the search; a cached value never authorizes a write. */
export async function scanNotePrefixes(app: App, options?: ScanOptions, shouldStop?: () => boolean) {
  const paths = new Set(options?.entries?.map(entry => entry.path));
  const keys = noteIdKeys(options);
  const candidates: PrefixMigrationItem[] = [];
  const owners = new Map<string, TFile | null>();
  const register = (id: unknown, file: TFile) => {
    if (typeof id !== "string" || !id) return;
    if (!owners.has(id)) owners.set(id, file);
    else if (owners.get(id) !== file) owners.set(id, null);
  };
  let skipped = 0;
  for (const file of app.vault.getMarkdownFiles()) {
    if (shouldStop?.()) break;
    const path = file.path;
    if (path.split("/").some(isArchiveFolder)) continue;
    try {
      const cache = app.metadataCache.getFileCache(file);
      const meta = cache?.frontmatter;
      if (meta) for (const key of keys) register(meta[key], file);
      if (cache && !paths.has(path) && !oldIds.some(key => meta && key in meta)) continue;
      const source = await app.vault.cachedRead(file);
      const raw = noteFrontmatter(source);
      if (!raw) continue;
      if (!oldIds.some(key => raw.includes(key))) {
        // A duplicate in an unindexed or recently renamed k-/custom note
        // must stop the older copy being presented as safe for conversion.
        if (keys.some(key => raw.includes(key))) register(linkedId(source, options), file);
        continue;
      }
      const next = upgradeNotePrefix(source, options);
      if (!next || file.path !== path || app.vault.getFileByPath(path) !== file) {
        skipped++;
        continue;
      }
      register(next.id, file);
      assertEditorSaved(app, file, source);
      candidates.push({ path, file, source, id: next.id });
    } catch {
      skipped++;
    }
  }
  const notes = candidates.filter(item => owners.get(item.id) === item.file);
  return { notes, skipped: skipped + candidates.length - notes.length };
}

export async function migrateNotePrefixes(app: App, notes: readonly PrefixMigrationItem[],
  options?: ScanOptions, shouldStop?: () => boolean) {
  let changed = 0;
  if (notes.length && !shouldStop?.()) {
    // New duplicate IDs can appear during the confirmation dialog. Ignore
    // those and every file the user did not see in the original selection.
    const current = await scanNotePrefixes(app, options, shouldStop);
    const approved = new Map(notes.map(item => [item.file, item]));
    const selected = current.notes.filter(item => {
      const old = approved.get(item.file);
      return old && old.path === item.path && old.source === item.source;
    });
    if (selected.length && !shouldStop?.()) await backupNotePrefixes(app, selected);
    for (const item of selected) {
      if (shouldStop?.()) break;
      const { file, path, source, id } = item;
      try {
        await app.vault.process(file, text => {
          if (shouldStop?.() || file.path !== path || app.vault.getFileByPath(path) !== file || text !== source) {
            throw new Error();
          }
          assertEditorSaved(app, file, text);
          const next = upgradeNotePrefix(text, options);
          if (!next || next.id !== id) throw new Error();
          return next.source;
        });
        changed++;
      } catch {
        // One concurrent edit must not overwrite a note or block clean files.
      }
    }
  }
  return { changed, skipped: notes.length - changed };
}
