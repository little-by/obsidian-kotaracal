import type { Project, Task } from "./model";
import type { FollowRequest, FollowView } from "./ccf-follow";
import type { SyncMethod } from "./sync";
import { classification, localLabel, pastLabel, seriesNote, sourceTime, webLink, type CcfLayer, type CcfOccurrence } from "./ccf";
import { isEnglish, locale, t } from "./i18n";
import { DIDA_ENABLED, LOCAL_INBOX, localList } from "./features";
import { canMove, dav, didaList, listLabel } from "./routing";
import { childIndex, outline, withParentDates, type OutlineRow } from "./calendar-tree";
import { placeDetail } from "./calendar-placement";
import { applyTheme, type ThemeOptions } from "./themes";
import { CalendarScroll } from "./calendar-scroll";
import { priorities, quickLabels, quickPanel, type QuickEdit, type QuickField } from "./quick-edit";
import {
  addDays, addMonths, draggedStart, localDay, monthDays, spansByDay, taskSpan, todayAgenda, weekday, weekDays, type Span,
} from "./calendar-dates";

export interface CalendarData {
  ccf?: CcfLayer;
  ccfHidden?: boolean;
  ccfFollowing?: FollowView[];
  appearance?: ThemeOptions;
  levels?: number;
  nativeSources?: ReadonlyMap<string, string>;
  tasks: Task[];
  continuous?: boolean;
  linkedIds?: string[];
  projects: Project[];
  defaultProject?: string;
  syncMethod?: SyncMethod;
  listStatus?: Record<string, string>;
  syncing: boolean;
  paused?: string;
  connected: boolean;
  lastSync: string;
  pending: number;
  issues: number;
  error: string;
}

export interface CalendarActions {
  browseCcf?(visit: (day: string) => void): void;
  setCcfVisible?(visible: boolean): void;
  followCcf?(request: FollowRequest): void;
  openCcf?(event: CcfOccurrence): void;
  rolloverCcf?(): void;
  quickEdit?: QuickEdit;
  setContinuous?(value: boolean): void;
  open(id: string): void;
  edit(id: string): void;
  create(date: string, projectId?: string): void;
  toggle(id: string): void;
  move(id: string, date: string): void;
  sync(): void;
  settings(): void;
  issues(): void;
  createChild?(parentId: string): void;
  remove?(id: string): void;
  createProject?(): void;
  editProject?(id: string): void;
  toggleItem?(id: string, itemId: string): void;
  description?(id: string): void;
}

function modeNames() {
  return {
    month: t("月", "Month"), week: t("周", "Week"), day: t("日", "Day"), agenda: t("日程", "Agenda"),
    today: t("今日待办", "Today"), undated: t("无日期", "No date"), lists: t("清单", "Lists"),
  };
}
type Mode = keyof ReturnType<typeof modeNames>;
type DetailEditor = { panel: HTMLElement; trigger: HTMLElement; saving: boolean };
const weekdays = () => isEnglish()
  ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
  : ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const months = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

function monthLabel(day: string, full = false) {
  const n = Number(day.slice(5, 7));
  if (!isEnglish()) return n + "月";
  const name = months[n - 1] ?? "";
  return full ? name : name.slice(0, 3);
}

function dateLabel(day: string, includeYear = false): string {
  const year = day.slice(0, 4);
  const date = Number(day.slice(8));
  return isEnglish()
    ? monthLabel(day) + " " + date + (includeYear ? ", " + year : "")
    : (includeYear ? year + "年" : "") + monthLabel(day) + date + "日";
}

function monthHeading(day: string) {
  const year = day.slice(0, 4);
  return isEnglish() ? monthLabel(day, true) + " " + year : year + "年" + monthLabel(day);
}

function dateWithWeekday(day: string, includeYear = false) {
  const label = dateLabel(day, includeYear);
  const dow = weekdays()[weekday(day)];
  return isEnglish() ? dow + ", " + label : label + " " + dow;
}

function schedule(span: Span, today: string) {
  const { first, last, startTime, endTime, task } = span;
  if (!first) return t("无日期", "No date");
  const end = task.isAllDay ? last : task.dueDate.slice(0, 10) || first;
  const showYear = first.slice(0, 4) !== today.slice(0, 4);
  if (first === end) {
    const time = startTime && " " + startTime + (endTime && startTime !== endTime ? "–" + endTime : "");
    return dateWithWeekday(first, showYear) + time;
  }
  return dateLabel(first, showYear) + (startTime ? " " + startTime : "") + t(" 至 ", " to ") +
    dateLabel(end, end.slice(0, 4) !== first.slice(0, 4)) + (endTime ? " " + endTime : "");
}

function projectColor(project?: Project) {
  return project?.color && /^#[a-f0-9]{6}$/i.test(project.color) ? project.color : "var(--dc-accent)";
}

// The DAV picker label already includes the service and pause status.
function projectName(project: Project) {
  return dav(project.id) ? project.name.replace(/ · (?:CalDAV|WebDAV)(?:（暂停）| \(paused\))?$/, "") : project.name;
}

function timeLabel({ first, last, startTime, endTime }: Span, day: string): string {
  if (!startTime) return "";
  if (first === last) {
    if (!endTime || endTime === startTime) return startTime;
    return startTime + "–" + (endTime === "00:00" ? "24:00" : endTime);
  }
  if (day === first) return t(startTime + " 起", "From " + startTime);
  if (day === last && endTime) return t("至 ", "Until ") + (endTime === "00:00" ? "24:00" : endTime);
  return "";
}

/** State belongs to one Obsidian pane. Incoming sync snapshots don't reset filters or navigation. */
export class CalendarView {
  private data!: CalendarData;
  private today = localDay(new Date());
  private anchor = this.today;
  private mode: Mode = "month";
  private readonly root: HTMLElement;
  private readonly nav: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly project: HTMLButtonElement;
  private readonly projectSummary: HTMLElement;
  private readonly projectMenu: HTMLElement;
  // Undefined follows all lists, including new ones. An empty set shows none.
  private visibleProjects?: Set<string>;
  private readonly projectTools: HTMLElement;
  private readonly destination: HTMLElement;
  private readonly completed: HTMLInputElement;
  private readonly academic: HTMLButtonElement;
  private readonly ccfSwitch: HTMLButtonElement;
  private followedTasks = new Map<string, FollowView>();
  private followedCalls = new Map<string, FollowView>();
  private readonly board: HTMLElement;
  private continuous = false;
  private stream?: CalendarScroll;
  private readonly detail: HTMLElement;
  private readonly detailBody: HTMLElement;
  private readonly footerStatus: HTMLElement;
  private readonly footerSync: HTMLElement;
  private readonly streamToggle: HTMLButtonElement;
  private readonly clearFooterInset?: () => void;
  private readonly resize?: ResizeObserver;
  private readonly detailResize?: ResizeObserver;
  private readonly clock?: number;
  private projects = new Map<string, Project>();
  private byId = new Map<string, Task>();
  private children = new Map<string, Task[]>();
  private spans: Span[] = [];
  private datedSpans: Span[] = [];
  private collapsed = new Set<string>();
  private openedBranches = new Set<string>();
  private foldedProjects = new Set<string>();
  private dismissedOn?: Element;
  private selected?: string;
  private editor?: DetailEditor;
  // Keep the clicked occurrence even while browsing a related task in the card.
  private origin?: { id: string; day: string; row: HTMLElement; fraction: number };
  private dragging?: { id: string; first: string; day: string };
  private capacity = 2;

