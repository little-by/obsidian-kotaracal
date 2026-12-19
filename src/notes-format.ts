import { t } from "./i18n";
import { LOCAL_INBOX } from "./features";
import { DEFAULT_NOTE_PREFIX, fields, keysForNote, noteKeys, notePrefixes, upgradePrefixes, type NotePrefixOptions } from "./note-keys";
import { isMap, isScalar, isSeq, parseDocument, stringify, visit } from "yaml";
import type { Task } from "./model";
import type { DescriptionSnapshot, NoteMode } from "./notes";

// Only these attributes belong to the task. A body-mode note stores its
// description below the YAML instead of exposing two editable copies.
function properties(task: Task) {
  return {
    id: task.id,
    project: task.projectId,
    title: task.title,
    status: task.status,
    priority: task.priority,
    start: task.startDate,
    due: task.dueDate,
    tags: task.tags,
    content: task.content,
    repeat: task.repeatFlag,
    timezone: task.timeZone,
  };
}

const yamlStyle = {
  defaultKeyType: "PLAIN",
  defaultStringType: "QUOTE_DOUBLE",
  lineWidth: 0,
} as const;

const normalize = (value: string) => value.replace(/\r\n?/g, "\n");

function newProperties(task: Task, mode: NoteMode, options?: NotePrefixOptions) {
  const keys = fields(options?.notePrefix ?? DEFAULT_NOTE_PREFIX);
  const values = properties(task);
  const data: Record<string, unknown> = {};
  for (const field of Object.keys(values) as (keyof typeof values)[]) {
    data[keys[field]] = values[field];
  }
  if (mode === "body") {
    delete data[keys.content];
    data[keys.mode] = mode;
  }
  return data;
}

export function newNote(task: Task, mode: NoteMode = "property", options?: NotePrefixOptions): string {
  const data = newProperties(task, mode, options);
  return `---\n${stringify(data, yamlStyle)}---\n${mode === "body" ? normalize(task.content) : "\n"}`;
}

function frontmatter(source: string) {
  if (!/^\uFEFF?---[ \t]*\r?\n/.test(source)) return undefined;
  const match = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*(?:\r?\n|$))/m.exec(source);
  if (!match || match.index !== 0) return undefined;
  const [, prefix, raw, closing] = match;
  return { prefix, raw, closing, body: source.slice(match[0].length) };
}

export function noteFrontmatter(source: string) {
  return frontmatter(source)?.raw;
}

function header(source: string, options?: NotePrefixOptions, allowEmpty = false) {
  const parts = frontmatter(source);
  if (!parts) throw new Error(t("任务笔记缺少顶部 YAML 属性。", "The task note is missing its YAML frontmatter."));
  const { prefix, raw, closing, body } = parts;
  const doc = parseDocument(raw, { prettyErrors: false });
  if (doc.errors.length || (!isMap(doc.contents) && !(allowEmpty && doc.contents === null))) {
    throw new Error(t("任务笔记的 YAML 属性格式有误。", "The task note has invalid YAML frontmatter."));
  }
  const eol = prefix.endsWith("\r\n") ? "\r\n" : "\n";
  return { doc, keys: keysForNote(doc, options), prefix, raw, closing, body, eol, suffix: closing + body };
}

type Header = ReturnType<typeof header>;

// Upload review concerns the note's description source only. A malformed
// date or a pending task-ID rewrite is handled separately by reconciliation.
export function usesNoteBody(source: string, options?: NotePrefixOptions) {
  const { doc, keys } = header(source, options);
  return doc.get(keys.mode) === "body";
}

function noteMode({ doc, keys }: Header): NoteMode {
  // Never infer body consent from the presence of a task link.
  if (!doc.has(keys.mode) || doc.get(keys.mode) === "property") return "property";
  if (doc.get(keys.mode) !== "body" || doc.has(keys.content)) {
    throw new Error(t(
      `描述来源不明确，请检查 ${keys.mode} 和 ${keys.content}，再通过插件切换描述来源。`,
      `The description source is unclear. Check ${keys.mode} and ${keys.content}, then choose a source in the plugin.`,
    ));
  }
  return "body";
}

function withBody(note: Header, content: string): string {
  const body = normalize(content).replace(/\n/g, note.eol);
  return note.closing + (!note.closing.endsWith("\n") && body ? note.eol : "") + body;
}

