import { areas, classification, type CcfRecord } from "./ccf";

export function venueFilters() {
  return {
    rank: new Set<string>(), kind: new Set<string>(), area: new Set<string>(),
    deadline: new Set<string>(), selection: new Set<string>(),
  };
}

// Prepare labels and sort once per dataset. Search and toggles do not
// rebuild dates or re-sort hundreds of venues on every keystroke.
export function indexVenues(records: CcfRecord[]) {
  return records.map(record => {
    const { venue, slots } = record;
    const next = slots.find(s => !s.past)?.day;
    return {
      record, next, fields: areas(venue),
      deadline: next ? "upcoming" : slots.length ? "past" : "none",
      search: [venue.short, venue.name, classification(venue), ...slots.map(s => s.row.round)].join(" ").toLowerCase(),
    };
  }).sort((a, b) => (a.next ?? "9999").localeCompare(b.next ?? "9999") ||
    a.record.venue.short.localeCompare(b.record.venue.short));
}

export function filterVenues(index: ReturnType<typeof indexVenues>, filters: ReturnType<typeof venueFilters>,
  query: string, selected: (id: string) => boolean) {
  const { rank, kind, area, deadline, selection } = filters;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (group: Set<string>, value: string) => !group.size || group.has(value);
  return index.filter(item => {
    const v = item.record.venue;
    return matches(rank, v.rank) && matches(kind, v.kind) &&
      (!area.size || item.fields.some(field => area.has(field))) &&
      matches(deadline, item.deadline) && matches(selection, selected(v.id) ? "on" : "off") &&
      words.every(word => item.search.includes(word));
  }).map(item => item.record);
}