  constructor(
    container: HTMLElement,
    private readonly actions: CalendarActions,
    private readonly setIcon?: (el: HTMLElement, icon: string) => void,
  ) {
    this.root = this.add(container, "div", "dida-cal");
    this.root.lang = locale();
    const header = this.add(this.root, "div", "dc-header");
    this.nav = this.add(header, "div", "dc-nav");
    this.tabs = this.add(header, "div", "dc-tabs");
    this.button(header, t("新建任务", "New task"), "plus", () => this.create(this.defaultDate()),
      "dc-new", t("新建任务", "New task"));

    const filters = this.add(this.root, "div", "dc-filters");
    const picker = this.add(filters, "div", "dc-picker");
    this.project = this.button(picker, t("按清单筛选", "Filter by list"), "list-filter",
      () => this.toggleProjectMenu(this.projectMenu.hidden), "dc-filter-toggle");
    this.project.setAttribute("aria-expanded", "false");
    this.projectSummary = this.add(this.project, "span", "dc-label");
    this.icon(this.project, "chevron-down");
    this.projectMenu = this.add(picker, "div", "dc-filter-menu");
    this.projectMenu.hidden = true;
    this.projectMenu.setAttribute("role", "group");
    this.projectMenu.setAttribute("aria-label", t("在日历中显示清单", "Lists visible in the calendar"));
    this.projectTools = this.add(picker, "div", "dc-project-tools");
    const searchBox = this.add(filters, "label", "dc-search");
    this.icon(searchBox, "search");
    this.search = this.add(searchBox, "input");
    this.search.type = "search";
    this.search.placeholder = t("搜索任务或标签", "Search tasks or tags");
    this.search.setAttribute("aria-label", this.search.placeholder);
    this.search.oninput = () => this.refilter();
    this.destination = this.add(filters, "div", "dc-destination");
    this.destination.hidden = true;
    this.destination.setAttribute("role", "status");
    const ccfTools = this.add(filters, "div", "dc-ccf-tools");
    this.academic = this.button(ccfTools, t("CCF 投稿日历 · 选择刊会与更新", "CCF submissions · Venues & updates"),
      "graduation-cap", () => this.actions.browseCcf?.(day => {
        this.search.value = "";
        this.navigate("day", day);
      }), "dc-ccf-button", "CCF");
    this.academic.hidden = true;
    this.ccfSwitch = this.makeCcfSwitch(ccfTools);
    const done = this.add(filters, "label", "dc-done");
    this.icon(done, "circle-check");
    const doneLabel = t("显示已完成", "Show completed");
    this.add(done, "span", "dc-label", doneLabel);
    done.title = doneLabel;
    this.completed = this.add(done, "input");
    this.completed.type = "checkbox";
    this.completed.setAttribute("role", "switch");
    this.completed.setAttribute("aria-label", doneLabel);
    const doneTrack = this.addTrack(done, this.completed, () => this.completed.checked, value => {
      this.completed.checked = value;
      this.refilter();
    });
    this.completed.onchange = () => {
      doneTrack.classList.toggle("is-on", this.completed.checked);
      this.refilter();
    };
    this.board = this.add(this.root, "div", "dc-board");
    this.detail = this.add(this.root, "aside", "dc-detail");
    this.detail.hidden = true;
    this.detail.setAttribute("aria-label", t("任务详情", "Task details"));
    this.detailBody = this.add(this.detail, "div", "dc-detail-body");
    this.root.onkeydown = event => {
      if (event.key === "Escape" && !this.projectMenu.hidden && !event.isComposing) {
        event.stopPropagation();
        this.toggleProjectMenu(false, true);
      } else if (event.key === "Escape" && this.selected && !event.isComposing) {
        event.stopPropagation();
        if (this.editor) this.closeEditor();
        else this.dismiss(true);
      }
    };
    this.board.onscroll = () => {
      this.stream?.scroll();
      this.positionDetail();
    };
    this.board.addEventListener("click", event => {
      const target = event.target as HTMLElement;
      if (event.detail <= 1) this.dismissedOn = undefined;
      if (this.selected && !target.closest(".dc-task")) {
        // A second click in the same gesture must not create a task after dismissal.
        if (!target.closest("button")) this.dismissedOn = target.closest(".dc-cell") ?? undefined;
        this.dismiss();
      }
    }, true);
    const footer = this.add(this.root, "div", "dc-footer");
    this.footerStatus = this.add(footer, "div", "dc-footer-status");
    this.footerStatus.setAttribute("aria-live", "polite");
    const tools = this.add(footer, "div", "dc-footer-tools");
    const setContinuous = (value: boolean) => {
      this.continuous = value;
      this.navigate(this.mode);
      this.actions.setContinuous?.(this.continuous);
    };
    const scrollLabel = t("连续滚动", "Continuous scroll");
    this.streamToggle = this.button(tools, scrollLabel, "move-vertical", () => setContinuous(!this.continuous),
      "dc-stream-switch", scrollLabel);
    this.addTrack(this.streamToggle, this.streamToggle, () => this.continuous, setContinuous);
    this.footerSync = this.add(tools, "div", "dc-footer-sync");
    this.clearFooterInset = this.observeFooter(container);

    this.clock = container.ownerDocument.defaultView?.setInterval(() => {
      if (this.data?.ccf && this.today !== localDay(new Date())) this.actions.rolloverCcf?.();
      if (this.data && (this.mode === "today" || this.today !== localDay(new Date()))) this.refresh();
    }, 60000);
    const Observer = container.ownerDocument.defaultView?.ResizeObserver;
    if (Observer) {
      // Observe the available space, not the card whose height we change.
      this.detailResize = new Observer(() => {
        this.stream?.resize();
        this.positionDetail();
        if (!this.projectMenu.hidden) this.sizeProjectMenu();
      });
      this.detailResize.observe(this.root);
      this.detailResize.observe(this.board);
      this.resize = new Observer(([entry]) => {
        if (!entry || !this.board.contains(entry.target)) return;
        // One 31px date header and 27px per task including the gap.
        const rows = Math.max(2, Math.floor((entry.contentRect.height - 31) / 27));
        if (rows !== this.capacity) {
          this.capacity = rows;
          this.refresh();
        }
      });
    }
  }

