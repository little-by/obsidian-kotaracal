import type { Span } from "./calendar-dates";
import type { Task } from "./model";

export function childIndex(tasks: Task[]) {
  const index = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.parentId || task.parentId === task.id) continue;
    let children = index.get(task.parentId);
    if (!children) index.set(task.parentId, children = []);
    children.push(task);
  }
  return index;
}

/** Place undated descendants on their closest scheduled ancestor's days.
 * Traverse from dated nodes so that depth, input order and cycles are safe.
 * Resolve before filtering, so a search for a child still finds its day. */
export function withParentDates(spans: Span[], children: ReadonlyMap<string, Task[]>): Span[] {
  const dated = spans.filter(span => span.first);
  const inherited = new Map<string, Span>();
  for (const parent of dated) {
    for (const task of children.get(parent.task.id) ?? []) {
      if (task.startDate || task.dueDate || task.projectId !== parent.task.projectId || inherited.has(task.id)) continue;
      const child: Span = {
        task, dateSource: parent.dateSource ?? parent.task,
        first: parent.first, last: parent.last, startTime: "", endTime: "",
      };
      inherited.set(task.id, child);
      dated.push(child);
    }
  }
  return spans.map(span => inherited.get(span.task.id) ?? span);
}

export interface OutlineRow {
  span: Span;
  depth: number;
  hasChildren: boolean;
  folded?: boolean;
}

/** Group only the tasks visible in this section. Missing parents (e.g. search,
 * another date, or a completed parent) must not hide a visible subtask. */
export function outline(spans: Span[], collapsed: ReadonlySet<string>, levels = 0, opened?: ReadonlySet<string>): OutlineRow[] {
  const byId = new Map(spans.map(span => [span.task.id, span]));
  const children = childIndex(spans.map(span => span.task));
  const result: OutlineRow[] = [];
  const visited = new Set<string>();
  function walk(root: Span) {
    const stack = [{ span: root, depth: 0, hidden: false }];
    while (stack.length) {
      const { span, depth, hidden } = stack.pop()!;
      const id = span.task.id;
      if (visited.has(id)) continue;
      visited.add(id);
      const nested = children.get(id) ?? [];
      const folded = collapsed.has(id) || (levels > 0 && depth + 1 >= levels && !opened?.has(id));
      if (!hidden) result.push({ span, depth, hasChildren: !!nested.length, folded });
      for (let i = nested.length - 1; i >= 0; i--) {
        stack.push({ span: byId.get(nested[i].id)!, depth: depth + 1, hidden: hidden || folded });
      }
    }
  }
  for (const span of spans) {
    if (!span.task.parentId || !byId.has(span.task.parentId)) walk(span);
  }
  // Handle bad data (cycles) without duplicating rows or a recursion limit.
  for (const span of spans) if (!visited.has(span.task.id)) walk(span);
  return result;
}
