import { t } from "./i18n";
import { assertEditorSaved } from "./editor-snapshot";
import { hasControlChars } from "./text-safety";
import type { App, MarkdownView, TFile } from "obsidian";
import { parseDocument } from "yaml";
import { hasTaskProperties, type NotePrefixOptions } from "./note-keys";
import type { Project, Task } from "./model";

export const NATIVE_PROJECT: Project = { id: "native-local", get name() { return t("Obsidian 任务", "Obsidian tasks"); }, color: "#8971d3" };
export interface NativeSource { path: string; line: number; key?: string }
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
type Patch = Partial<Pick<Task, "title" | "status" | "startDate">>;
type Row = NativeSource & {
  task: Task;
  file: TFile;
  raw: string;
  offset: number;
  check: number;
  titleFrom: number;
  date?: { from: number; to: number };
};

export function normalizeNativePath(value: string) {
  const path = value.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (!path || path.split("/").some(part => !part || part.startsWith(".") ||
      part.trim() !== part || hasControlChars(part) || /[:*?"<>|]/.test(part))) {
    throw new Error(t(
      "请选择库内的 Markdown 文件或文件夹，不能留空、使用库根目录或绝对路径。",
      "Choose a Markdown file or folder inside the vault. Use a relative path below the vault root.",
    ));
  }
  return path;
}

// Use the same scope rule and explanation for settings, previews and scans.
export function checkboxScopeError(target: string, excluded: string) {
  if (!excluded || (target !== excluded && !target.startsWith(excluded + "/"))) return;
  return t(
    "复选框扫描范围不能选[任务笔记目录]本身，也不能选其中的文件或子目录。请选择其他目录或[任务笔记目录]的父目录亦可（为防止重复任务，复选框扫描会跳过[任务笔记目录]）",
    "You cannot scan the task notes folder itself or any file or subfolder inside it. Choose another folder or the parent folder, provided it is below the vault root. Checkbox scans skip the task notes folder to prevent duplicate tasks.",
  );
}

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value);
}

