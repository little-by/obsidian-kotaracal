import { App, Modal } from "obsidian";
import { localDay } from "./calendar-dates";
import { areaName, areas, classification, journalReview, kindName, localLabel, noDate, pastLabel, roundLabel,
  venueSelection, selectVenues, seriesNote, sourceTime, venueLinkLabel, visibleSlots, webLink, type CcfOptions, type CcfRecord, type CcfSlot } from "./ccf";
import { ccfSources, directoryURL, edition, importJournals, officialAsOf, venues } from "./ccf-data";
import { t } from "./i18n";
import { filterVenues, indexVenues, venueFilters } from "./ccf-filters";
import { ccfSlotKey } from "./ccf-match";
import type { FollowRequest, FollowView } from "./ccf-follow";

interface Directory {
  options(): CcfOptions;
  records(): CcfRecord[];
  change(patch: Partial<CcfOptions>): Promise<void>;
  refresh(): Promise<void>;
  following(): FollowView[];
  follow(request: FollowRequest): Promise<void>;
  open(record: CcfRecord, slot?: CcfSlot): void;
  visit?: (day: string) => void;
}
function button(row: HTMLElement, text: string, click: () => void, cls = "") {
  const b = row.createEl("button", { type: "button", text, cls });
  b.onclick = click;
  return b;
}
function link(row: HTMLElement, url: string, text: string) {
  if (!webLink(url)) return;
  const a = row.createEl("a", { href: url, text });
  a.target = "_blank";
  a.rel = "noopener noreferrer";
}