function serialize(note: Header, suffix = note.suffix): string {
  return note.prefix + note.doc.toString(yamlStyle).replace(/\n/g, note.eol) + suffix;
}

function checkReferences({ doc }: Header) {
  // Removing a task field must not strand aliases in the user's metadata.
  try { doc.toJS(); }
  catch { throw new Error(t("笔记存在无效的 YAML 引用，请修复后再操作。", "Fix the invalid YAML references in the note before continuing.")); }
}

export interface NoteLinks {
  parent?: string;
  children: string[];
}

// These fields are projections of the local note graph, never inputs to the
// task or its description. In particular, leave the entire Markdown body alone.
export function updateLinks(source: string, id: string, links: NoteLinks, options?: NotePrefixOptions): string {
  const note = header(source, options);
  const { doc, keys } = note;
  if (doc.get(keys.id) !== id) {
    throw new Error(t("笔记关联已变化，已停止更新双链。", "The note link changed. Updates to parent and subtask links stopped."));
  }
  const { parent, children } = keys;
  const oldParent = doc.get(parent);
  const oldChildren = doc.get(children);
  const wiki = (value: unknown) =>
    typeof value === "string" && /^\[\[[^[\]\r\n]+\]\]$/.test(value);
  const previous = isSeq(oldChildren) ? oldChildren.items.map(item => isScalar(item) ? item.value : null) : [];
  if ((oldParent != null && !wiki(oldParent)) ||
      (oldChildren != null && (!isSeq(oldChildren) || !previous.every(wiki)))) {
    throw new Error(t(
      `笔记的 ${parent} 或 ${children} 含有其他内容，未覆盖。`,
      `The note has unexpected content in ${parent} or ${children}. Those properties were left unchanged.`,
    ));
  }
  const parentChanged = links.parent !== oldParent;
  const childrenChanged = links.children.length
    ? previous.length !== links.children.length || previous.some((link, i) => link !== links.children[i])
    : doc.has(children);
  if (!parentChanged && !childrenChanged) return source;
  if (parentChanged) {
    if (links.parent) doc.set(parent, doc.createNode(links.parent));
    else doc.delete(parent);
  }
  if (childrenChanged) {
    if (links.children.length) doc.set(children, doc.createNode(links.children));
    else doc.delete(children);
  }
  checkReferences(note);
  return serialize(note);
}

export function bindNote(source: string, task: Task, options?: NotePrefixOptions): string {
  if (/<!--\s*(?:kotaracal|dida)-task:/i.test(source)) {
    throw new Error(t("这篇笔记含有已关联的原生任务，不能再整篇关联。", "This note contains linked checkbox tasks. You cannot also link the entire note."));
  }
  const eol = source.match(/\r?\n/)?.[0] ?? "\n";
  const data = newProperties(task, "property", options);
  const values = stringify(data, yamlStyle).replace(/\n/g, eol);
  if (!/^\uFEFF?---[ \t]*(?:\r?\n|$)/.test(source)) {
    const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
    return bom + "---" + eol + values + "---" + eol + source.slice(bom.length);
  }
  const { doc, prefix, raw, suffix } = header(source, options, true);
  const namespaces = notePrefixes(options).map(prefix => prefix.toLowerCase());
  visit(doc, {
    Pair(_, { key }) {
      if (isScalar(key) && typeof key.value === "string") {
        const name = key.value.toLowerCase();
        const namespace = namespaces.find(prefix => name.startsWith(prefix));
        if (!namespace) return;
        throw new Error(t(`当前笔记已有 ${namespace} 属性，请先检查关联。`, `This note already has ${namespace} properties. Check its existing link first.`));
      }
    },
  });
  // Parsing alone does not reject references to undefined anchors.
  try { doc.toJS(); }
  catch { throw new Error(t("笔记的 YAML 引用无效，无法关联任务。", "Invalid YAML references prevent linking this note to the task.")); }

  // Keep normal block-style YAML verbatim, including comments and indentation.
  // Flow-style mappings such as {} need insertion inside their braces.
  if (isMap(doc.contents) && doc.contents.flow) {
    for (const [key, value] of Object.entries(data)) doc.set(key, doc.createNode(value));
    return prefix + doc.toString(yamlStyle).replace(/\n/g, eol) + suffix;
  }
  const offset = doc.contents?.range?.[0] ?? 0;
  const indent = raw.slice(raw.lastIndexOf("\n", offset - 1) + 1, offset);
  const result = prefix + raw + values.replace(/^(?=.)/gm, indent) + suffix;
  if (linkedId(result, options) !== task.id) throw new Error(t("当前 YAML 属性不支持追加任务。", "Cannot add task properties to this YAML frontmatter."));
  return result;
}

