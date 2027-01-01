import type { CcfRecord, CcfSlot, Deadline } from "./ccf";

/** A followed call keeps the source date and edition, independent of local time and language. */
export interface CcfTarget extends Pick<Deadline, "id" | "joint" | "year" | "round" | "link" | "deadline" | "zone"> {
  // Some editions (e.g. VLDB) have multiple dates with no round labels.
  siblings?: string[];
}

/** Same key as the virtual task in calendarLayer, including joint conference aliases. */
export function ccfSlotKey(slot: CcfSlot): string {
  const d = slot.row;
  const group = d.joint ? "joint/" + d.joint : d.id;
  return "ccf:" + group + ":" + d.year + ":" + d.deadline + ":" + (d.round || "");
}

// CCFDDL supplies free-form comments. Recognize common changes in formatting
// without losing track names or treating a different numbered round as a match.
function roundName(d: CcfTarget): string {
  const name = (d.round ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  if (!d.id.startsWith("conf/")) return name;
  const base = name.replace(/\s*\(extended\)$/, "").replace(/\s+deadline$/, "");
  if (/^(?:extended|(?:paper )?submission(?: due)?)$/.test(base)) return "";
  const numbered = /^round (\d+)(?: submission)?$/.exec(base);
  if (numbered) return "round " + Number(numbered[1]);
  const ordinal = /^(first|second|third|fourth|\d+(?:st|nd|rd|th)) (?:round|submission|submission round)$/.exec(base);
  if (!ordinal) return base;
  const index = ["first", "second", "third", "fourth"].indexOf(ordinal[1]);
  return "round " + (index < 0 ? parseInt(ordinal[1], 10) : index + 1);
}

export function ccfTarget(slot: CcfSlot, record?: CcfRecord): CcfTarget {
  const { id, year, round, joint, link, deadline, zone } = slot.row;
  const target: CcfTarget = { id, year, link, deadline, zone };
  if (round) target.round = round;
  if (joint) target.joint = joint;
  const name = roundName(target);
  const siblings = record?.slots.filter(s => s.row.year === year && s.row.deadline !== deadline &&
    roundName(s.row) === name).map(s => s.row.deadline);
  if (siblings?.length) target.siblings = siblings;
  return target;
}

function resolve(target: CcfTarget, slots: CcfSlot[]) {
  const name = roundName(target);
  const rounds = slots.filter(s => roundName(s.row) === name);
  const exact = rounds.filter(s => s.row.deadline === target.deadline);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return exact.find(s => s.row.round === target.round && s.row.link === target.link);
  // Never infer which unnamed cycle moved from its position or nearest day.
  // All its previous siblings must still exist, leaving exactly one replacement.
  const siblings = new Set(target.siblings);
  if (rounds.length !== siblings.size + 1) return;
  const candidates = rounds.filter(s => !siblings.has(s.row.deadline));
  if (candidates.length !== 1) return;
  const candidate = candidates[0];
  if (target.id.startsWith("journals/") && !name && target.link !== candidate.row.link) return;
  return candidate;
}

/** Resolve against the full directory. Selection and history only affect the calendar view. */
export function matchCcfTarget(target: CcfTarget, records: readonly CcfRecord[]) {
  const sameEdition = (s: CcfSlot) => s.row.year === target.year && (!target.joint || s.row.joint === target.joint);
  const direct = records.find(r => r.venue.id === target.id && r.slots.some(sameEdition));
  const record = direct ?? (target.joint ? records.find(r => r.slots.some(sameEdition)) : undefined);
  if (!record) return;
  const slot = resolve(target, record.slots.filter(sameEdition));
  if (slot) return { record, slot };
}