export class CcfBrowser extends Modal {
  constructor(app: App, private directory: Directory) { super(app); }
  onOpen() {
    const dir = this.directory;
    const root = this.contentEl;
    this.modalEl?.addClass("kc-ccf-modal");
    this.setTitle(t("CCF 投稿日历", "CCF submission calendar"));
    root.addClass("kc-ccf-browser");
    const tools = root.createDiv("kc-ccf-line");
    const totals = tools.createEl("strong");
    const starred = root.createEl("details", { cls: "kc-ccf-follows" });
    const starCount = starred.createEl("summary");
    const followedList = starred.createDiv("kc-ccf-followed-items");
    const byCall = new Map<string, FollowView>();
    const sources = tools.createEl("details", { cls: "kc-ccf-tools" });
    sources.createEl("summary", { text: t("数据与更新", "Data & updates") });
    const panel = root.createDiv("kc-ccf-settings");
    panel.hidden = true;
    sources.ontoggle = () => { panel.hidden = !sources.open; };
    const stamp = panel.createEl("p");
    const actions = panel.createDiv("kc-ccf-line");
    const status = root.createDiv("kc-ccf-status");
    status.setAttribute("role", "status");
    if (dir.options().hidden) {
      root.createEl("small", { text: t("CCF 截稿日期已隐藏，仍可管理订阅。打开日历上「CCF」旁的开关即可恢复显示。", "CCF deadlines are hidden. You can still edit subscriptions. Use the switch beside CCF on the calendar to show them again.") });
    }
    const update = button(actions, t("立即更新会议", "Refresh conferences"), () => {
      void run(() => dir.refresh(), t("会议数据已更新。", "Conference dates updated."));
    }, "kc-ccf-refresh");
    const upload = actions.createEl("input", { type: "file" });
    upload.accept = ".json";
    upload.hidden = true;
    button(actions, t("导入期刊更新", "Import journal data"), () => upload.click());
    upload.onchange = () => {
      const file = upload.files?.[0];
      upload.value = "";
      if (!file) return;
      void run(async () => {
        if (file.size > 2_000_000) throw new Error(t("请使用小于 2 MB 的 JSON 文件。", "Choose a JSON file under 2 MB."));
        const journals = importJournals(JSON.parse(await file.text()));
        if (journals.asOf < ccfSources(dir.options()).journal.asOf) throw new Error(t("该文件早于当前数据。", "This file predates your current data."));
        await dir.change({ journals });
      }, t("期刊数据已更新。", "Journal data updated."));
    };
    const reset = button(actions, t("恢复内置数据", "Use bundled data"),
      () => void run(() => dir.change({ journals: undefined, feed: undefined, weekly: false })));
    link(actions, directoryURL, t("CCF 原目录", "CCF directory"));
    panel.createEl("p", { text: t(
      "更新会议时只从 ccfddl.com 下载公开数据，不提交笔记、筛选或账号。官网补录随插件更新。历史日期取自能核实的征稿记录，可能还有更新的届次。部分时区和钟点采用数据源默认值。导入新版 ccf-journals.json 会替换全部期刊资料。",
      "Refresh downloads public data from ccfddl.com without sending notes, selections or accounts. Supplementary calls ship with the plugin. Historical records can predate the last edition. Times and zones may be defaults. Importing ccf-journals.json replaces all journal data.") });
    const settings = root.createDiv("kc-ccf-line kc-ccf-switches");
    function toggle(parent: HTMLElement, name: string, key: string, apply: (on: boolean) => Partial<CcfOptions>) {
      const label = parent.createEl("label");
      const input = label.createEl("input", { type: "checkbox", cls: "kc-ccf-" + key });
      label.createSpan({ text: name });
      input.onchange = () => void run(() => dir.change(apply(input.checked)));
      return input;
    }
    const weekly = toggle(panel, t("每周自动更新会议", "Refresh conferences weekly"), "weekly", weekly => ({ weekly }));
    const history = toggle(settings, t("显示历史参考", "Show historical dates"), "history", history => ({ history }));
    const newcomers = toggle(settings, t("自动显示新收录的刊会", "Show newly listed venues"), "new", includeNew => {
      const selected = venueSelection(dir.options());
      return { includeNew, exceptions: venues.filter(v => selected(v.id) !== includeNew).map(v => v.id) };
    });
    const find = root.createDiv("kc-ccf-line kc-ccf-find");
    const search = find.createEl("input", { type: "search", cls: "kc-ccf-search" });
    search.placeholder = t("搜索简称、全称、研究领域或专题", "Find venues, fields or special issues");
    search.setAttribute("aria-label", search.placeholder);
    search.oninput = () => render(true);
    const filters = venueFilters();
    const chips: { input: HTMLButtonElement; set: Set<string>; value: string }[] = [];
    const clear = button(find, t("清空筛选", "Clear filters"), () => {
      search.value = "";
      for (const set of Object.values(filters)) set.clear();
      fields.open = false;
      render(true);
    }, "kc-ccf-clear");
    const controls = root.createDiv("kc-ccf-filters");
    function group(parent: HTMLElement, key: keyof typeof filters, title: string, choices: [string, string][]) {
      const set = filters[key];
      const row = parent.createDiv("kc-ccf-group kc-ccf-filter-" + key);
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", title);
      if (key !== "area") row.createSpan({ text: title, cls: "kc-ccf-label" });
      for (const [value, label] of choices) {
        const chip = button(row, label, () => {
          if (set.has(value)) set.delete(value);
          else set.add(value);
          render(true);
        }, "kc-ccf-chip");
        chip.value = value;
        chips.push({ input: chip, set, value });
      }
    }
    const ranks = controls.createDiv("kc-ccf-line");
    group(ranks, "rank", t("类别", "Rank"), [["A", "A"], ["B", "B"], ["C", "C"]]);
    group(ranks, "kind", t("类型", "Type"), [["conference", t("会议", "Conferences")], ["journal", t("期刊", "Journals")]]);
    const states = controls.createDiv("kc-ccf-line");
    group(states, "deadline", t("日期", "Dates"), [["upcoming", t("待截稿", "Upcoming")],
      ["past", t("仅历史", "Past only")], ["none", t("暂无日期", "Undated")]]);
    group(states, "selection", t("日历", "Calendar"), [["on", t("已选", "Selected")], ["off", t("未选", "Unselected")]]);
    const fields = controls.createEl("details", { cls: "kc-ccf-fields" });
    const fieldSummary = fields.createEl("summary");
    group(fields, "area", t("研究领域", "Fields"),
      Array.from(new Set(venues.flatMap(areas)), a => [a, areaName(a)]));
    controls.createDiv({ cls: "kc-ccf-tip", text: t("每组可多选，不选则不限。筛选只改变下方结果，不会改变日历。",
      "Select any combination. Empty groups match all. Filters don’t change the calendar.") });
    const bulk = root.createDiv("kc-ccf-line kc-ccf-bulk");
    const count = bulk.createEl("strong");
    count.setAttribute("aria-live", "polite");
    let matches: CcfRecord[] = [];
    function checkAll(checked: boolean) {
      const ids = matches.filter(r => included(r.venue.id) !== checked).map(r => r.venue.id);
      if (!ids.length) return;
      void run(() => dir.change({ exceptions: selectVenues(dir.options(), ids, checked) }), checked
        ? t(`已新增 ${ids.length} 项，保留其他选择。`, `Added ${ids.length} venues. Other selections kept.`)
        : t(`已取消 ${ids.length} 项，保留其他选择。`, `Deselected ${ids.length} venues. Other selections kept.`));
    }
    const yes = button(bulk, t("全选结果", "Select results"), () => checkAll(true), "kc-ccf-all");
    const no = button(bulk, t("取消选中结果", "Deselect results"), () => checkAll(false), "kc-ccf-none");
    const only = button(bulk, t("只选结果", "Select only results"), () => {
      const other = venues.filter(v => included(v.id)).length - matches.filter(r => included(r.venue.id)).length;
      question.setText(t("将只保留这 " + matches.length + " 项，取消其他 " + other + " 项并关闭自动选中新刊会。已建笔记不受影响。",
        "Keep only these " + matches.length + " venues, deselect " + other + " others and turn off automatic selection of new venues? Notes are kept."));
      confirm.hidden = false;
      cancel.focus();
    }, "kc-ccf-only");
    const confirm = root.createDiv("kc-ccf-confirm");
    const question = confirm.createDiv();
    const bar = confirm.createDiv("kc-ccf-line");
    const cancel = button(bar, t("取消", "Cancel"), () => { confirm.hidden = true; only.focus(); });
    button(bar, t("确认只选结果", "Confirm selection"), () => {
      const ids = matches.map(r => r.venue.id);
      if (!ids.length) return;
      confirm.hidden = true;
      void run(async () => {
        await dir.change({ includeNew: false, exceptions: ids });
        if (filters.selection.delete("off")) filters.selection.add("on");
      }, t(`日历已保留这 ${ids.length} 项。`, `Kept only these ${ids.length} venues.`));
    }, "mod-cta kc-ccf-apply-only");
    const list = root.createDiv("kc-ccf-results");
    const pageSize = 40;
    let limit = pageSize;
    let records: CcfRecord[] | undefined;
    let index: ReturnType<typeof indexVenues> = [];
    let included = venueSelection(dir.options());
    let opened = new Set<string | null>();
    const today = localDay(new Date());
    let saving = false;
    async function run(action: () => Promise<void>, success = "") {
      if (saving) return;
      saving = true;
      const old = list.scrollTop;
      status.setText(t("处理中…", "Working…"));
      status.classList.remove("dida-error");
      update.disabled = true;
      root.setAttribute("aria-busy", "true");
      try {
        await action();
        status.setText(success);
      } catch (e) {
        status.addClass("dida-error");
        status.setText(e instanceof Error ? e.message : t("未能保存，请重试。", "Could not save. Try again."));
      } finally {
        saving = false;
        update.disabled = false;
        root.removeAttribute("aria-busy");
        if (root.isConnected) { render(); list.scrollTop = old; }
      }
    }
    function render(resetScroll = false) {
      if (resetScroll && !saving && !status.classList.contains("dida-error")) status.setText("");
      const o = dir.options();
      const follows = dir.following();
      starCount.setText(t(`★ 我的关注 · ${follows.length}`, `★ Following · ${follows.length}`));
      followedList.empty();
      followedList.createEl("small", { text: t(
        "目录勾选只控制日历显示。展开刊会，点「关注截稿」将单个轮次加入 CCF 清单。隐藏日历图层不会隐藏清单任务。",
        "Directory checkboxes control calendar visibility. Expand a venue and follow a single round to add it to CCF. Hiding the overlay keeps list tasks visible.") });
      byCall.clear();
      for (const item of follows.sort((a, b) => a.date.localeCompare(b.date))) {
        if (item.key) byCall.set(item.key, item);
        const row = followedList.createDiv("kc-ccf-followed-item");
        const body = row.createDiv();
        body.createEl("strong", { text: item.title });
        body.createEl("small", { text: item.date.replace("T", " ") + " · " + item.list });
        if (item.warning) body.createEl("small", { text: item.warning, cls: "kc-ccf-warning" });
        button(row, t("取消关注", "Stop following"), () => void run(() => dir.follow({ taskId: item.taskId })), "kc-ccf-stop");
      }
      const sources = ccfSources(o);
      stamp.setText([t("目录", "Directory") + " " + edition, "CCFDDL " + sources.feedAsOf,
        t("会议补录", "Additional calls") + " " + officialAsOf,
        t("期刊", "Journals") + " " + sources.journal.asOf].join("  ·  "));
      reset.hidden = !o.feed && !o.journals;
      weekly.checked = !!o.weekly;
      history.checked = o.history !== false;
      newcomers.checked = o.includeNew !== false;
      confirm.hidden = true;
      included = venueSelection(o);
      const total = venues.filter(v => included(v.id)).length;
      totals.setText(t("日历已选 ", "Selected ") + total + " / " + venues.length);
      for (const { input, set, value } of chips) input.setAttribute("aria-pressed", String(set.has(value)));
      clear.disabled = !search.value && !Object.values(filters).some(set => set.size);
      fieldSummary.setText(t("研究领域 · ", "Fields · ") + (filters.area.size
        ? [...filters.area].map(areaName).join(t("、", ", ")) : t("全部", "All")));
      const data = dir.records();
      if (data !== records) {
        records = data;
        index = indexVenues(data);
      }
      matches = filterVenues(index, filters, search.value, included);
      const checked = matches.filter(r => included(r.venue.id)).length;
      only.disabled = !matches.length || matches.length === venues.length ||
        (checked === total && checked === matches.length && !newcomers.checked);
      const undated = matches.filter(r => !r.slots.length).length;
      count.setText(t("结果已选 ", "In results ") + checked + " / " + matches.length +
        (undated ? t(` · ${undated} 项暂无日期`, ` · ${undated} undated`) : ""));
      yes.disabled = checked === matches.length;
      no.disabled = !checked;
      opened = new Set(Array.from(list.querySelectorAll("details[open]"), el => el.getAttribute("data-id")));
      list.empty();
      if (resetScroll) { list.scrollTop = 0; limit = pageSize; }
      if (!matches.length) list.createEl("p", { text: t("没有符合条件的刊会。", "No matching venues.") });
      append(0);
    }
    function append(from: number) {
      for (const record of matches.slice(from, limit)) {
        const v = record.venue;
        const row = list.createDiv("kc-ccf-entry");
        const check = row.createEl("input", { type: "checkbox", cls: "kc-ccf-pick" });
        check.setAttribute("aria-label", t("显示 ", "Show ") + v.short + " · " + v.name);
        check.value = v.id;
        check.checked = included(v.id);
        check.onchange = () => void run(() => dir.change({ exceptions: selectVenues(dir.options(), [v.id], check.checked) }));
        const detail = row.createEl("details");
        detail.dataset.id = v.id;
        const summary = detail.createEl("summary");
        const label = summary.createSpan({ cls: "kc-ccf-id" });
        label.createSpan({ text: v.rank, cls: "kc-ccf-rank is-" + v.rank });
        label.createEl("strong", { text: v.short });
        label.createEl("small", { text: kindName(v) });
        const closest = record.slots.find(s => !s.past) ?? record.slots.at(-1);
        summary.createEl("small", { text: closest ? (closest.past ? t("历史 ", "Past ") : "") + closest.day : noDate(record),
          cls: "kc-ccf-next" + (!closest || closest.past ? " is-reference" : "") });
        let populated = false;
        function expand() {
          if (populated || !detail.open) return;
          populated = true;
          const info = detail.createDiv("kc-ccf-info");
          info.createEl("strong", { text: v.name });
          info.createDiv({ text: classification(v) });
          if (v.kind === "journal") {
            info.createEl("p", { text: record.info?.closed ? noDate(record) : journalReview(record.info) });
            if (closest) info.createEl("small", { text: t("日期仅限所列批次或专题，部分只接受受邀稿或会议扩展稿。投稿前请核对征稿页。",
              "Dates apply to the named rounds only. Check each call for invitation or conference extension requirements.") });
          }
          const links = info.createDiv("kc-ccf-line");
          link(links, v.url, venueLinkLabel(v));
          const series = seriesNote(v.id);
          if (series) link(links, series[1], series[0]);
          if (record.info) link(links, record.info.link, t("期刊来源", "Journal source"));
          if (record.info?.submissionLink) link(links, record.info.submissionLink, t("投稿信息", "Submission information"));
          if (!closest || v.kind === "journal") {
            button(links, t("打开资料笔记", "Open venue note"), () => dir.open(record), "kc-ccf-note");
          }
          const shown = visibleSlots(record, { history: true }, today);
          for (const slot of [...shown.filter(s => !s.past), ...shown.filter(s => s.past).reverse()]) {
            const line = info.createDiv("kc-ccf-date");
            line.createEl("strong", { text: pastLabel(slot) + " · " + roundLabel(slot.row) });
            line.createDiv({ text: sourceTime(slot.row) + (slot.time ? t(" · 本机 ", " · Local ") + localLabel(slot) : "") });
            if (v.kind === "conference" || slot.row.notification) line.createDiv({ text: slot.review });
            const bar = line.createDiv("kc-ccf-line");
            link(bar, slot.row.link, t("征稿页", "Call for papers"));
            const follow = byCall.get(ccfSlotKey(slot));
            const label = follow ? t("★ 已关注", "★ Following") : t("☆ 关注截稿", "☆ Follow deadline");
            const star = button(bar, label, () => void run(() => dir.follow(follow ? { taskId: follow.taskId } :
              { record, slot })), "kc-ccf-follow");
            star.setAttribute("aria-pressed", String(!!follow));
            star.title = follow ? t("取消关注", "Stop following") : t("将本轮加入 CCF 清单", "Add this round to the CCF list");
            if (check.checked && dir.visit && (!slot.past || history.checked)) {
              button(bar, dir.options().hidden ? t("显示并定位", "Show and locate") : t("定位日期", "Show day"), () => {
                if (!dir.options().hidden) return dir.visit?.(slot.day);
                void run(async () => {
                  await dir.change({ hidden: false });
                  dir.visit?.(slot.day);
                });
              });
            }
            button(bar, t("打开笔记", "Open note"), () => dir.open(record, slot), "kc-ccf-note");
          }
        }
        detail.ontoggle = expand;
        if (opened.has(v.id)) { detail.open = true; expand(); }
      }
      if (limit < matches.length) {
        const more = button(list, t("显示更多", "Show more") + " · " + limit + " / " + matches.length, () => {
          const from = limit;
          limit += pageSize;
          more.remove();
          append(from);
          list.querySelectorAll<HTMLInputElement>(".kc-ccf-pick")[from]?.focus({ preventScroll: true });
        }, "kc-ccf-more");
      }
    }
    render();
  }
  onClose() { this.contentEl.empty(); }
}