export function linkedId(source: string, options?: NotePrefixOptions): string | undefined {
  if (!/^\uFEFF?---[ \t]*\r?\n/.test(source)) return undefined;
  const { doc, keys } = header(source, options);
  const id = doc.get(keys.id);
  return typeof id === "string" ? id : undefined;
}

// Change only scalar key tokens in the top-level mapping. Re-serializing YAML
// here would also reformat personal fields, block strings and comments.
export function upgradeNotePrefix(source: string, options?: NotePrefixOptions) {
  const note = header(source, options);
  const { doc, keys, prefix, raw, suffix } = note;
  if (!upgradePrefixes.some(old => keys.id === old + "id")) return undefined;
  const id = doc.get(keys.id);
  if (!isMap(doc.contents) || typeof id !== "string" || !id.trim() || id !== id.trim()) return undefined;
  checkReferences(note);
  noteMode(note);
  const mapping = new Map((Object.keys(keys) as (keyof typeof keys)[]).map(field => [keys[field], noteKeys[field]]));
  const targets = new Set(mapping.values());
  let output = "", cursor = 0;
  for (const { key } of doc.contents.items) {
    if (!isScalar(key) || typeof key.value !== "string") return undefined;
    const name = key.value;
    if (name === "<<" || targets.has(name.toLowerCase())) return undefined;
    const next = mapping.get(name);
    if (!next) continue;
    // A key with an anchor may be referenced elsewhere as a value.
    if (key.anchor || !key.range) return undefined;
    const [start, end] = key.range;
    const token = raw.slice(start, end);
    if (token !== name && token !== '"' + name + '"' && token !== "'" + name + "'") return undefined;
    output += raw.slice(cursor, start) + token.replace(name, next);
    cursor = end;
  }
  const result = prefix + output + raw.slice(cursor) + suffix;
  const after = header(result, options);
  if (after.keys.id !== noteKeys.id || after.doc.get(noteKeys.id) !== id) return undefined;
  return { id, source: result };
}

function validDate(value: string) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/.test(value)) return false;
  const date = new Date(value.length === 10 ? value + "T00:00Z" : value + "Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function fromHeader(note: Header, current: Task): Task {
  const { doc, body, keys } = note;
  if (doc.get(keys.id) !== current.id) {
    throw new Error(t(`笔记 ${keys.id} 与任务不符，已停止同步。`, `The note’s ${keys.id} does not match the task. Sync stopped for this note.`));
  }
  const text = (key: string, fallback: string): string => {
    if (!doc.has(key)) return fallback;
    const value = doc.get(key) ?? "";
    if (typeof value !== "string") throw new Error(t(`${key} 必须为文本。`, `${key} must be text.`));
    return value;
  };
  const number = (key: string, fallback: number, allowed: number[]): number => {
    if (!doc.has(key)) return fallback;
    const value = doc.get(key);
    if (typeof value !== "number" || !allowed.includes(value)) {
      throw new Error(t(`${key} 只能是 ${allowed.join("、")}。`, `${key} must be one of ${allowed.join(", ")}.`));
    }
    return value;
  };

  const title = text(keys.title, current.title);
  if (!title.trim()) throw new Error(t(`${keys.title} 不能为空。`, `${keys.title} cannot be empty.`));
  const startDate = text(keys.start, current.startDate);
  const dueDate = text(keys.due, current.dueDate);
  if (!validDate(startDate) || !validDate(dueDate) || (startDate && dueDate && startDate.length !== dueDate.length)) {
    throw new Error(t(
      `${keys.start} 和 ${keys.due} 须同时使用 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm。`,
      `Use the same format for ${keys.start} and ${keys.due}, either YYYY-MM-DD or YYYY-MM-DDTHH:mm.`,
    ));
  }
  if (startDate && dueDate && dueDate < startDate) {
    throw new Error(t(`${keys.due} 不能早于 ${keys.start}。`, `${keys.due} cannot be earlier than ${keys.start}.`));
  }
  const date = startDate || dueDate;
  const tags = doc.get(keys.tags);
  if (tags != null && !isSeq(tags)) throw new Error(t(`${keys.tags} 须为 YAML 列表。`, `${keys.tags} must be a YAML list.`));
  const normalized = normalize(body);
  const content = noteMode(note) === "property"
    ? text(keys.content, current.content)
    : normalized === normalize(current.content) ? current.content : normalized.trim() ? normalized : "";
  return {
    ...current,
    title,
    content,
    priority: number(keys.priority, current.priority, [0, 1, 3, 5]),
    status: number(keys.status, current.status, [0, 2, -1]),
    startDate,
    dueDate,
    isAllDay: date ? date.length === 10 : current.isAllDay,
    tags: tags === undefined ? current.tags : (tags?.items ?? []).map(item => {
      if (!isScalar(item) || typeof item.value !== "string" || !item.value.trim()) {
        throw new Error(t(`${keys.tags} 中的每个标签须为非空文本。`, `Each entry in ${keys.tags} must be a nonempty string.`));
      }
      return item.value;
    }),
  };
}

