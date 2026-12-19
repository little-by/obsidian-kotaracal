import { t } from "./i18n";
import { assertEditorSaved } from "./editor-snapshot";
import { hasControlChars } from "./text-safety";
import type { App, MarkdownView, TFile } from "obsidian";
import type { Task } from "./model";
import { same } from "./merge";
import { fields, noteIdKeys, notePrefixes, type NotePrefixOptions } from "./note-keys";
import {
  bindNote, convertDescription, descriptionSnapshot, linkedId, newNote, readNote, updateLinks, updateNote, type NoteLinks,
} from "./notes-format";

export type NoteMode = "body" | "property";
export interface DescriptionSnapshot {
  mode: NoteMode;
  body: string;
  content: string;
  readonly contentKey: string;
}

function cachedIds(app: App, file: TFile, keys: readonly string[]): string[] {
  const data = app.metadataCache.getFileCache(file)?.frontmatter;
  if (!data) return [];
  return keys.flatMap(key => {
    const id: unknown = data[key];
    return typeof id === "string" && id ? [id] : [];
  });
}

export function noteId(app: App, file: TFile, options?: NotePrefixOptions): string | undefined {
  const ids = cachedIds(app, file, noteIdKeys(options));
  return ids.length === 1 ? ids[0] : undefined;
}

const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