// Other Markdown plugins may append a completion date after our marker.
// Both spellings identify the same binding key. Never stamp a second marker.
export const taskMarker = /<!--[ \t]*(?:kotaracal|dida)-task:([\w-]+)[ \t]*-->/;
const keyPattern = new RegExp("[ \\t]" + taskMarker.source);
const trailing = /[ \t]+(?:#[^\s#]+|\^\S+|<!--[^<>]*-->|%%[^%]*%%|\[[\w-]+::[^\]]*\]|(?:✅|⏳|🛫|➕|❌)\uFE0F?[ \t]*\d{4}-\d{2}-\d{2}|[🔺⏫🔼🔽⏬]|(?:🔁|🏁|🆔|⛔)\uFE0F?[ \t]+.+)$/u;

// Recognise a single date outside inline code. Keep every other character
// of the suffix (tags, completion dates, comments and block IDs) verbatim.
function fields(raw: string, start: number) {
  const dates = [...raw.matchAll(/`[^`]*`|<!--[\s\S]*?-->|(?:^|[ \t])📅\uFE0F?[ \t]*(\d{4}-\d{2}-\d{2})(?=$|[ \t])/gu)]
    .filter(match => match[1] && match.index >= start - 1);
  const marker = keyPattern.exec(raw);
  const found = dates.length === 1 ? dates[0] : undefined;
  const date = found ? { from: found.index, to: found.index + found[0].length } : undefined;
  let titleFrom = start;
  let end = date?.from ?? raw.length;
  if (date && date.from < start) {
    titleFrom = date.to + (raw.slice(date.to).match(/^[ \t]*/)?.[0].length ?? 0);
    end = raw.length;
  }
  let title = raw.slice(titleFrom, end).trimEnd();
  for (let suffix; (suffix = trailing.exec(title));) title = title.slice(0, suffix.index);
  if (marker && keyPattern.test(raw.slice(marker.index + marker[0].length))) title = "";
  return { title, titleFrom, date, startDate: found && validDate(found[1]) ? found[1] : "",
    key: marker?.[1] };
}

function bodyStart(source: string, options?: NotePrefixOptions) {
  if (/^\uFEFF?<!-- (?:(?:kotaracal|dida)-private-body-backup|正文备份|Note body backup) -->/.test(source)) return -1;
  const opening = /^\uFEFF?---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!opening) return 0;
  const closing = /^(?:---|\.\.\.)[ \t]*\r?$/gm;
  closing.lastIndex = opening[0].length;
  const end = closing.exec(source);
  if (!end) return -1;
  const doc = parseDocument(source.slice(opening[0].length, end.index), { prettyErrors: false });
  if (doc.errors.length || hasTaskProperties(doc, options)) return -1;
  return closing.lastIndex;
}

/** Parse from the actual text, including during vault.process when the
 * metadata cache may still describe an earlier revision. */
function parse(file: TFile, source: string, idFor: (line: number, raw: string) => string, options?: NotePrefixOptions): Row[] {
  // Earlier releases only added a comment when the body resembled YAML.
  if (/(?:（切换前正文）| \(original body\))(?: \(\d+\))?\.md$/i.test(file.path)) return [];
  const from = bodyStart(source, options);
  const rows: Row[] = [];
  if (from < 0) return rows;
  const stack: { indent: number; id?: string }[] = [];
  let line = -1, fence = "", comment = "", quoteDepth = 0;
  for (const match of source.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)) {
    const offset = match.index;
    line++;
    if (offset < from) continue;
    const raw = match[1];
    const text = raw.replace(/^\uFEFF/, "");
    const quote = /^(?:[ \t]*>)+[ \t]?/.exec(text)?.[0] ?? "";
    const depth = quote.split(">").length - 1;
    if (fence && depth >= quoteDepth) {
      const close = text.slice(quote.length).trim();
      if (depth === quoteDepth && close.startsWith(fence) && close.split(fence[0]).join("") === "") fence = "";
      continue;
    }
    if (quoteDepth !== depth) {
      stack.length = 0;
      quoteDepth = depth;
      fence = "";
    }
    const value = text.slice(quote.length);
    const trim = value.trimStart();
    const code = /^(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)?(`{3,}|~{3,})/.exec(trim);
    if (!comment && code) { fence = code[1]; continue; }
    const hidden = !!comment;
    for (const token of value.matchAll(/<!--|-->|%%/g)) {
      if (token[0] === comment) comment = "";
      else if (!comment && token[0] !== "-->") comment = token[0] === "%%" ? "%%" : "-->";
    }
    if (hidden || !trim) continue;
    const indent = value.slice(0, value.length - trim.length).replace(/\t/g, "    ").length;
    while (stack.length && stack.at(-1)!.indent >= indent) stack.pop();
    if (!stack.length && indent >= 4) continue; // indented code outside lists
    const bullet = /^(?:[-+*]|\d{1,9}[.)])[ \t]+/.exec(trim);
    if (!bullet) continue;
    const parentId = stack.at(-1)?.id;
    const node = { indent, id: parentId };
    stack.push(node);
    const box = /^\[([ xX])\][ \t]+/.exec(trim.slice(bullet[0].length));
    if (!box) continue;
    const check = raw.length - trim.length + bullet[0].length + 1;
    const { title, titleFrom, date, startDate, key } = fields(raw, check - 1 + box[0].length);
    if (!title || /<!--|-->|%%/.test(title)) continue;
    const id = idFor(line, raw);
    node.id = id;
    const task: Task = {
      id, title, startDate, projectId: NATIVE_PROJECT.id, parentId, status: box[1] === " " ? 0 : 2,
      content: "", dueDate: "", repeatFlag: "", tags: [], priority: 0, isAllDay: true, timeZone: localZone,
    };
    rows.push({ path: file.path, line, key, file, raw, offset, check, titleFrom, date, task });
  }
  return rows;
}

function addSuffix(raw: string, value: string) {
  const at = /(?:[ \t]+\^\S+)?[ \t]*$/.exec(raw)!.index;
  return raw.slice(0, at) + " " + value + raw.slice(at);
}

function withKey(row: Row, key: string) {
  if (key === row.key || (!key && !row.key)) return row.raw;
  if (!key) return row.raw.replace(keyPattern, "");
  if (!/^[\w-]+$/.test(key) || /<!--[ \t]*(?:kotaracal|dida)-task:/i.test(row.raw)) {
    throw new Error(t(
      "原生任务已有标识或标识无效，请先核对原文。",
      "The checkbox task already has a marker or the marker is invalid. Check the note first.",
    ));
  }
  return addSuffix(row.raw, "<!-- kotaracal-task:" + key + " -->");
}