  private add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, cls = "", text?: string) {
    const el = parent.ownerDocument.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }

  private icon(parent: HTMLElement, name: string) {
    const el = this.add(parent, "span", "dc-icon");
    el.setAttribute("aria-hidden", "true");
    this.setIcon?.(el, name);
  }

  private button(parent: HTMLElement, title: string, icon: string, run: (event: MouseEvent) => void, cls = "", text?: string) {
    const el = this.add(parent, "button", cls);
    el.type = "button";
    el.title = title;
    el.setAttribute("aria-label", title);
    if (icon) this.icon(el, icon);
    if (text) this.add(el, "span", "dc-label", text);
    el.onclick = event => { event.stopPropagation(); run(event); };
    return el;
  }

  private makeCcfSwitch(parent: HTMLElement) {
    const toggle = this.add(parent, "button", "dc-ccf-switch");
    toggle.type = "button";
    toggle.hidden = true;
    toggle.setAttribute("role", "switch");
    toggle.setAttribute("aria-label", t("在日历上显示 CCF 截稿日期", "Show CCF deadlines on the calendar"));
    const checked = () => toggle.getAttribute("aria-checked") === "true";
    const set = (visible: boolean) => {
      this.paintCcfSwitch(visible);
      this.actions.setCcfVisible?.(visible);
    };
    this.addTrack(toggle, toggle, checked, set);
    toggle.onclick = event => { event.stopPropagation(); set(!checked()); };
    return toggle;
  }

  // Keep the native click and keyboard semantics of both buttons and inputs.
  private addTrack(parent: HTMLElement, toggle: HTMLElement, checked: () => boolean, set: (value: boolean) => void) {
    const track = this.add(parent, "span", "dc-track");
    track.setAttribute("aria-hidden", "true");
    let start: { id: number; x: number } | undefined;
    let swiped = false;
    toggle.addEventListener("pointerdown", event => {
      if (event.button !== 0 || start) return;
      start = { id: event.pointerId, x: event.clientX };
      swiped = false;
      toggle.setPointerCapture?.(event.pointerId);
    });
    toggle.addEventListener("pointermove", event => {
      if (!start || event.pointerId !== start.id) return;
      const delta = event.clientX - start.x;
      if (Math.abs(delta) >= 5) swiped = true;
      if (swiped) track.classList.toggle("is-on", Math.abs(delta) < 5 ? checked() : delta > 0);
    });
    toggle.addEventListener("pointerup", event => {
      if (!start || event.pointerId !== start.id) return;
      const delta = event.clientX - start.x;
      start = undefined;
      if (Math.abs(delta) >= 5) {
        swiped = true;
        if (checked() !== (delta > 0)) set(delta > 0);
      }
      track.classList.toggle("is-on", checked());
    });
    const cancel = (event: PointerEvent) => {
      if (!start || start.id !== event.pointerId) return;
      start = undefined;
      track.classList.toggle("is-on", checked());
    };
    toggle.addEventListener("pointercancel", cancel);
    toggle.addEventListener("lostpointercapture", cancel);
    toggle.addEventListener("click", event => {
      // A drag may generate a click as well. Keyboard clicks have detail 0.
      if (swiped && event.detail > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      swiped = false;
    }, true);
    return track;
  }

  private paintCcfSwitch(visible: boolean) {
    this.ccfSwitch.setAttribute("aria-checked", String(visible));
    this.ccfSwitch.firstElementChild?.classList.toggle("is-on", visible);
    this.ccfSwitch.title = visible ? t("隐藏 CCF 截稿日期，保留订阅", "Hide CCF deadlines and keep subscriptions") :
      t("显示 CCF 截稿日期", "Show CCF deadlines");
  }

  render(data: CalendarData) {
    const switched = this.data?.syncMethod !== undefined && this.data.syncMethod !== data.syncMethod;
    if (data.levels !== this.data?.levels) {
      this.collapsed.clear();
      this.openedBranches.clear();
    }
    applyTheme(this.root, data.appearance);
    if (data.continuous !== undefined && this.data?.continuous !== data.continuous) {
      this.continuous = data.continuous;
    }
    this.data = data;
    this.academic.hidden = !data.ccf;
    this.ccfSwitch.hidden = !data.ccf || !this.actions.setCcfVisible;
    this.paintCcfSwitch(!data.ccfHidden);
    this.followedTasks.clear();
    this.followedCalls.clear();
    for (const item of data.ccfFollowing ?? []) {
      this.followedTasks.set(item.taskId, item);
      if (item.key) this.followedCalls.set(item.key, item);
    }
    this.projects = new Map(data.projects.map(project => [project.id, project]));
    this.byId = new Map(data.tasks.map(task => [task.id, task]));
    this.children = childIndex(data.tasks);
    this.spans = data.tasks.map(taskSpan);
    this.datedSpans = withParentDates(this.spans, this.children);
    if (data.ccf && !data.ccfHidden) {
      // Keep this virtual calendar out of the lists, creation destinations,
      // checkboxes and all account sync operations.
      this.datedSpans = this.datedSpans.slice();
      for (const { task } of data.ccf.values()) {
        this.byId.set(task.id, task);
        this.datedSpans.push(taskSpan(task));
      }
    }
    if (this.visibleProjects?.size) {
      for (const id of this.visibleProjects) if (!this.projects.has(id)) this.visibleProjects.delete(id);
      // A disappearing list must not turn an explicit filter into "include future lists".
      if (!this.visibleProjects.size) this.visibleProjects = undefined;
      // A single filter overrides the default for double-click creation.
      // Don't silently send the first new task to the previous service.
      if (switched && this.visibleProjects?.size === 1 && !this.visibleProjects.has(data.defaultProject ?? "")) {
        this.visibleProjects = undefined;
      }
    }
    if (!this.projectMenu.hidden) this.drawProjectMenu();
    this.refresh();
    if (this.selected) {
      const task = this.byId.get(this.selected);
      if (!task) this.dismiss();
      else if (!this.editor) this.showDetail(task);
    }
    this.drawFooter();
  }

  destroy() {
    this.toggleProjectMenu(false);
    this.stream?.destroy();
    this.dismiss();
    this.clearFooterInset?.();
    this.detailResize?.disconnect();
    this.resize?.disconnect();
    this.root.ownerDocument.defaultView?.clearInterval(this.clock);
    this.root.remove();
  }

  private defaultDate() {
    return this.mode === "undated" || this.mode === "lists" ? "" : this.mode === "today" ? this.today : this.anchor;
  }

  private create(day: string) {
    this.dismiss();
    const project = this.singleProject();
    if (!project && this.data.defaultProject !== undefined && !this.projects.has(this.data.defaultProject)) {
      this.actions.settings();
      return;
    }
    this.actions.create(day, project?.id);
  }

  private refilter() {
    this.dismiss();
    this.refresh();
  }

  goTo(mode: "month" | "week" | "today" | "lists") {
    this.navigate(mode, localDay(new Date()));
  }

  private navigate(mode: Mode, day = this.anchor) {
    this.stream?.destroy();
    this.stream = undefined;
    this.mode = mode;
    this.anchor = day;
    this.board.scrollTop = 0;
    this.refilter();
  }

  private projectEditButton(container: HTMLElement, project: Project) {
    if (!this.actions.editProject || project.id.startsWith("inbox") || project.id === LOCAL_INBOX) return;
    this.button(container, t("编辑清单 ", "Edit list ") + project.name, "pencil", () => {
      this.dismiss();
      this.actions.editProject?.(project.id);
    }, "dc-project-edit");
  }

  private singleProject() {
    return this.visibleProjects?.size === 1 ? this.projects.get([...this.visibleProjects][0]) : undefined;
  }

  private closeFilterOutside = (event: Event) => {
    const path = event.composedPath();
    if (!path.includes(this.project) && !path.includes(this.projectMenu)) this.toggleProjectMenu(false);
  };

  private toggleProjectMenu(open: boolean, returnFocus = false) {
    const doc = this.root.ownerDocument;
    this.project.setAttribute("aria-expanded", String(open));
    this.projectMenu.hidden = !open;
    if (open) {
      this.dismiss();
      this.drawProjectMenu();
      this.sizeProjectMenu();
      doc.addEventListener("click", this.closeFilterOutside, true);
      doc.addEventListener("focusin", this.closeFilterOutside, true);
      this.projectMenu.querySelector("input")?.focus({ preventScroll: true });
    } else {
      doc.removeEventListener("click", this.closeFilterOutside, true);
      doc.removeEventListener("focusin", this.closeFilterOutside, true);
      if (returnFocus) this.project.focus({ preventScroll: true });
    }
  }

  private sizeProjectMenu() {
    const pane = this.root.getBoundingClientRect();
    const room = pane.bottom - this.project.getBoundingClientRect().bottom - 8;
    const lift = Math.max(0, Math.min(pane.height - 8, 220) - room);
    this.projectMenu.style.setProperty("--dc-menu-height", (room + lift) + "px");
    this.projectMenu.style.setProperty("--dc-menu-lift", lift + "px");
  }

  private drawProjectMenu() {
    const panel = this.projectMenu;
    const active = panel.querySelector<HTMLElement>(":focus")?.dataset;
    const scroll = panel.querySelector(".dc-filter-rows")?.scrollTop ?? 0;
    panel.replaceChildren();
    const top = this.add(panel, "div", "dc-filter-head");
    const label = this.add(top, "label");
    const all = this.add(label, "input", "dc-filter-all");
    all.type = "checkbox";
    label.title = t("显示全部清单，包括以后新增的清单", "Show all lists, including future lists");
    label.append(t("全选", "Select all"));
    const count = this.add(top, "span", "dc-filter-count");
    const close = this.button(top, t("收起清单筛选", "Close list filter"), "", () => this.toggleProjectMenu(false, true),
      "dc-filter-close", t("收起", "Done"));
    const rows = this.add(panel, "div", "dc-filter-rows");
    const checks: HTMLInputElement[] = [];
    const update = () => {
      all.checked = !this.visibleProjects;
      all.indeterminate = !!this.visibleProjects?.size;
      count.textContent = (this.visibleProjects?.size ?? this.projects.size) + "/" + this.projects.size;
      for (const check of checks) check.checked = this.visibleProjects?.has(check.value) ?? true;
    };
    const choose = (ids?: Set<string>, only = false) => {
      this.visibleProjects = !only && ids?.size === this.projects.size ? undefined : ids;
      update();
      this.refilter();
    };
    all.onchange = () => choose(all.checked ? undefined : new Set());
    let focus: HTMLElement = active?.close ? close : all;
    close.dataset.close = "true";
    // Count each open task once, even if it spans several days or is filtered out.
    const counts = new Map<string, number>();
    for (const task of this.data.tasks) {
      if (!task.status) counts.set(task.projectId, (counts.get(task.projectId) ?? 0) + 1);
    }
    for (const project of this.projects.values()) {
      const name = DIDA_ENABLED ? listLabel(project) : project.name;
      const row = this.add(rows, "div", "dc-filter-row");
      const item = this.add(row, "label");
      const check = this.add(item, "input");
      check.type = "checkbox";
      check.value = check.dataset.list = project.id;
      checks.push(check);
      this.add(item, "span", "dc-filter-dot").style.setProperty("--dc-color", projectColor(project));
      const info = this.add(item, "span", "dc-filter-info");
      const status = this.data.listStatus?.[project.id];
      this.add(info, "span", "dc-filter-name", status ? projectName(project) : name).title = name;
      if (status) this.add(info, "span", "dc-filter-status", status);
      if (project.id === this.data.defaultProject) {
        this.add(item, "span", "dc-filter-default", t("默认", "Default"));
      }
      const open = counts.get(project.id) ?? 0;
      const badge = this.add(item, "span", "dc-filter-open", String(open));
      badge.title = t(`${open} 项未完成`, `${open} open ${open === 1 ? "task" : "tasks"}`);
      badge.setAttribute("aria-label", badge.title);
      check.onchange = () => {
        const ids = new Set(this.visibleProjects ?? this.projects.keys());
        if (check.checked) ids.add(project.id);
        else ids.delete(project.id);
        choose(ids);
      };
      const only = this.button(row, t("只看 ", "Show only ") + name, "", () => {
        choose(new Set([project.id]), true);
        this.toggleProjectMenu(false, true);
      }, "dc-filter-only", t("只看", "Only"));
      only.dataset.only = project.id;
      if (active?.list === project.id) focus = check;
      if (active?.only === project.id) focus = only;
    }
    const footer = this.add(panel, "div", "dc-filter-footer");
    this.add(footer, "div", "dc-filter-help", t("数字为未完成任务数。筛选不改变同步范围。",
      "Counts show open tasks. Your sync settings stay unchanged."));
    const links = this.add(footer, "div", "dc-filter-actions");
    const action = (key: string, icon: string, text: string, run: () => void) => {
      const button = this.button(links, text, icon, () => {
        this.toggleProjectMenu(false, true);
        run();
      }, "", text);
      button.dataset.action = key;
      if (active?.action === key) focus = button;
    };
    if (this.actions.createProject) action("new", "plus", t("新建清单", "New list"), () => this.actions.createProject?.());
    action("settings", "settings", t("管理清单与同步", "Manage lists and sync"), () => this.actions.settings());
    update();
    rows.scrollTop = scroll;
    if (active) focus.focus({ preventScroll: true });
  }

  private drawProjectTools() {
    const tools = this.projectTools;
    tools.replaceChildren();
    const project = this.singleProject();
    const total = this.projects.size;
    const count = this.visibleProjects?.size;
    const label = project ? DIDA_ENABLED ? listLabel(project) : project.name
      : count === undefined ? t("全部清单", "All lists") : count === 0 ? t("未选清单", "No lists")
      : t(`已选 ${count}/${total} 个清单`, `${count}/${total} lists`);
    this.projectSummary.textContent = label;
    this.project.title = label;
    this.project.setAttribute("aria-description", label);
    this.drawDestination(project ?? this.projects.get(this.data.defaultProject ?? ""));
    if (project) this.projectEditButton(tools, project);
    if (this.actions.createProject) {
      this.button(tools, t("新建清单", "New list"), "plus", () => {
        this.dismiss();
        this.actions.createProject?.();
      }, "dc-project-new", t("新建清单", "New list"));
    }
  }

  private drawDestination(project?: Project) {
    const status = project && this.data.listStatus?.[project.id];
    const hint = this.destination;
    if (!project && this.data.defaultProject !== undefined) {
      const warning = t("默认清单不可用，请重新选择", "Default list unavailable. Choose another");
      if (hint.title === warning) return;
      hint.hidden = false;
      hint.title = warning;
      hint.replaceChildren();
      this.button(hint, warning, "alert-triangle", () => this.actions.settings(), "dc-warning", warning);
      return;
    }
    if (!project || !status) {
      hint.hidden = true;
      hint.replaceChildren();
      hint.removeAttribute("title");
      return;
    }
    const name = projectName(project);
    const label = t("新建到", "New in");
    const hidden = this.visibleProjects && !this.visibleProjects.has(project.id);
    const title = t(`新建任务将保存到「${name}」`, `New tasks go to “${name}”`) + " · " + status
      + (hidden ? t("。当前筛选未显示此清单。", ". The current filter hides this list.") : "");
    hint.style.setProperty("--dc-color", projectColor(project));
    if (hint.title === title) return;
    hint.hidden = false;
    hint.title = title;
    hint.replaceChildren();
    this.add(hint, "span", "dc-destination-label", label);
    this.add(hint, "span", "dc-destination-name", name);
    if (hidden) this.add(hint, "span", "dc-destination-hidden", t("未显示", "Hidden"));
    this.add(hint, "span", "dc-destination-status", status);
  }

  private drawNav(late: number) {
    const { mode, anchor } = this;
    if (mode === "month" || mode === "week") {
      if (!this.streamToggle.parentElement) this.footerSync.before(this.streamToggle);
      this.streamToggle.setAttribute("aria-pressed", String(this.continuous));
      this.streamToggle.lastElementChild?.classList.toggle("is-on", this.continuous);
      this.streamToggle.title = this.continuous
        ? t("滚轮或拖动空白处浏览，点击恢复分页", "Scroll or drag an empty area to browse. Click to return to pages.")
        : t("开启连续滚动", "Enable continuous scrolling");
    } else {
      this.streamToggle.remove();
    }
    this.tabs.replaceChildren();
    const modes = modeNames();
    for (const key of Object.keys(modes) as Mode[]) {
      const tab = this.button(this.tabs, modes[key], "", () => this.navigate(key), "", modes[key]);
      tab.setAttribute("aria-pressed", String(mode === key));
      if (key === "today" && late) {
        this.add(tab, "span", "dc-late-count", late > 99 ? "99+" : String(late));
        tab.title = t(`今日待办，另有 ${late} 项已逾期`, `Today and ${late} overdue ${late === 1 ? "task" : "tasks"}`);
      }
    }
    this.nav.replaceChildren();
    if (mode === "undated" || mode === "today" || mode === "lists") {
      this.add(this.nav, "strong", "", mode === "today" ? t("今天与逾期", "Today and overdue")
        : mode === "lists" ? t("任务清单", "Task lists") : t("无日期任务", "Unscheduled tasks"));
      return;
    }
    const isDay = mode === "day";
    const label = isDay ? dateLabel(anchor, true) : monthHeading(anchor);
    const jump = this.add(this.nav, "label", "dc-jump", label);
    this.icon(jump, "chevron-down");
    const picker = this.add(jump, "input");
    picker.type = "date";
    picker.value = anchor;
    picker.setAttribute("aria-label", t("跳转到日期", "Go to date"));
    picker.onclick = () => picker.showPicker?.();
    picker.onchange = () => {
      if (picker.value.length === 10) this.navigate(mode, picker.value);
    };
    const shift = (n: number) => this.navigate(mode, mode === "week" || isDay
      ? addDays(this.anchor, n * (isDay ? 1 : 7)) : addMonths(this.anchor, n));
    const unit = mode === "week" ? t("周", "week") : isDay ? t("天", "day") : t("个月", "month");
    const steps = this.add(this.nav, "div", "dc-steps");
    this.button(steps, t("上一", "Previous ") + unit, "chevron-left", () => shift(-1));
    this.button(steps, t("今天", "Go to today"), "", () => this.navigate(mode, localDay(new Date())), "dc-today", t("今天", "Today"));
    this.button(steps, t("下一", "Next ") + unit, "chevron-right", () => shift(1));
  }

  private observeFooter(pane: HTMLElement) {
    if (!pane.classList.contains("dida-pane")) return;
    const bar = pane.ownerDocument.querySelector<HTMLElement>(".status-bar");
    if (!bar) return;
    // The desktop status bar can float over just one split. Observe the pane's
    // outer box so changing its bottom padding doesn't retrigger measurement.
    const measure = () => {
      const bounds = pane.getBoundingClientRect();
      const rect = bar.getBoundingClientRect();
      const overlaps = rect.width && rect.height && rect.left < bounds.right && rect.right > bounds.left
        && rect.top < bounds.bottom && rect.bottom > bounds.top + bounds.height / 2
        && bar.ownerDocument.defaultView?.getComputedStyle(bar).visibility !== "hidden";
      if (overlaps) pane.style.setProperty("--dc-status-overlap", Math.ceil(bounds.bottom - rect.top) + "px");
      else pane.style.removeProperty("--dc-status-overlap");
    };
    const Observer = pane.ownerDocument.defaultView?.ResizeObserver;
    const observer = Observer && new Observer(measure);
    observer?.observe(pane, { box: "border-box" });
    observer?.observe(bar, { box: "border-box" });
    if (!observer) measure();
    return () => {
      observer?.disconnect();
      pane.style.removeProperty("--dc-status-overlap");
    };
  }

  private drawFooter() {
    const { connected, syncing, pending, error, issues, lastSync } = this.data;
    const { footerStatus, footerSync } = this;
    footerStatus.replaceChildren();
    footerSync.replaceChildren();
    const last = lastSync && new Date(lastSync).toLocaleString(locale(), {
      month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
    const local = this.data.tasks.length ? t("本地模式", "Local only")
      : DIDA_ENABLED ? t("双击空白日期新建，或连接滴答清单、DAV", "Double-click an empty date or connect Dida365 or DAV.")
      : t("双击空白日期新建任务", "Double-click an empty date to add a task.");
    const status = syncing ? t("同步中…", "Syncing…")
      : error || this.data.paused || (!connected ? local : last ? t("上次同步 ", "Last synced ") + last : t("尚未同步", "Never synced"));
    this.add(footerStatus, "span", "dc-status" + (error ? " dc-warning" : ""), status).title = status;
    footerStatus.dataset.state = error ? "error" : syncing ? "syncing" : this.data.paused ? "paused" : connected && last ? "ready" : "local";
    if (pending) this.add(footerStatus, "span", "", pending + t(" 待同步", " pending"));
    if (issues) this.button(footerStatus, t("查看待处理项", "Review sync issues"), "alert-triangle", () => this.actions.issues(),
      "dc-warning", t(issues + " 待处理", "Review (" + issues + ")"));
    const connect = DIDA_ENABLED ? t("连接滴答清单或 DAV", "Connect Dida365 or DAV") : t("连接 DAV 清单", "Connect a DAV list");
    this.button(footerSync, connected ? t("立即同步", "Sync now") : connect, connected ? "refresh-cw" : "link",
      () => connected ? this.actions.sync() : this.actions.settings(), syncing ? "dc-busy" : "",
      connected ? t("同步", "Sync") : t("连接", "Connect")).disabled = syncing;
    this.button(footerSync, t("同步设置", "Sync settings"), "settings", () => this.actions.settings());
  }

  private refresh() {
    const { mode, anchor } = this;
    const scroll = this.stream ? 0 : this.board.scrollTop;
    const saved = this.stream?.position();
    this.stream?.destroy();
    this.stream = undefined;
    const now = new Date();
    this.today = localDay(now);
    const text = this.search.value.trim().toLowerCase();
    const source = mode === "lists" || mode === "undated" ? this.spans : this.datedSpans;
    const filtered = source.filter(({ task }) =>
      (this.completed.checked || !task.status) &&
      (this.data.ccf?.has(task.id) ? mode !== "today" : !this.visibleProjects || this.visibleProjects.has(task.projectId)) &&
      (!text || [task.title, task.content, ...task.tags.map(tag => "#" + tag), ...(task.items ?? []).map(item => item.title)]
        .some(value => value.toLowerCase().includes(text))));
    // A followed deadline is a real, editable task. Don't place a second
    // read-only copy beside it. Keep the call when the list is filtered out.
    const represented = new Set<string>();
    if (this.followedCalls.size) {
      for (const { task } of filtered) {
        const follow = this.followedTasks.get(task.id);
        if (follow?.key && follow.call?.slot.day === task.startDate.slice(0, 10)) represented.add(follow.key);
      }
    }
    const events = represented.size ? filtered.filter(s => !represented.has(s.task.id)) : filtered;
    const { overdue, current } = todayAgenda(events.filter(s => !this.data.ccf?.has(s.task.id)), now);
    const late = overdue.filter(span => !span.dateSource).length;
    this.drawNav(late);
    this.drawProjectTools();
    this.resize?.disconnect();
    this.dismissedOn = undefined;
    const restoreFocus = this.origin?.row.contains(this.root.ownerDocument.activeElement);
    this.board.replaceChildren();
    this.board.dataset.mode = mode;
    const { today } = this;
    const days = mode === "lists" ? [] : mode === "undated" ? [""] : mode === "day" ? [anchor] : mode === "today" ? [today] :
      mode === "week" ? weekDays(anchor) : monthDays(anchor, mode === "month");
    const streaming = this.continuous && (mode === "month" || mode === "week");
    const groups = mode === "today" ? new Map([[today, current]]) :
      mode === "lists" || streaming ? new Map<string, Span[]>() : spansByDay(events, days);
    if (mode === "month" || mode === "week") {
      const grid = this.add(this.board, "div", "dc-grid");
      grid.style.setProperty("--dc-weeks", String(days.length / 7));
      for (const label of weekdays()) this.add(grid, "div", "dc-weekday", label);
      if (streaming) {
        const jump = this.nav.querySelector(".dc-jump")!;
        const picker = jump.querySelector("input")!;
        this.stream = new CalendarScroll(this.board, grid, mode, anchor, (row, start, capacity) => {
          for (const [day, spans] of spansByDay(events, weekDays(start))) {
            this.drawCell(row, day, today, spans, capacity);
          }
        }, day => {
          this.anchor = day;
          jump.firstChild!.nodeValue = monthHeading(day);
          picker.value = day;
        }, saved);
      } else {
        for (const [day, spans] of groups) this.drawCell(grid, day, today, spans);
        const first = grid.querySelector(".dc-cell");
        if (mode === "month" && first) this.resize?.observe(first);
      }
    } else {
      const list = this.add(this.board, "div", "dc-list");
      if (mode === "lists") {
        const sections = new Map(this.data.projects.map(p => [p.id, [] as Span[]]));
        for (const span of events) {
          const project = span.task.projectId;
          if (!sections.has(project)) sections.set(project, []);
          sections.get(project)!.push(span);
        }
        for (const [projectId, spans] of sections) {
          if (!spans.length && (text || (this.visibleProjects && !this.visibleProjects.has(projectId)))) continue;
          this.drawProject(list, projectId, spans, !!text);
        }
      }
      if (mode === "today" && overdue.length) {
        const group = this.add(list, "section", "dc-overdue");
        this.add(group, "div", "dc-list-date", late ? t("已逾期 · ", "Overdue · ") + late : t("随逾期父任务显示", "Shown with overdue parent tasks"));
        this.drawOutline(group, overdue);
      }
      for (const [day, spans] of groups) {
        if (!spans.length) continue;
        const group = this.add(list, "section");
        if (day) {
          const header = this.add(group, "div", "dc-list-date");
          const label = (day === today ? t("今天 · ", "Today · ") : "") + dateWithWeekday(day);
          this.button(header, label, "", () => this.navigate("day", day), "", label);
          this.button(header, t(day + " 新建任务", "New task on " + day), "plus", () => this.create(day));
        }
        this.drawOutline(group, spans, day);
      }
      if (!list.childElementCount) {
        const empty = this.add(list, "div", "dc-empty");
        this.icon(empty, "calendar-days");
        this.add(empty, "span", "", text || this.visibleProjects ? t("没有匹配的任务", "No matching tasks") :
          mode === "undated" ? t("暂无未安排日期的任务", "No unscheduled tasks") : mode === "day" ? t("这一天还没有任务", "No tasks for this day") :
            mode === "today" ? t("今天没有待办或逾期任务", "No tasks due today or overdue") :
              mode === "lists" ? t("清单里还没有任务", "No tasks in these lists") : t("这个月还没有任务", "No tasks this month"));
        this.button(empty, t("新建任务", "New task"), "plus", () => this.create(this.defaultDate()), "", t("新建任务", "New task"));
      }
    }
    if (!this.stream) this.board.scrollTop = scroll;
    if (this.origin) {
      // Follow a rescheduled task to another visible day. If it leaves this
      // view (or the active filter), there is no longer a row to anchor to.
      if (this.editor?.saving && !this.board.contains(this.origin.row)) {
        const next = Array.from(this.board.querySelectorAll<HTMLElement>(".dc-task"))
          .find(item => item.dataset.task === this.origin?.id);
        if (next) {
          this.origin.row = next;
          this.origin.day = next.closest<HTMLElement>(".dc-cell")?.dataset.day ?? this.origin.day;
          this.setExpanded(next, true);
        }
      }
      if (!this.board.contains(this.origin.row)) this.dismiss();
      else {
        this.positionDetail();
        if (restoreFocus) this.focusOrigin();
      }
    }
  }

  private drawProject(list: HTMLElement, id: string, spans: Span[], searching: boolean) {
    const group = this.add(list, "section", "dc-project-group");
    const header = this.add(group, "div", "dc-list-date dc-project-header");
    const project = this.projects.get(id);
    const name = project?.name ?? t("未归类", "Uncategorized");
    header.style.setProperty("--dc-color", projectColor(project));
    const folded = !searching && this.foldedProjects.has(id);
    if (spans.length && !searching) {
      const toggle = this.button(header, (folded ? t("展开清单 ", "Expand list ") : t("折叠清单 ", "Collapse list ")) + name,
        folded ? "chevron-right" : "chevron-down", () => {
          if (folded) this.foldedProjects.delete(id);
          else this.foldedProjects.add(id);
          this.refilter();
        }, "dc-project-name", name);
      toggle.setAttribute("aria-expanded", String(!folded));
    } else this.add(header, "span", "dc-project-name", name);
    this.add(header, "span", "dc-count", String(spans.length));
    if (project) {
      this.projectEditButton(header, project);
      this.button(header, t("添加到", "Add task to ") + name, "plus", () => {
        this.dismiss();
        this.foldedProjects.delete(id);
        this.actions.create("", id);
      }, "dc-project-add", !spans.length ? t("添加任务", "Add task") : "");
    }
    if (!folded) this.drawOutline(group, spans);
  }

  private drawCell(grid: HTMLElement, day: string, today: string, spans: Span[], capacity?: number) {
    const cell = this.add(grid, "div", "dc-cell");
    cell.dataset.day = day;
    cell.dataset.createHint = t("双击新建", "Double-click to add");
    const month = this.mode === "month";
    const outside = month && day.slice(0, 7) !== this.anchor.slice(0, 7);
    cell.classList.toggle("dc-outside", outside);
    if (day === today) cell.setAttribute("aria-current", "date");
    const header = this.add(cell, "div", "dc-date");
    const open = () => this.navigate("day", day);
    const date = this.button(header, t("查看 ", "View ") + day, "", open, "dc-number");
    if (!month || day.endsWith("-01")) this.add(date, "span", "dc-month", monthLabel(day));
    date.append(String(Number(day.slice(8))));
    this.button(header, t(day + " 新建任务", "New task on " + day), "plus", event => {
      if (event.detail <= 1) this.create(day);
    }, "dc-add");
    const shown = this.rowsFor(spans);
    const limit = capacity ?? (month ? this.capacity : Infinity);
    const visible = shown.slice(0, limit);
    const hidden = spans.length - visible.length;
    if (hidden) this.button(header, t(`另有 ${hidden} 项，查看当天全部任务`, `${hidden} more. View all tasks for this day`),
      "", open, "dc-more", "+" + hidden);
    for (const [index, item] of visible.entries()) this.drawTask(cell, day, item, index + 1 === limit);
    cell.ondblclick = event => {
      if (event.button !== 0 || this.dragging || (event.target !== cell && event.target !== header)) return;
      event.stopPropagation();
      if (this.selected || this.dismissedOn === cell) {
        this.dismissedOn = undefined;
        this.dismiss();
        return;
      }
      this.create(day);
    };
    cell.ondragover = event => {
      if (!this.dragging) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      cell.classList.add("dc-drop");
    };
    cell.ondragleave = () => cell.classList.remove("dc-drop");
    cell.ondrop = event => {
      const drag = this.dragging;
      if (!drag) return;
      event.preventDefault();
      cell.classList.remove("dc-drop");
      this.dragging = undefined;
      if (day !== drag.day) this.actions.move(drag.id, draggedStart(drag.first, drag.day, day));
    };
  }

  private rowsFor(spans: Span[]) {
    if (!spans.length) return [];
    return this.search.value.trim() ? outline(spans, new Set()) :
      outline(spans, this.collapsed, this.data.levels, this.openedBranches);
  }

  private drawOutline(parent: HTMLElement, spans: Span[], day?: string) {
    const searching = !!this.search.value.trim();
    const rows = this.rowsFor(spans);
    parent.classList.toggle("dc-tree", !searching && rows.some(item => item.hasChildren));
    for (const item of rows) {
      this.drawTask(parent, day ?? item.span.last, item);
    }
  }

  private drawTask(parent: HTMLElement, day: string, branch: OutlineRow, atLimit = false) {
    const grid = this.mode === "month" || this.mode === "week";
    const { span } = branch;
    const { task } = span;
    const project = this.projects.get(task.projectId);
    const row = this.add(parent, "div", "dc-task");
    row.dataset.task = task.id;
    row.dataset.priority = String(task.priority);
    if (this.origin && this.origin.id === task.id && this.origin.day === day) this.origin.row = row;
    row.style.setProperty("--dc-depth", String(Math.min(6, branch.depth)));
    if (branch.hasChildren && !this.search.value.trim()) {
      const folded = atLimit || branch.folded;
      const fold = this.button(row, (folded ? t("展开 ", "Expand ") : t("折叠 ", "Collapse ")) + task.title,
        folded ? "chevron-right" : "chevron-down", () => {
          if (folded) {
            this.collapsed.delete(task.id);
            this.openedBranches.add(task.id);
          } else {
            this.collapsed.add(task.id);
            this.openedBranches.delete(task.id);
          }
          if (atLimit) this.navigate("day", day);
          else this.refilter();
        }, "dc-fold");
      if (atLimit) fold.title = t("在日视图展开 ", "Expand in day view · ") + task.title;
      fold.setAttribute("aria-expanded", String(!folded));
    }
    const academic = this.data.ccf?.get(task.id);
    row.style.setProperty("--dc-color", academic
      ? { A: "#0d9488", B: "#7962c6", C: "#b46318" }[academic.record.venue.rank]
      : projectColor(project));
    row.classList.toggle("dc-finished", !!task.status);
    if (academic) {
      row.classList.add("dc-ccf");
      row.classList.toggle("is-history", academic.slot.past);
      this.add(row, "span", "dc-ccf-rank", (academic.slot.past ? t("参考 ", "Past ") : "") + academic.record.venue.rank);
    } else {
      const check = this.add(row, "input");
      check.type = "checkbox";
      check.checked = !!task.status;
      check.disabled = !!task.status && !this.canReopen(task);
      check.title = check.disabled ? this.reopenHint(task) : (task.status ? t("取消完成 ", "Reopen ") : t("完成 ", "Complete ")) + task.title;
      check.setAttribute("aria-label", check.title);
      check.onchange = () => { check.checked = !!task.status; this.actions.toggle(task.id); };
    }
    let time = timeLabel(span, day);
    if (this.mode === "lists" && span.first) {
      time = dateLabel(span.first) + (span.startTime ? " " + span.startTime : "");
    }
    if (this.mode === "today" && day !== this.today && !span.dateSource) {
      time = (dateLabel(day, day.slice(0, 4) !== this.today.slice(0, 4)) + " " + time).trim();
    }
    const ancestor = task.parentId && this.byId.get(task.parentId);
    const summary = [ancestor && t("父任务 ", "Parent task · ") + ancestor.title, task.title,
      span.dateSource && t("未单独排期，随上级任务显示", "Unscheduled, shown with the parent task"),
      project?.name, time, priorities[task.priority], task.repeatFlag && t("重复", "Recurring"),
      task.status === -1 ? t("已放弃", "Abandoned") : task.status ? t("已完成", "Completed") : "", ...task.tags.map(tag => "#" + tag)]
      .filter(Boolean).join(" · ");
    const open = this.add(row, "button", "dc-open");
    open.type = "button";
    open.setAttribute("aria-label", (academic ? pastLabel(academic.slot) + " · CCF " + academic.record.venue.rank + " " :
      t("查看任务 ", "View task ")) + task.title);
    const source = this.data.nativeSources?.get(task.id);
    open.setAttribute("aria-description", t(
      "单击或按空格查看详情，上下键切换任务，双击或按 Enter " + (source ? "定位原复选框" : "打开笔记"),
      "Click or press Space for details. Use the arrow keys to browse tasks. Double-click or press Enter to " +
        (source ? "go to the checkbox." : "open the note."),
    ));
    open.title = (academic ? [classification(academic.record.venue), task.title, pastLabel(academic.slot), sourceTime(academic.slot.row)].join(" · ") : summary) +
      (source ? " · " + source + t(" · 双击定位复选框", " · Double-click to go to the checkbox")
      : t(" · 双击打开笔记", " · Double-click to open the note"));
    if (source) this.icon(open, "file-text");
    this.setExpanded(row, this.origin?.row === row);
    if (task.parentId && !branch.depth) this.icon(open, "corner-down-right");
    if (time && !(academic && grid)) this.add(open, "span", "dc-time", grid ? time.split("–")[0] : time);
    const title = this.add(open, "span", "dc-title", task.title);
    if (this.followedTasks.has(task.id) || this.followedCalls.has(task.id)) title.classList.add("dc-followed-title");
    if (task.repeatFlag) this.icon(open, "repeat");
    const children = this.children.get(task.id) ?? [];
    const items = task.items ?? [];
    if (children.length || items.length) {
      const done = children.filter(t => t.status === 2).length + items.filter(i => i.status === 1).length;
      const progress = done + "/" + (children.length + items.length);
      this.add(open, "span", "dc-progress", progress).title = t("子任务与检查项完成进度 ", "Subtasks and checklist items completed ") + progress;
    }
    if (!grid) {
      if (ancestor && !branch.depth) this.add(open, "span", "dc-project", "↳ " + ancestor.title);
      if (task.tags.length) this.add(open, "span", "dc-tags", "#" + task.tags.join(" #"));
      if (project && this.mode !== "lists") this.add(open, "span", "dc-project", project.name);
    }
    // Keep the clicked element and its geometry stable until the browser has
    // dispatched the native double click. Checkboxes and row actions are separate.
    const isTitle = (event: MouseEvent) => event.target === row || open.contains(event.target as Node);
    row.onclick = event => {
      event.stopPropagation();
      if (this.dragging || !isTitle(event) || event.detail > 1) return;
      if (this.origin?.row === row && this.selected === task.id) return this.dismiss();
      if (this.origin) this.setExpanded(this.origin.row, false);
      open.focus({ preventScroll: true });
      const rect = row.getBoundingClientRect();
      const fraction = event.detail && rect.width && event.clientX >= rect.left && event.clientX <= rect.right
        ? (event.clientX - rect.left) / rect.width : 0.5;
      this.origin = { id: task.id, day, row, fraction };
      this.setExpanded(row, true);
      this.showDetail(task);
    };
    row.ondblclick = event => {
      event.stopPropagation();
      if (!this.dragging && isTitle(event)) this.openNote(task);
    };
    open.onkeydown = event => {
      if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
      if (!event.shiftKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        event.stopPropagation();
        const titles = Array.from(this.board.querySelectorAll<HTMLButtonElement>(".dc-open"));
        const next = titles[titles.indexOf(open) + (event.key === "ArrowDown" ? 1 : -1)];
        if (!next) return;
        const follow = !!this.origin && !this.origin.row.contains(next);
        next.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        next.focus({ preventScroll: true });
        if (follow) next.click();
        return;
      }
      if (event.key === "Tab" && !event.shiftKey && this.origin?.row === row) {
        event.preventDefault();
        this.detailBody.querySelector<HTMLElement>("input:enabled, button:enabled")?.focus();
        return;
      }
      if (event.key !== "Enter") return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) this.openNote(task);
    };
    if (academic) return;
    this.button(row, t("编辑 ", "Edit ") + task.title, "pencil", () => this.actions.edit(task.id), "dc-edit");
    if (grid && !task.status) {
      row.draggable = true;
      row.ondragstart = event => {
        this.dismiss();
        this.dragging = { id: task.id, first: span.dateSource ? day : span.first, day };
        if (event.dataTransfer) {
          event.dataTransfer.setData("application/x-kotaracal-task", task.id);
          event.dataTransfer.effectAllowed = "move";
        }
      };
      row.ondragend = () => { this.dragging = undefined; };
    }
  }

  private canReopen(task: Task) {
    return task.status === 2 && (dav(task.projectId) || localList(task.projectId) || (!task.repeatFlag && this.data.nativeSources?.has(task.id)));
  }

  private reopenHint(task: Task) {
    return DIDA_ENABLED && didaList(task.projectId) ? t("请在滴答清单中恢复", "Reopen in Dida365")
      : t("请在来源端恢复", "Reopen at the source");
  }

  private openNote(task: Task) {
    this.dismiss();
    const event = this.data.ccf?.get(task.id);
    if (event) return this.actions.openCcf?.(event);
    this.actions.open(task.id);
  }

  private setExpanded(row: HTMLElement, active: boolean) {
    row.classList.toggle("dc-selected", active);
    const button = row.querySelector<HTMLButtonElement>(".dc-open")!;
    button.setAttribute("aria-expanded", String(active));
    // Don't let the browser title tooltip cover the open card.
    if (active) {
      button.dataset.tooltip = button.title;
      button.removeAttribute("title");
    } else if (button.dataset.tooltip) {
      button.title = button.dataset.tooltip;
      delete button.dataset.tooltip;
    }
  }

  private focusOrigin() {
    this.origin?.row.querySelector<HTMLElement>(".dc-open")?.focus({ preventScroll: true });
  }

  private readonly outside = (event: PointerEvent) => {
    const target = event.target as Node;
    // The board handles clicks itself so that dismissing on an empty day
    // doesn't also create a task.
    if (!this.board.contains(target) && !this.detail.contains(target)) this.dismiss();
  };

  private dismiss(restoreFocus = false) {
    this.root.ownerDocument.removeEventListener("pointerdown", this.outside, true);
    if (restoreFocus) this.focusOrigin();
    if (this.origin) this.setExpanded(this.origin.row, false);
    this.origin = undefined;
    this.selected = undefined;
    this.editor = undefined;
    this.detail.hidden = true;
    this.detailBody.replaceChildren();
  }

  private positionDetail() {
    if (!this.origin || this.detail.hidden) return;
    if (!this.board.contains(this.origin.row)) return this.dismiss();
    const pane = this.root.getBoundingClientRect();
    const row = this.origin.row.getBoundingClientRect();
    if (!pane.width || !pane.height || !row.height) return; // inactive Obsidian tab
    const board = this.board.getBoundingClientRect();
    const header = this.board.querySelector(".dc-weekday")?.getBoundingClientRect();
    if (board.height && (row.bottom <= Math.max(board.top, header?.bottom ?? board.top) ||
      row.top >= board.bottom || row.right <= board.left || row.left >= board.right)) {
      this.dismiss();
      return;
    }
    const rect = this.detail.getBoundingClientRect();
    const body = this.detailBody;
    // Account for clipped content without clearing max-height on every scroll.
    const height = rect.height + Math.max(0, body.scrollHeight - body.clientHeight);
    const pos = placeDetail(pane, row, rect.width, height, this.origin.fraction);
    const { style } = this.detail;
    style.left = pos.left + "px";
    style.top = pos.top + "px";
    style.maxHeight = pos.maxHeight + "px";
    style.setProperty("--dc-tip", pos.tip + "px");
    this.detail.dataset.side = pos.side;
  }

  private closeEditor() {
    const editor = this.editor;
    if (!editor || editor.saving) return;
    this.editor = undefined;
    const task = this.selected && this.byId.get(this.selected);
    if (!task) return this.dismiss();
    this.showDetail(task);
    this.detailBody.querySelector<HTMLElement>('[data-quick="' + editor.trigger.dataset.quick + '"]')?.focus({ preventScroll: true });
  }

  private editField(task: Task, field: QuickField, trigger: HTMLElement) {
    if (this.editor?.saving || !this.actions.quickEdit) return;
    if (this.editor?.trigger === trigger) return this.closeEditor();
    this.editor?.trigger.setAttribute("aria-expanded", "false");
    this.editor?.panel.remove();
    const panel = this.add(this.detailBody, "div", "dc-quick-panel");
    this.detailBody.querySelector(".dc-about")!.after(panel);
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", t(quickLabels[field] + "设置", "Edit " + quickLabels[field]));
    trigger.setAttribute("aria-expanded", "true");
    const editor: DetailEditor = { panel, trigger, saving: false };
    this.editor = editor;
    const layout = () => {
      this.positionDetail();
      const box = this.detailBody;
      const delta = panel.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
      if (delta > 0) box.scrollTop += delta + 8;
    };
    const fail = this.add(panel, "div", "dc-quick-error dc-save-error");
    fail.setAttribute("role", "alert");
    const save = async (next: Task, family?: Task[]) => {
      if (editor.saving || this.editor !== editor) return;
      editor.saving = true;
      panel.setAttribute("aria-busy", "true");
      fail.textContent = "";
      try {
        await this.actions.quickEdit!(task, next, family);
        editor.saving = false;
        if (this.editor === editor) this.closeEditor();
      } catch (error) {
        editor.saving = false;
        panel.removeAttribute("aria-busy");
        if (this.editor !== editor) return;
        fail.textContent = error instanceof Error ? error.message : t("无法保存，请重试。", "Couldn’t save. Try again.");
        layout();
      }
    };
    quickPanel(panel, field, task, this.data.tasks, this.data.projects.filter(p => canMove(task.projectId, p.id)), localDay(new Date()),
      (next, family) => { void save(next, family); }, () => { if (this.editor === editor) this.closeEditor(); }, layout,
      this.actions.createProject && !dav(task.projectId) ? () => { this.dismiss(); this.actions.createProject?.(); } : undefined);
    panel.append(fail);
    layout();
    if (!panel.contains(panel.ownerDocument.activeElement)) {
      panel.querySelector<HTMLElement>("input:enabled,button:enabled")?.focus({ preventScroll: true });
    }
  }

  private field(parent: HTMLElement, task: Task, field: QuickField, cls: string) {
    const trigger = this.add(parent, "button", "dc-quick-trigger " + cls);
    trigger.type = "button";
    trigger.dataset.quick = field;
    trigger.setAttribute("aria-label", t("修改", "Change ") + quickLabels[field]);
    trigger.setAttribute("aria-expanded", "false");
    trigger.onclick = () => {
      if (this.actions.quickEdit) this.editField(task, field, trigger);
      else this.actions.edit(task.id);
    };
    return trigger;
  }

  private detailMeta(box: HTMLElement, task: Task) {
    const when = this.field(box, task, "date", "dc-when");
    this.icon(when, "calendar-days");
    this.add(when, "span", "", schedule(taskSpan(task), this.today));
    this.icon(when, "chevron-down");
    const info = this.add(box, "div", "dc-about");
    const project = this.projects.get(task.projectId);
    const label = this.field(info, task, "project", "dc-detail-project");
    label.style.setProperty("--dc-color", projectColor(project));
    this.add(label, "span", "", project?.name ?? t("选择清单", "Choose a list"));
    this.icon(label, "chevron-down");
    const priority = this.field(info, task, "priority", "dc-priority");
    priority.dataset.priority = String(task.priority);
    this.icon(priority, "flag");
    priority.append(priorities[task.priority] ?? t("优先级", "Priority"));
    const tags = this.field(info, task, "tags", "dc-quick-tags");
    if (!task.tags.length) tags.append(t("＋ 标签", "+ Tags"));
    else for (const tag of task.tags) this.add(tags, "span", "dc-detail-tag", "#" + tag);
    if (task.repeatFlag) {
      const repeat = this.add(info, "span", "dc-repeat");
      this.icon(repeat, "repeat");
      repeat.append(t("重复", "Recurring"));
    }
    if (task.status) this.add(info, "span", "", task.status === -1 ? t("已放弃", "Abandoned") : t("已完成", "Completed"));
  }

  private progressHeading(box: HTMLElement, title: string, done: number, total: number) {
    const heading = this.add(box, "strong", "dc-heading", title + "  ");
    this.add(heading, "span", "", done + "/" + total);
    heading.style.setProperty("--dc-progress", 100 * done / total + "%");
  }

  private followButton(parent: HTMLElement, request: FollowRequest) {
    if (!this.actions.followCcf) return;
    const active = "taskId" in request;
    const label = active ? t("取消关注", "Stop following") : t("关注截稿", "Follow deadline");
    this.button(parent, label, active ? "star-off" : "star", () => this.actions.followCcf?.(request),
      "dc-ccf-follow", label);
  }

  private showDetail(task: Task) {
    const box = this.detailBody;
    const scroll = this.selected === task.id ? box.scrollTop : 0;
    const hadFocus = box.contains(box.ownerDocument.activeElement);
    this.selected = task.id;
    this.editor = undefined;
    box.replaceChildren();
    this.detail.hidden = false;
    this.root.ownerDocument.addEventListener("pointerdown", this.outside, true);
    const head = this.add(box, "div", "dc-detail-head");
    const academic = this.data.ccf?.get(task.id);
    if (academic) {
      const { slot, record: { venue } } = academic;
      this.add(head, "strong", "", task.title);
      const close = this.button(head, t("关闭详情", "Close details"), "x", () => this.dismiss(true));
      const section = this.add(box, "div", "dc-ccf-detail");
      this.add(section, "div", "", classification(venue));
      this.add(section, "div", "", venue.name);
      this.add(section, "strong", "", pastLabel(slot) + " · " + sourceTime(slot.row));
      if (slot.time) this.add(section, "div", "", t("本机时间 · ", "Local time · ") + localLabel(slot));
      if (slot.row.abstract) this.add(section, "div", "", t("摘要或注册 · ", "Abstract or registration · ") + slot.row.abstract + " " + slot.row.zone);
      this.add(section, "div", "", t("审稿周期 · ", "Review interval · ") + slot.review);
      this.add(section, "small", "", slot.past ? seriesNote(venue.id)?.[0] ?? t("已过期，仅供参考。请核对新一轮征稿。", "Historical date only. Check the latest call.") :
        venue.kind === "journal" ? t("仅适用于所列批次或专题。请核对是否限受邀稿或会议扩展稿。", "Applies to the named call only. Check invitation or conference extension requirements.") :
          t("部分时间可能采用数据源默认值，请核对征稿页。", "Times may be source defaults. Verify the call."));
      const actions = this.add(box, "div", "dc-detail-actions");
      this.followButton(actions, this.followedCalls.get(task.id) ?? academic);
      const label = t("打开笔记", "Open note");
      this.button(actions, label, "file-text", () => this.openNote(task), "dc-note", label);
      if (webLink(slot.row.link)) {
        const link = this.add(actions, "a", "", t("查看征稿页 ↗", "View call ↗"));
        link.href = slot.row.link;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      this.positionDetail();
      box.scrollTop = scroll;
      if (hadFocus) close.focus({ preventScroll: true });
      return;
    }
    const check = this.add(head, "input");
    check.type = "checkbox";
    check.checked = !!task.status;
    check.disabled = !!task.status && !this.canReopen(task);
    check.setAttribute("aria-label", check.disabled ? this.reopenHint(task)
      : task.status ? t("取消完成当前任务", "Reopen this task") : t("完成当前任务", "Complete this task"));
    check.onchange = () => { check.checked = !!task.status; this.actions.toggle(task.id); };
    const title = this.field(this.add(head, "strong"), task, "title", "dc-quick-title");
    title.append(task.title);
    this.icon(title, "pencil");
    const close = this.button(head, t("关闭详情", "Close details"), "x", () => this.dismiss(true));
    const parent = task.parentId && this.byId.get(task.parentId);
    if (parent) this.button(box, t("查看父任务 ", "View parent task ") + parent.title, "corner-up-left",
      () => this.showDetail(parent), "dc-parent", parent.title);
    this.detailMeta(box, task);
    const actions = this.add(box, "div", "dc-detail-actions");
    const source = this.data.nativeSources?.get(task.id);
    if (source) this.add(box, "div", "dc-source", source);
    const follow = this.followedTasks.get(task.id);
    if (follow) {
      this.followButton(actions, follow);
      const call = follow.call;
      if (call) {
        const caption = t("投稿资料", "Venue note");
        this.button(actions, caption, "graduation-cap", () => this.actions.openCcf?.({ ...call, task }), "", caption);
      }
      this.add(box, "div", "dc-source", follow.warning ?? t("★ 正在跟随本轮截稿日期", "★ Following this submission round"));
    }
    const label = source ? t("定位复选框", "Go to checkbox") : t("打开笔记", "Open note");
    this.button(actions, label, "file-text", () => this.openNote(task), "dc-note", label);
    this.button(actions, t("编辑任务", "Edit task"), "pencil", () => this.actions.edit(task.id), "", t("编辑", "Edit"));
    if (this.actions.description && this.data.linkedIds?.includes(task.id)) {
      this.button(actions, t("配置笔记正文同步", "Configure note sync"), "refresh-cw", () => this.actions.description?.(task.id), "", t("正文同步", "Note sync"));
    }
    if (this.actions.remove) {
      this.button(actions, task.parentId ? t("删除此子任务", "Delete this subtask") : t("删除任务", "Delete task"), "trash-2",
        () => this.actions.remove?.(task.id), "dc-delete", t("删除", "Delete"));
    }
    if (task.content) this.add(box, "div", "dc-content", task.content);
    const items = task.items ?? [];
    if (items.length) {
      this.progressHeading(box, t("检查项", "Checklist"), items.filter(i => i.status === 1).length, items.length);
      for (const item of items) {
        const label = this.add(box, "label", "dc-related");
        const check = this.add(label, "input");
        check.type = "checkbox";
        check.checked = item.status === 1;
        check.disabled = !!task.status || !this.actions.toggleItem || !item.id;
        check.setAttribute("aria-label", t("检查项 ", "Checklist item ") + item.title);
        check.onchange = () => {
          check.checked = item.status === 1;
          this.actions.toggleItem?.(task.id, item.id);
        };
        this.add(label, "span", "", item.title);
      }
    }
    const children = this.children.get(task.id) ?? [];
    if (children.length) {
      this.progressHeading(box, t("子任务", "Subtasks"), children.filter(t => t.status === 2).length, children.length);
      for (const child of children) {
        const line = this.add(box, "div", "dc-related");
        const input = this.add(line, "input");
        input.type = "checkbox";
        input.checked = !!child.status;
        input.disabled = !!child.status && !this.canReopen(child);
        input.setAttribute("aria-label", (this.canReopen(child) ? t("取消完成子任务 ", "Reopen subtask ") : t("完成子任务 ", "Complete subtask ")) + child.title);
        input.onchange = () => { input.checked = !!child.status; this.actions.toggle(child.id); };
        this.button(line, t("查看子任务 ", "View subtask ") + child.title, "", () => this.showDetail(child), "", child.title);
        const span = taskSpan(child);
        if (span.first) this.add(line, "small", "", dateLabel(span.first));
        if (this.actions.remove) {
          this.button(line, t("删除子任务 ", "Delete subtask ") + child.title, "trash-2",
            () => this.actions.remove?.(child.id), "dc-delete");
        }
      }
    }
    if (this.actions.createChild && !task.status && !source) {
      this.button(box, t("添加子任务", "Add subtask"), "plus", () => this.actions.createChild?.(task.id), "dc-child", t("添加子任务", "Add subtask"));
    }
    this.positionDetail();
    box.scrollTop = scroll;
    if (hadFocus) close.focus({ preventScroll: true });
  }
}