export function noteFolderParts(folder: string): string[] {
  const parts = folder.replace(/\\/g, "/").split("/").filter(Boolean);
  if (/^(?:[\\/]|[a-z]:)/i.test(folder) || parts.some(part => part.startsWith("."))) {
    throw new Error(t("请填写库内相对文件夹路径，例如 Tasks/Work。不能使用绝对路径、隐藏目录或 ..。",
      "Enter a relative folder such as Tasks/Work. Absolute paths, hidden folders and .. are not allowed."));
  }
  if (parts.some(part => hasControlChars(part) || /\.$|[:*?"<>|]/.test(part) ||
      part.trim() !== part || reserved.test(part))) {
    throw new Error(t("文件夹名称含有无效字符、首尾空格、末尾句点或系统保留名称。",
      "Check the folder name for invalid characters, outer spaces, a trailing period or a reserved filename."));
  }
  return parts;
}

function noteName(title: string) {
  const text = hasControlChars(title) ? Array.from(title, c => hasControlChars(c) ? " " : c).join("") : title;
  const clean = text.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim();
  const name = Array.from(clean).slice(0, 60).join("").replace(/^\.+|[. ]+$/g, "").trim() || t("未命名任务", "Untitled task");
  return reserved.test(name) ? "_" + name : name;
}

// One instance per sync pass. Index the metadata cache once, not once per task.
export class TaskNotes {
  private index?: Map<string, TFile[]>;

  constructor(private app: App, private options?: NotePrefixOptions) {}

  async locate(id: string, preferredPath?: string): Promise<TFile | null> {
    const { vault } = this.app;
    if (!this.index) {
      this.index = new Map();
      const keys = noteIdKeys(this.options);
      for (const file of vault.getMarkdownFiles()) {
        // Index every candidate, even for a mixed note. Check the actual file
        // for conflicts before creating a new note under any prefix.
        for (const key of cachedIds(this.app, file, keys)) {
          this.index.set(key, [...(this.index.get(key) ?? []), file]);
        }
      }
    }
    const candidates = new Set(this.index.get(id));
    const preferred = preferredPath && vault.getFileByPath(preferredPath);
    if (preferred && preferred.extension === "md") candidates.add(preferred);
    let found: TFile | null = null;
    for (const file of candidates) {
      if (vault.getFileByPath(file.path) !== file) continue;
      // A rename or local-to-server ID change can race with the metadata cache.
      if (linkedId(await vault.cachedRead(file), this.options) !== id) continue;
      if (found) throw new Error(t(
        `两篇笔记的任务 ID 重复，请检查 ${found.path} 和 ${file.path}。`,
        `Two notes share a task ID. Check ${found.path} and ${file.path}.`,
      ));
      found = file;
    }
    return found;
  }

  private async ensureFolder(folder: string): Promise<string> {
    const { vault } = this.app;
    const parts = noteFolderParts(folder);
    let path = "";
    for (const part of parts) {
      path += part;
      if (!vault.getFolderByPath(path)) {
        if (vault.getAbstractFileByPath(path)) throw new Error(t(`${path} 已被同名文件占用。`, `A file already exists at ${path}.`));
        await vault.createFolder(path);
      }
      path += "/";
    }
    return path;
  }

  async ensure(task: Task, folder: string, preferredPath?: string, mode: NoteMode = "body"): Promise<TFile> {
    const { vault } = this.app;
    let file = await this.locate(task.id, preferredPath);
    if (!file) {
      const stem = (await this.ensureFolder(folder)) + noteName(task.title);
      let path = stem + ".md";
      for (let n = 2; vault.getAbstractFileByPath(path); n++) path = `${stem} (${n}).md`;
      file = await vault.create(path, newNote(task, mode, this.options));
      this.index?.set(task.id, [file]);
    }
    return file;
  }

  async open(task: Task, folder: string, preferredPath?: string, mode: NoteMode = "body"): Promise<TFile> {
    const file = await this.ensure(task, folder, preferredPath, mode);
    await this.reveal(file);
    return file;
  }

  async reveal(file: TFile): Promise<void> {
    const { vault, workspace } = this.app;
    if (vault.getFileByPath(file.path) !== file) {
      throw new Error(t("笔记已被移除或替换，请重新打开。", "The note was removed or replaced. Open it again."));
    }
    const leaf = workspace.getLeavesOfType("markdown").find(tab => (tab.view as MarkdownView).file === file);
    if (leaf) {
      await workspace.revealLeaf(leaf);
      workspace.setActiveLeaf(leaf, { focus: true });
    } else {
      await workspace.getLeaf("tab").openFile(file);
    }
  }

  async writeLinks(file: TFile, id: string, links: NoteLinks): Promise<void> {
    const { vault } = this.app;
    const path = file.path;
    // Avoid vault.process on a no-op. A write here triggers metadata events
    // and would otherwise continually schedule another pass.
    const source = await vault.cachedRead(file);
    if (!links.parent && !links.children.length && !notePrefixes(this.options).some(prefix => {
      const { parent, children } = fields(prefix);
      return source.includes(parent) || source.includes(children);
    })) return;
    const updated = updateLinks(source, id, links, this.options);
    if (updated === source) return;
    await vault.process(file, current => {
      if (file.path !== path || vault.getFileByPath(path) !== file) {
        throw new Error(t("笔记已移动或替换，已停止更新双链。", "The note was moved or replaced. Updates to parent and subtask links stopped."));
      }
      assertEditorSaved(this.app, file, current);
      return current === source ? updated : updateLinks(current, id, links, this.options);
    });
  }

  async read(file: TFile, current: Task): Promise<Task> {
    return readNote(await this.app.vault.read(file), current, this.options);
  }

  async description(file: TFile, task: Task): Promise<DescriptionSnapshot> {
    return descriptionSnapshot(await this.app.vault.read(file), task, this.options);
  }

  async switchMode(
    file: TFile, task: Task, mode: NoteMode, from: "task" | "body", snapshot: DescriptionSnapshot,
  ): Promise<Task> {
    const { vault } = this.app;
    const path = file.path;
    const unchanged = () => file.path === path && vault.getFileByPath(path) === file;
    if (!unchanged()) throw new Error(t("笔记已移动或替换，请重新打开。", "The note was moved or replaced. Open it again."));
    const original = await vault.read(file);
    assertEditorSaved(this.app, file, original);
    const actual = descriptionSnapshot(original, task, this.options);
    if (snapshot.mode !== actual.mode || snapshot.contentKey !== actual.contentKey ||
      snapshot.body !== actual.body || snapshot.content !== actual.content ||
      !same(task, readNote(original, task, this.options))) {
      throw new Error(t("任务或笔记有新修改，请重新核对后再切换描述来源。", "The task or note changed. Review both before switching the description source."));
    }
    const converted = convertDescription(original, task, mode, from, this.options);
    if (converted.source === original) return task;
    const result = readNote(converted.source, task, this.options);
    if (converted.backup) {
      const stem = file.path.slice(0, -3) + t("（切换前正文）", " (original body)");
      let backupPath = stem + ".md";
      for (let n = 2; vault.getAbstractFileByPath(backupPath); n++) backupPath = `${stem} (${n}).md`;
      // A body that starts with --- must remain ordinary Markdown in the
      // backup, even when its first lines look like a second task's metadata.
      // Mark the entire backup as private, even if later moved to an opted-in checkbox folder.
      const guard = "<!-- kotaracal-private-body-backup -->\n";
      await vault.create(backupPath, guard + converted.backup);
    }
    await vault.process(file, value => {
      if (!unchanged() || value !== original) {
        throw new Error(t(
          "切换期间笔记已变更，已保留最新内容，请重试。",
          "The note changed while switching sources. The latest content was kept. Try again.",
        ));
      }
      assertEditorSaved(this.app, file, value);
      return converted.source;
    });
    return result;
  }

  async bind(file: TFile, task: Task): Promise<void> {
    if (file.extension !== "md") throw new Error(t("只能关联 Markdown 笔记。", "Only Markdown notes can be linked."));
    const existing = await this.locate(task.id);
    if (existing) throw new Error(t(`此任务已关联到 ${existing.path}。`, `This task is already linked to ${existing.path}.`));
    await this.app.vault.process(file, source => {
      assertEditorSaved(this.app, file, source);
      return bindNote(source, task, this.options);
    });
    this.index?.set(task.id, [file]);
  }

  async write(file: TFile, previous: Task, next: Task): Promise<void> {
    await this.app.vault.process(file, source => {
      assertEditorSaved(this.app, file, source);
      return updateNote(source, previous, next, this.options);
    });
    if (previous.id !== next.id) {
      this.index?.delete(previous.id);
      this.index?.set(next.id, [file]);
    }
  }
}