function edit(row: Row, patch: Patch) {
  const { status, startDate } = patch;
  const title = patch.title?.trim();
  if (title !== undefined && (!title || /[\r\n\u2028\u2029]|<!--|-->|%%/.test(patch.title!))) {
    throw new Error(t("原生任务标题必须为非空单行文本，不能插入注释。", "Enter a nonempty checkbox task title on one line without comments."));
  }
  if (status !== undefined && status !== 0 && status !== 2) {
    throw new Error(t("原生任务仅支持勾选与取消勾选。", "Checkbox tasks can only be checked or unchecked."));
  }
  if (startDate && !validDate(startDate)) throw new Error(t("原生任务仅支持 YYYY-MM-DD 格式的日期。", "Use YYYY-MM-DD for checkbox task dates."));
  let raw = row.raw;
  const { date, task } = row;
  if (title !== undefined && title !== task.title) {
    raw = raw.slice(0, row.titleFrom) + title + raw.slice(row.titleFrom + task.title.length);
  }
  if (startDate !== undefined && startDate !== task.startDate) {
    if (date) {
      const change = date.from > row.titleFrom ? raw.length - row.raw.length : 0;
      const to = date.to + change;
      raw = startDate ? raw.slice(0, to - 10) + startDate + raw.slice(to)
        : raw.slice(0, date.from + change) + raw.slice(to);
    } else if (startDate) {
      if (row.raw.includes("📅")) {
        throw new Error(t("原文有无法识别或重复的日期，请先核对。", "The note contains an invalid or duplicate date. Check it first."));
      }
      const marker = keyPattern.exec(raw);
      const at = marker?.index ?? raw.length;
      raw = addSuffix(raw.slice(0, at), "📅 " + startDate) + raw.slice(at);
    }
  }
  if (status !== undefined && status !== task.status) {
    raw = raw.slice(0, row.check) + (status ? "x" : " ") + raw.slice(row.check + 1);
  }
  const next = fields(raw, row.check + 2 + raw.slice(row.check + 2).match(/^[ \t]*/)![0].length);
  if (next.title !== (title ?? task.title) || next.startDate !== (startDate ?? task.startDate) || next.key !== row.key) {
    throw new Error(t(
      "修改可能与原行的日期、标签或注释冲突，请在笔记中修改。",
      "This edit could conflict with dates, tags, or comments on the original line. Edit it in the note.",
    ));
  }
  return raw;
}

const stale = () => new Error(t("原生任务的笔记或所在行已变化，请刷新日历后重试。", "The checkbox task or its note changed. Refresh the calendar and try again."));

/** Ephemeral index only. A row ID identifies an on-screen task, never a
 * cloud record. Only explicit binding operations add a persistent marker. */
export class NativeTasks {
  private target = "";
  private excluded = "";
  private seq = 0;
  private files = new Map<string, Row[]>();
  private index = new Map<string, Row>();

  constructor(private app: App, private options?: NotePrefixOptions) {}

  get tasks(): Task[] {
    const tasks: Task[] = [];
    for (const rows of this.files.values()) for (const row of rows) tasks.push(row.task);
    return tasks;
  }
  get(id: string) { return this.index.get(id)?.task; }
  source(id: string): NativeSource | undefined {
    const row = this.index.get(id);
    if (row) return { path: row.path, line: row.line, key: row.key };
  }

  private accepts(file: TFile) {
    const { path } = file;
    return !!this.target && file.extension.toLowerCase() === "md" &&
      (path === this.target || path.startsWith(this.target + "/")) &&
      !(this.excluded && path.startsWith(this.excluded + "/")) &&
      this.app.vault.getFileByPath(path) === file;
  }

  private replace(path: string, rows: Row[]) {
    for (const row of this.files.get(path) ?? []) this.index.delete(row.task.id);
    if (rows.length) this.files.set(path, rows);
    else this.files.delete(path);
    for (const row of rows) this.index.set(row.task.id, row);
  }

