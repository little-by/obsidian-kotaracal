import type { App, TFile } from "obsidian";
import { t } from "./i18n";
import { hasControlChars } from "./text-safety";
import type { Task } from "./model";
import { normalizeNativePath, taskMarker } from "./native-tasks";
import { TaskNotes } from "./notes";
import { linkedId } from "./notes-format";
import type { Entry } from "./sync";
import type { NotePrefixOptions } from "./note-keys";

type Reason = "sync" | "native" | "move" | "delete" | "links" | "prefix";
const keep = 5;
const schema = "kotaracal.backup.v1";

// Only the fields needed to recover tasks. Never export plugin settings,
// secret-storage keys, request data, error strings or arbitrary API fields.
function copyTask(task: Task): Task {
  const { id, projectId, parentId, title, content, startDate, dueDate, isAllDay,
    timeZone, priority, tags, repeatFlag, status } = task;
  const items = task.items?.map(({ id, title, status, sortOrder, startDate, isAllDay, timeZone, completedTime }) =>
    ({ id, title, status, sortOrder, startDate, isAllDay, timeZone, completedTime }));
  return { id, projectId, parentId, items, title, content, startDate, dueDate, isAllDay,
    timeZone, priority, tags, repeatFlag, status };
}

async function capture(app: App, entries: readonly Entry[], extraPaths: Iterable<string>, options?: NotePrefixOptions) {
  const { vault } = app;
  const notes = new TaskNotes(app, options);
  const linked = new Map<string, { file: TFile; id: string }>();
  const requested = new Set(extraPaths);
  const bindings = new Map<string, Set<string>>();
  const records = [];
  for (const entry of entries) {
    const { task, base, checkbox } = entry;
    let path: string | undefined;
    if (checkbox) {
      if (!checkbox.paused && !checkbox.missing) {
        const keys = bindings.get(checkbox.path) ?? new Set<string>();
        keys.add(checkbox.key);
        bindings.set(checkbox.path, keys);
      }
    } else {
      // Match reconciliation when a new task ID is still being written back,
      // or a renamed note's old path now belongs to a completely unrelated file.
      let id = entry.written?.id ?? task.id;
      let file = await notes.locate(id, entry.path);
      if (!file && id !== task.id) {
        id = task.id;
        file = await notes.locate(id, entry.path);
      }
      if (file) {
        path = file.path;
        linked.set(path, { file, id });
      }
    }
    records.push({
      task: copyTask(task),
      base: base && JSON.stringify(base) !== JSON.stringify(task) ? copyTask(base) : undefined,
      path,
      checkbox: checkbox && { key: checkbox.key, path: checkbox.path, line: checkbox.line },
    });
  }

  const files = [];
  for (const path of [...new Set([...requested, ...bindings.keys(), ...linked.keys()])].sort()) {
    const match = linked.get(path);
    if (!match && normalizeNativePath(path) !== path) throw new Error();
    const file = vault.getFileByPath(path);
    if (!file && !match) continue; // A missing checkbox file is handled by reconciliation.
    if (!file || file.extension.toLowerCase() !== "md" || (match && match.file !== file)) throw new Error();
    const source = await vault.read(file);
    if (file.path !== path || vault.getFileByPath(path) !== file ||
        (match && linkedId(source, options) !== match.id)) throw new Error();
    // A checkbox note can move between scans. Its old path alone is not
    // sufficient reason to copy an unrelated replacement into the snapshot.
    if (!match && !requested.has(path)) {
      const keys = bindings.get(path)!;
      const markers = source.matchAll(new RegExp(taskMarker.source, "g"));
      if (![...markers].some(marker => keys.has(marker[1]))) continue;
    }
    files.push({ path, source });
  }
  return { entries: records, files };
}

/**
 * Called inside the plugin's single-writer queue, before any batch mutation.
 * Snapshots are private local plaintext. Copy files[].source back manually
 * with sync paused. Cloud deletions cannot be rolled back automatically.
 */
export async function backupBatch(
  app: App, reason: Reason, entries: readonly Entry[], extraPaths: Iterable<string> = [],
  options?: NotePrefixOptions,
): Promise<void> {
  await saveSnapshot(app, reason, capture(app, entries, extraPaths, options));
}

// Back up the exact revisions approved for conversion, not a second unverified
// read by path. File contents are checked against these revisions on write.
export async function backupNotePrefixes(app: App, notes: readonly { path: string; source: string }[]) {
  const files = notes.map(({ path, source }) => ({ path, source }));
  await saveSnapshot(app, "prefix", { entries: [], files });
}

type Snapshot = Awaited<ReturnType<typeof capture>>;
async function saveSnapshot(app: App, reason: Reason, pending: Snapshot | Promise<Snapshot>) {
  try {
    const snapshot = await pending;
    if (!snapshot.entries.length && !snapshot.files.length) return;
    const { adapter, configDir } = app.vault;
    if (!configDir || hasControlChars(configDir) || configDir.split("/").some(s => !s || s === "." || s === ".." || /[:\\]/.test(s))) {
      throw new Error();
    }
    const folder = configDir + "/plugins/kotaracal/backups";
    if (!await adapter.exists(folder)) await adapter.mkdir(folder);
    // Other files, subfolders and snapshots from a different category must
    // never be pruned. Frequent syncs must not displace a deletion backup.
    const prefix = folder + "/kotaracal-v1-" + reason + "-";
    // Read v0.6.0 files in place. Sorting the full name would group by brand
    // instead of age, potentially pruning the wrong snapshot after upgrade.
    const legacy = folder + "/koracal-v1-" + reason + "-";
    const stamp = (path: string) => path.slice(path.startsWith(prefix) ? prefix.length : legacy.length);
    const suffix = /^\d{13}-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.json$/;
    const prior = (await adapter.list(folder)).files.filter(path =>
      (path.startsWith(prefix) || path.startsWith(legacy)) && suffix.test(stamp(path)))
      .sort((a, b) => stamp(a).localeCompare(stamp(b)));
    const last = prior.at(-1);
    const previousTime = last ? Number(stamp(last).slice(0, 13)) : 0;
    const serialize = (time: number, format = schema) => JSON.stringify({
      schema: format, reason, createdAt: new Date(time).toISOString(), ...snapshot,
    }, null, 2);
    if (!last || await adapter.read(last) !== serialize(previousTime, last.startsWith(legacy) ? "koracal.backup.v1" : schema)) {
      const time = Math.max(Date.now(), previousTime + 1);
      const path = prefix + time + "-" + crypto.randomUUID() + ".json";
      const json = serialize(time);
      if (await adapter.exists(path)) throw new Error();
      try {
        await adapter.write(path, json);
        if (await adapter.read(path) !== json) throw new Error();
      } catch (error) {
        // A partial or unverifiable new file must not consume a retention slot.
        await adapter.remove(path).catch(() => {});
        throw error;
      }
      prior.push(path);
    }
    for (const old of prior.slice(0, -keep)) {
      await adapter.remove(old);
    }
  } catch {
    // Adapter errors may include private paths or fragments of the source.
    throw new Error(t("无法创建或核验本地备份，已暂停本次操作。请检查笔记、可用空间及库的读写权限。",
      "Could not create or verify a local backup. Operation paused. Check your notes, free space and vault permissions."));
  }
}