export function readNote(source: string, current: Task, options?: NotePrefixOptions): Task {
  return fromHeader(header(source, options), current);
}

export function descriptionSnapshot(source: string, task: Task, options?: NotePrefixOptions): DescriptionSnapshot {
  const note = header(source, options);
  const observed = fromHeader(note, task);
  return { mode: noteMode(note), body: note.body, content: observed.content, contentKey: note.keys.content };
}

export function convertDescription(source: string, task: Task, mode: NoteMode, from: "task" | "body", options?: NotePrefixOptions) {
  const note = header(source, options);
  const { doc, body, keys } = note;
  if (doc.get(keys.id) !== task.id) throw new Error(t(`笔记 ${keys.id} 与任务不符。`, `The note’s ${keys.id} does not match the task.`));
  if (noteMode(note) === mode) return { source, backup: "" };
  if (mode === "property") {
    doc.delete(keys.mode);
    doc.set(keys.content, task.content);
    checkReferences(note);
    return { source: serialize(note), backup: "" };
  }
  doc.delete(keys.content);
  doc.set(keys.mode, "body");
  checkReferences(note);
  const replace = from === "task" && normalize(body) !== normalize(task.content);
  return {
    source: serialize(note, replace ? withBody(note, task.content) : note.suffix),
    backup: replace && body.trim() ? body : "",
  };
}

export function updateNote(source: string, previous: Task, next: Task, options?: NotePrefixOptions): string {
  const note = header(source, options);
  const { doc, prefix, raw, keys } = note;
  const bodyMode = noteMode(note) === "body";
  // A successful create can replace a provisional local ID with the server ID.
  const expected = doc.get(keys.id) === next.id ? { ...previous, id: next.id } : previous;
  const observed = properties(fromHeader(note, expected));
  for (const field of ["project", "timezone", "repeat"] as const) {
    const key = keys[field];
    if (doc.has(key)) {
      const value = doc.get(key) ?? "";
      if (typeof value !== "string") throw new Error(t(`${key} 必须为文本。`, `${key} must be text.`));
      observed[field] = value;
    }
  }
  const before = properties(previous);
  const after = properties(next);
  // Recognise the synthetic inbox alias without rewriting the note.
  if (previous.projectId === LOCAL_INBOX && observed.project === "inbox") {
    observed.project = LOCAL_INBOX;
  }
  let changed = false;
  let suffix = note.suffix;
  for (const field of Object.keys(after) as (keyof typeof after)[]) {
    const key = keys[field];
    if (bodyMode && field === "content") {
      const body = normalize(observed[field]);
      if (body !== normalize(after[field])) {
        if (body !== normalize(before[field])) {
          throw new Error(t("同步期间笔记正文已变更，已保留手动编辑，请重新同步。", "The note body changed during sync. Your edits were kept. Sync again."));
        }
        suffix = withBody(note, after[field]);
      }
      continue;
    }
    const value = JSON.stringify(observed[field]);
    const target = JSON.stringify(after[field]);
    if (value !== JSON.stringify(before[field]) && value !== target) {
      throw new Error(t(
        `同步期间笔记的 ${key} 已变更，已保留手动编辑，请重新同步。`,
        `${key} changed during sync. Your edits were kept. Sync again.`,
      ));
    }
    if (value !== target || !doc.has(key)) {
      doc.set(key, Array.isArray(after[field]) ? doc.createNode(after[field]) : after[field]);
      changed = true;
    }
  }
  return changed ? serialize(note, suffix) : prefix + raw + suffix;
}
