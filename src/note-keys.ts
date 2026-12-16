import { t } from "./i18n";

// Frontmatter is a local note format. Its names are never part of a remote
// task payload. Keep each document's field set intact, including its links.
function fields(prefix: string) {
  return {
    id: prefix + "id", project: prefix + "project", title: prefix + "title",
    status: prefix + "status", priority: prefix + "priority",
    start: prefix + "start", due: prefix + "due", tags: prefix + "tags",
    content: prefix + "content", repeat: prefix + "repeat", timezone: prefix + "timezone",
    mode: prefix + "description-mode", parent: prefix + "parent", children: prefix + "children",
  };
}

export const noteKeys = fields("kotaracal-");
const alternate = fields("dida-");
export const noteIdKeys = [noteKeys.id, alternate.id];
const names = Object.values(noteKeys);
const otherNames = Object.values(alternate);

type Properties = { has(key: string): boolean };

// An incomplete or mixed task note must never become a checkbox source.
export function hasTaskProperties(doc: Properties) {
  return names.some(key => doc.has(key)) || otherNames.some(key => doc.has(key));
}

export function keysForNote(doc: Properties) {
  if (!otherNames.some(key => doc.has(key))) return noteKeys;
  if (names.some(key => doc.has(key))) {
    throw new Error(t(
      "笔记同时含有 kotaracal- 和 dida- 任务属性，已暂停处理。请核对任务关联和描述来源，只保留一套任务属性。",
      "This note mixes kotaracal- and dida- task properties. Processing paused. Check the task ID and description source, then keep one set of task properties.",
    ));
  }
  return alternate;
}
