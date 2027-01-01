const icons: Record<string, string> = {
  "list-filter": "M3 6h18M6 12h12M10 18h4",
  "circle-check": "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M8 12l3 3 5-6",
  "move-vertical": "M12 2v20M8 6l4-4 4 4M8 18l4 4 4-4",
  "graduation-cap": "M1 9 12 4 23 9 12 14zM5 11v6q7 5 14 0v-6M23 9v7",
  "refresh-cw": "M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6",
  "trash-2": "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  flag: "M5 21V4c6-5 9 5 15 0v10c-6 5-9-5-15 0",
  "chevron-up": "M6 15l6-6 6 6",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-right": "M9 6l6 6-6 6",
  "chevron-left": "M15 6l-6 6 6 6",
  plus: "M12 5v14M5 12h14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  pencil: "M4 16L17 3l4 4-13 13-5 1zM14 6l4 4",
  x: "M6 6l12 12M18 6L6 18",
  "corner-up-left": "M9 3L4 8l5 5M4 8h11a5 5 0 0 1 5 5v7",
  "corner-down-right": "M15 11l5 5-5 5m5-5H9a5 5 0 0 1-5-5V4",
  "file-text": "M6 2h8l5 5v15H5V2zM14 2v6h5M9 12h6m-6 4h6",
  repeat: "M16 2l4 4-4 4M20 6H7a4 4 0 0 0-4 4v2M8 22l-4-4 4-4M4 18h13a4 4 0 0 0 4-4v-2",
  link: "M11 6l2-2a5 5 0 0 1 7 7l-4 4a5 5 0 0 1-7 0M13 18l-2 2a5 5 0 0 1-7-7l4-4a5 5 0 0 1 7 0",
  "calendar-days": "M3 5h18v16H3zM3 10h18M8 3v4m8-4v4M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1",
  settings: "M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z",
  contrast: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 3v18M15 5v14m3-12v10",
  palette: "M12 3a9 9 0 0 0 0 18h.5a2 2 0 0 0 1.6-3.2 2 2 0 0 1 1.6-3.2H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3ZM7 12h.4M9 8.5h.4M13 7h.4M16.5 9h.4",
};
export function icon(parent: HTMLElement, name: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  path.setAttribute("d", icons[name] || "");
  svg.append(path);
  parent.append(svg);
}
