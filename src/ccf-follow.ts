import { classification, roundLabel, type CcfRecord, type CcfSlot } from "./ccf";
import { ccfSlotKey, ccfTarget, matchCcfTarget, type CcfTarget } from "./ccf-match";
import { t } from "./i18n";
import { draft } from "./merge";
import { addDays } from "./calendar-dates";
import { listLabel, newTaskIn } from "./routing";
import type { Entry, State } from "./sync";

export interface CcfBinding {
  target: CcfTarget;
  project: string;
  start: string;
  paused?: boolean;
}
export type Call = { record: CcfRecord; slot: CcfSlot };
export type FollowRequest = Call | { taskId: string };
export interface FollowView {
  taskId: string;
  title: string;
  list: string;
  date: string;
  key?: string;
  call?: Call;
  warning?: string;
}

export function followTitle(record: CcfRecord, slot: CcfSlot) {
  return (slot.row.joint || record.venue.short) + " " + roundLabel(slot.row) + t(" · 截稿", " · Deadline");
}

function binding(record: CcfRecord, slot: CcfSlot, project: string): CcfBinding {
  const start = slot.day + (slot.time ? "T" + slot.time : "");
  return { target: ccfTarget(slot, record), start, project };
}

export function createFollow(record: CcfRecord, slot: CcfSlot, projectId: string): Entry {
  const follow = binding(record, slot, projectId);
  // Store a plain, standalone task. A source note is never used as the
  // description. The displayed date belongs to the schedule, not the title.
  const task = newTaskIn({
    ...draft(projectId, slot.day), title: followTitle(record, slot),
    startDate: follow.start, isAllDay: !slot.time,
    content: [record.venue.name, classification(record.venue), slot.row.link].join("\n"),
  }, projectId);
  return { task, ccfFollow: follow };
}

function unsafe(entry: Entry) {
  return !!(entry.cleanup || entry.sending || entry.verifyCreate || entry.moveGroup || entry.migratingFrom ||
    entry.problem || entry.noteConflict || entry.noteError || entry.checkbox || entry.task.repeatFlag ||
    entry.task.projectId !== entry.ccfFollow?.project);
}

// Some clients echo a one-day event with an exclusive end on the next day.
function dateRange({ task }: Entry) {
  return !!task.dueDate && task.dueDate !== task.startDate &&
    !(task.isAllDay && task.startDate && task.dueDate === addDays(task.startDate, 1));
}

function customDate(entry: Entry) {
  return entry.task.startDate !== entry.ccfFollow?.start || dateRange(entry);
}

export function resumeFollow(entry: Entry, { record, slot }: Call): Entry {
  if (unsafe(entry) || dateRange(entry)) {
    throw new Error(t("任务已移动、设有日期范围或存在待处理的更改，请先核对任务。", "Check for a moved task, a date range or pending changes first."));
  }
  const follow = binding(record, slot, entry.task.projectId);
  const exclusive = entry.task.dueDate && entry.task.dueDate !== entry.task.startDate && !slot.time;
  const dueDate = exclusive ? addDays(slot.day, 1) : entry.task.dueDate ? follow.start : "";
  const task = { ...entry.task, startDate: follow.start, dueDate,
    isAllDay: !slot.time, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  return { ...entry, task, ccfFollow: follow };
}

export function redateFollow(entry: Entry, records: CcfRecord[]): Entry | undefined {
  const follow = entry.ccfFollow;
  if (!follow || follow.paused || unsafe(entry) || customDate(entry)) return;
  const call = matchCcfTarget(follow.target, records);
  if (!call) return;
  const next = ccfTarget(call.slot, call.record);
  if (next.deadline !== follow.target.deadline || next.zone !== follow.target.zone) return resumeFollow(entry, call);
  // Retain sibling dates for unnamed cycles when another round was added.
  if (JSON.stringify(next) !== JSON.stringify(follow.target)) {
    return { ...entry, ccfFollow: { ...follow, target: next } };
  }
}

export function followViews(state: State, records: CcfRecord[]): FollowView[] {
  const result: FollowView[] = [];
  for (const entry of state.entries) {
    const follow = entry.ccfFollow;
    if (!follow || follow.paused || entry.cleanup) continue;
    const call = matchCcfTarget(follow.target, records);
    const project = state.projects.find(p => p.id === entry.task.projectId);
    const warning = !call ? t("无法确认对应轮次，已保留原日期", "Round unconfirmed. Original date kept.") :
      unsafe(entry) ? t("任务有变更，暂停改期", "Task changed. Date updates paused.") :
      customDate(entry) ? t("已保留自定义日期。取消后重新关注可恢复跟随。", "Custom date kept. Stop and follow again to reset it.") : undefined;
    result.push({ taskId: entry.task.id, title: entry.task.title, date: entry.task.startDate,
      list: project ? listLabel(project) : "CCF", key: call && ccfSlotKey(call.slot), call, warning });
  }
  return result;
}
