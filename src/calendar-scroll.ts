import { addDays, monthDays, weekday } from "./calendar-dates";

type Mode = "month" | "week";
type Position = { monday: string; fraction: number };

const monday = (day: string) => addDays(day, -weekday(day));
const weeks = (start: string, end: string) => Math.round((Date.parse(monday(end)) - Date.parse(start)) / 604800000);
const radius = 64;
const padding = 3;
const headerHeight = 32;

/** Native scroll surface with a bounded number of actual weeks. The empty
 * tracks give the scrollbar room to move. Recentering keeps the visible DOM
 * nodes, their focus, and the exact offset within the first week intact. */
export class CalendarScroll {
  private readonly rows = new Map<string, HTMLElement>();
  private center: string;
  private focus: string;
  private lastCenter = "";
  private height = 0;
  private viewport = 0;
  private first = -1;
  private frame?: number;
  private remaining = 0;
  private pointer?: { id: number; y: number };
  private readonly win: Window | null;
  private readonly controller: AbortController;

  constructor(
    private board: HTMLElement, private grid: HTMLElement, private mode: Mode, day: string,
    private draw: (row: HTMLElement, start: string, capacity: number) => void,
    private change: (day: string) => void, saved?: Position,
  ) {
    this.win = board.ownerDocument.defaultView;
    this.focus = day;
    this.center = monday(day);
    this.grid.classList.add("dc-stream");
    this.grid.style.setProperty("--dc-tracks", String(radius * 2 + 1));
    this.board.classList.add("dc-scrolling");
    this.controller = new (board.ownerDocument.defaultView?.AbortController ?? AbortController)();
    const signal = this.controller.signal;
    board.addEventListener("wheel", this.wheel, { passive: false, signal });
    board.addEventListener("pointerdown", event => {
      this.stop();
      this.release();
      if (event.button !== 0 || event.pointerType !== "mouse" || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement;
      if (!target.matches(".dc-cell, .dc-date")) return;
      this.pointer = { id: event.pointerId, y: event.clientY };
    }, { signal });
    board.addEventListener("pointermove", event => {
      if (!this.pointer || event.pointerId !== this.pointer.id) return;
      if (!(event.buttons & 1)) return this.release();
      const delta = this.pointer.y - event.clientY;
      if (!board.classList.contains("dc-panning")) {
        if (Math.abs(delta) < 4) return;
        board.setPointerCapture?.(event.pointerId);
        board.classList.add("dc-panning");
      }
      event.preventDefault();
      this.pointer.y = event.clientY;
      board.scrollTop += delta;
    }, { signal });
    const end = (event: PointerEvent) => { if (event.pointerId === this.pointer?.id) this.release(); };
    board.addEventListener("pointerup", end, { signal });
    board.addEventListener("pointercancel", end, { signal });
    board.addEventListener("lostpointercapture", end, { signal });
    this.resize(saved);
  }

  private release() {
    if (this.pointer && this.board.hasPointerCapture?.(this.pointer.id)) this.board.releasePointerCapture(this.pointer.id);
    this.pointer = undefined;
    this.board.classList.remove("dc-panning");
  }

  private stop() {
    if (this.frame !== undefined) this.win?.cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.remaining = 0;
  }

  destroy() {
    this.stop();
    this.release();
    this.board.classList.remove("dc-scrolling");
    this.controller.abort();
  }

  private wheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || !event.cancelable || !event.deltaY) return;
    // Trackpads and touch already supply small inertial deltas. Keep those
    // native and only ease the large steps of a notched mouse wheel.
    if (!event.deltaMode && Math.abs(event.deltaY) < 60) {
      this.stop();
      return;
    }
    event.preventDefault();
    const scale = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? this.viewport : 1;
    this.animate(event.deltaY * scale);
  };

  private animate(delta: number) {
    const win = this.win;
    if (!win?.requestAnimationFrame || win.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      this.board.scrollTop += delta;
      this.scroll();
      return;
    }
    this.remaining = Math.sign(delta) === Math.sign(this.remaining) ? this.remaining + delta : delta;
    if (this.frame !== undefined) return;
    let last = win.performance.now();
    const tick = (now: number) => {
      const fraction = 1 - Math.exp(-Math.max(1, now - last) / 60);
      last = now;
      const step = Math.abs(this.remaining) < 2 ? this.remaining : this.remaining * fraction;
      this.remaining -= step;
      this.board.scrollTop += step;
      this.frame = this.remaining ? win.requestAnimationFrame(tick) : undefined;
    };
    this.frame = win.requestAnimationFrame(tick);
  }

  private dayAt(index: number) { return addDays(this.center, (index - radius) * 7); }

  position(): Position {
    const top = this.board.scrollTop / this.height;
    return { monday: this.dayAt(Math.floor(top)), fraction: top - Math.floor(top) };
  }

  private start(day: string) {
    if (this.mode === "week") return monday(day);
    const days = monthDays(day, true);
    const visible = Math.max(1, Math.floor(this.viewport / this.height));
    const skip = Math.max(0, Math.min(days.length / 7 - visible, weeks(days[0], day) - Math.floor(visible / 2)));
    return addDays(days[0], skip * 7);
  }

  resize(saved?: Position) {
    const viewport = Math.max(1, this.board.clientHeight - headerHeight);
    if (this.viewport === viewport) return;
    const position = saved || (this.viewport > 1 ? this.position() : undefined);
    this.viewport = viewport;
    this.height = this.mode === "month" ? Math.max(88, Math.floor(viewport / 6)) :
      Math.max(196, Math.round(viewport * .84));
    this.grid.style.setProperty("--dc-row", this.height + "px");
    const start = position?.monday ?? this.start(this.focus);
    this.center = start;
    for (const row of this.rows.values()) row.remove();
    this.rows.clear();
    this.first = -1;
    this.lastCenter = "";
    this.board.scrollTop = (radius + (position?.fraction ?? 0)) * this.height;
    this.scroll();
  }

  scroll() {
    let top = this.board.scrollTop / this.height;
    if (top < 8 || top > radius * 2 - 16) {
      const shift = Math.floor(top) - radius;
      this.center = this.dayAt(Math.floor(top));
      top -= shift;
      this.first = -1;
      this.board.scrollTop = top * this.height;
    }
    const middle = this.dayAt(Math.floor(top + this.viewport / this.height / 2));
    let changed = false;
    if (middle !== this.lastCenter) {
      const next = addDays(middle, this.mode === "week" ? weekday(this.focus) : 3);
      if (this.lastCenter && (this.mode === "week" || next.slice(0, 7) !== this.focus.slice(0, 7))) {
        this.focus = next;
        this.change(next);
        changed = true;
      }
      this.lastCenter = middle;
    }
    const first = Math.floor(top) - padding;
    if (this.first !== first) {
      this.first = first;
      const last = first + 2 * padding + Math.ceil(this.viewport / this.height);
      const lower = this.dayAt(first), upper = this.dayAt(last);
      for (const [day, row] of this.rows) {
        if (day >= lower && day <= upper) continue;
        this.rows.delete(day);
        row.remove();
      }
      // Work backwards to insert new rows in chronological tab order.
      let before: HTMLElement | null = null;
      for (let index = last; index >= first; index--) {
        const day = this.dayAt(index);
        let row = this.rows.get(day);
        if (!row) {
          row = this.grid.ownerDocument.createElement("div");
          row.className = "dc-week-row";
          row.dataset.week = day;
          this.draw(row, day, Math.max(2, Math.floor((this.height - 33) / 27)));
          this.grid.insertBefore(row, before);
          this.rows.set(day, row);
          if (!changed) this.decorate(day, row);
        }
        row.style.gridRow = String(index + 2);
        before = row;
      }
    }
    if (changed) for (const [day, row] of this.rows) this.decorate(day, row);
  }

  private decorate(start: string, row: HTMLElement) {
    const week = this.mode === "week";
    const month = this.focus.slice(0, 7);
    const activeWeek = week && monday(this.focus) === start;
    // Trace the perimeter of the actual days of the month, including both
    // stepped corners when the first and last weeks contain adjacent months.
    for (let i = 0; i < 7; i++) {
      const cell = row.children[i] as HTMLElement;
      const day = cell.dataset.day!;
      const active = week ? activeWeek : day.startsWith(month);
      cell.classList.toggle("dc-outside", !active);
      cell.classList.toggle("dc-line-top", active && (week || Number(day.slice(-2)) <= 7));
      cell.classList.toggle("dc-line-bottom", active && (week || !addDays(day, 7).startsWith(month)));
      cell.classList.toggle("dc-line-left", active && (i === 0 || !week && day.endsWith("-01")));
      cell.classList.toggle("dc-line-right", active && (i === 6 || !week && !addDays(day, 1).startsWith(month)));
    }
  }
}
