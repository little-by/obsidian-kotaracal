import { t } from "./i18n";

// Frontmatter is a local note format. Its names are never part of a remote
// task payload. Keep each document's field set intact, including its links.
export function fields(prefix: string) {
  return {
    id: prefix + "id", project: prefix + "project", title: prefix + "title",
    status: prefix + "status", priority: prefix + "priority",
    start: prefix + "start", due: prefix + "due", tags: prefix + "tags",
    content: prefix + "content", repeat: prefix + "repeat", timezone: prefix + "timezone",
    mode: prefix + "description-mode", parent: prefix + "parent", children: prefix + "children",
  };
}

export const DEFAULT_NOTE_PREFIX = "k-";
export const upgradePrefixes = ["kotaracal-", "kotarcal-"] as const;
const builtIns = [DEFAULT_NOTE_PREFIX, ...upgradePrefixes, "dida-"];

// Pass a vault's preferences explicitly: two open vaults can use different
// defaults. Keep old user choices readable without guessing at arbitrary YAML.
export interface NotePrefixOptions {
  notePrefix?: string;
  notePrefixHistory?: readonly string[];
}

export function validateNotePrefix(value: string): string {
  const prefix = value.trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(prefix)) {
    throw new Error(t(
      "请用字母、汉字或数字开头，仅可再加短横线或下划线，如 k- 或 todo-。",
      "Start with a letter or number. Use only letters, numbers, hyphens and underscores, e.g. k- or todo-.",
    ));
  }
  return /[-_]$/.test(prefix) ? prefix : prefix + "-";
}

export function notePrefixes(options?: NotePrefixOptions) {
  return [...new Set([options?.notePrefix ?? DEFAULT_NOTE_PREFIX, ...builtIns, ...(options?.notePrefixHistory ?? [])])];
}

export function notePrefixHistory(previous: NotePrefixOptions, newPrefix: string) {
  return notePrefixes(previous).filter(prefix => !builtIns.includes(prefix) && prefix !== newPrefix);
}

export const noteKeys = fields(DEFAULT_NOTE_PREFIX);

export function noteIdKeys(options?: NotePrefixOptions) {
  return notePrefixes(options).map(prefix => fields(prefix).id);
}

type Properties = { has(key: string): boolean };

// An incomplete or mixed task note must never become a checkbox source.
function present(doc: Properties, prefix: string) {
  return Object.values(fields(prefix)).some(key => doc.has(key));
}

export function hasTaskProperties(doc: Properties, options?: NotePrefixOptions) {
  return notePrefixes(options).some(prefix => present(doc, prefix));
}

export function keysForNote(doc: Properties, options?: NotePrefixOptions) {
  const presentPrefixes = notePrefixes(options).filter(prefix => present(doc, prefix));
  if (presentPrefixes.length > 1) {
    const names = presentPrefixes.join(" / ");
    throw new Error(t(
      `笔记混用了多套任务属性（${names}），已暂停处理。请核对任务关联和描述来源，只保留一套任务属性。`,
      `This note mixes task properties (${names}). Processing paused. Check the task ID and description source, then keep one set of task properties.`,
    ));
  }
  return fields(presentPrefixes[0] ?? options?.notePrefix ?? DEFAULT_NOTE_PREFIX);
}