  async scan(enabled: boolean, path: string, notesFolder: string): Promise<void> {
    if (!enabled) {
      this.target = "";
      this.files.clear();
      this.index.clear();
      return;
    }
    const target = normalizeNativePath(path);
    const excluded = notesFolder.trim().replace(/\\/g, "/").replace(/\/+$/, "");
    const conflict = checkboxScopeError(target, excluded);
    if (conflict) throw new Error(conflict);
    this.target = target;
    this.excluded = excluded;
    const remaining = new Set(this.files.keys());
    const errors: string[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!this.accepts(file)) continue;
      remaining.delete(file.path);
      try { await this.refresh(file); }
      catch { errors.push(file.path); }
    }
    for (const path of remaining) this.replace(path, []);
    if (errors.length) throw new Error(t(
      `有 ${errors.length} 份笔记未能读取，请检查 `,
      `Could not read ${errors.length} ${errors.length === 1 ? "note" : "notes"}. Check `,
    ) + errors[0]);
  }

  async refresh(file: TFile, oldPath?: string): Promise<void> {
    if (oldPath && oldPath !== file.path && this.files.get(oldPath)?.[0].file === file) this.replace(oldPath, []);
    const path = file.path;
    if (!this.accepts(file)) {
      if (this.files.get(path)?.[0].file === file) this.replace(path, []);
      return;
    }
    const previous = new Map(this.files.get(path)?.map(row => [row.line, row]));
    try {
      const source = await this.app.vault.cachedRead(file);
      if (path !== file.path || !this.accepts(file)) { this.replace(path, []); return; }
      const rows = parse(file, source, (line, raw) => {
        const old = previous.get(line);
        return old && old.file === file && old.raw === raw ? old.task.id : "native-" + ++this.seq;
      }, this.options);
      this.replace(path, rows);
    } catch (error) {
      this.replace(path, []);
      throw error;
    }
  }

  private current(before: Task) {
    const row = this.index.get(before.id);
    if (!row || row.task.title !== before.title || row.task.startDate !== before.startDate ||
        row.task.status !== before.status || row.task.parentId !== before.parentId) throw stale();
    return row;
  }

  private verify(snapshot: Row[], source: string) {
    const { file, path } = snapshot[0];
    if (path !== file.path || !this.accepts(file) || this.files.get(path) !== snapshot) throw stale();
    assertEditorSaved(this.app, file, source);
    const ids = new Map(snapshot.map(row => [row.line, row.task.id]));
    const parsed = parse(file, source, line => ids.get(line) ?? "", this.options);
    if (parsed.length !== snapshot.length || parsed.some((row, i) => row.raw !== snapshot[i].raw ||
        row.line !== snapshot[i].line || row.task.parentId !== snapshot[i].task.parentId)) throw stale();
    return parsed;
  }

  private async change(snapshot: Row[], changes: Map<number, string>) {
    if (!changes.size) return;
    const { file, path } = snapshot[0];
    if (file.path !== path || !this.accepts(file)) throw stale();
    const ids = new Map(snapshot.map(row => [row.line, row.task.id]));
    let updated: Row[] | undefined;
    await this.app.vault.process(file, source => {
      const current = this.verify(snapshot, source);
      let next = "", offset = 0;
      for (const row of current) {
        const value = changes.get(row.line);
        if (!value) continue;
        next += source.slice(offset, row.offset) + value;
        offset = row.offset + row.raw.length;
      }
      next += source.slice(offset);
      updated = parse(file, next, line => ids.get(line) ?? "", this.options);
      if (updated.length !== current.length || updated.some(row => !row.task.id)) throw stale();
      return next;
    });
    if (!updated || file.path !== path || !this.accepts(file)) throw stale();
    this.replace(path, updated);
  }

  async update(before: Task, patch: Patch): Promise<void> {
    const row = this.current(before);
    const raw = edit(row, patch);
    if (raw !== row.raw) await this.change(this.files.get(row.path)!, new Map([[row.line, raw]]));
  }

  async setKey(before: Task, key: string): Promise<void> {
    const row = this.current(before);
    const raw = withKey(row, key);
    if (raw !== row.raw) await this.change(this.files.get(row.path)!, new Map([[row.line, raw]]));
  }

  async stampMissing(hold: ReadonlySet<string> = new Set(), skipIds?: ReadonlySet<string>): Promise<void> {
    const failed: string[] = [];
    for (const [path, rows] of this.files) {
      if (hold.has(path)) continue;
      try {
        const changes = new Map<number, string>();
        for (const row of rows) {
          if (!row.key && !skipIds?.has(row.task.id)) changes.set(row.line, withKey(row, crypto.randomUUID()));
        }
        await this.change(rows, changes);
      } catch { failed.push(path); }
    }
    if (failed.length) throw new Error(t(
      `有 ${failed.length} 份笔记未能添加原生任务标识，请先检查 `,
      `Could not add checkbox task markers in ${failed.length} ${failed.length === 1 ? "note" : "notes"}. Check `,
    ) + failed[0]);
  }

  async open(id: string): Promise<void> {
    const row = this.index.get(id);
    if (!row || row.path !== row.file.path || !this.accepts(row.file)) throw stale();
    const snapshot = this.files.get(row.path)!;
    this.verify(snapshot, await this.app.vault.read(row.file));
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType("markdown").find(leaf => (leaf.view as MarkdownView).file === row.file);
    const state = { line: row.line };
    if (leaf) {
      await workspace.revealLeaf(leaf);
      workspace.setActiveLeaf(leaf, { focus: true });
      leaf.setEphemeralState(state);
    } else {
      leaf = workspace.getLeaf("tab");
      await leaf.openFile(row.file, { active: true, eState: state });
    }
    const view = leaf.view as MarkdownView;
    if (view?.file === row.file && view.editor && view.getMode() === "source") {
      const pos = { line: row.line, ch: row.titleFrom };
      view.editor.setCursor(pos);
      view.editor.scrollIntoView({ from: pos, to: pos }, true);
    }
  }
}
