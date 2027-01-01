import { Notice, requestUrl, type App } from "obsidian";
import type { State } from "./sync";
import { localDay } from "./calendar-dates";
import { t } from "./i18n";
import { calendarLayer, initialCcfOptions, localLabel, pastLabel, type CcfOptions, type CcfRecord, type CcfSlot } from "./ccf";
import { ccfSlotKey, matchCcfTarget } from "./ccf-match";
import { createFollow, followTitle, followViews, redateFollow, resumeFollow, type FollowRequest } from "./ccf-follow";
import { confirmCcfFollow } from "./ccf-follow-dialog";
import { ccfDestination } from "./ccf-destination";
import { methodLabel } from "./default-lists";
import { assertRoute, listLabel } from "./routing";
import type { Project } from "./model";
import { buildCcf, ccfSources, conferenceURL, directoryURL, updateFeed, venues } from "./ccf-data";
import { venueNote } from "./ccf-notes";
import { CcfBrowser } from "./ccf-browser";

const hour = 3600000;
interface FollowActions {
  destination(): ReturnType<typeof ccfDestination>;
  ensureDidaList(project?: Project): Promise<Project>;
  edited(): void;
}

export class CcfService {
  private cache?: { day: string; options: CcfOptions; result: ReturnType<typeof buildCcf> };
  private initial?: CcfOptions;
  private timer?: number;
  private modal?: CcfBrowser;
  private lastAttempt = 0;
  private running?: Promise<void>;
  private stopped = false;

  constructor(private app: App, private state: State, private serial: (action: () => Promise<void>) => Promise<void>,
    private persist: (state: State) => Promise<void>, private report: (e: unknown) => void,
    private actions: FollowActions) {}

  private options = () => this.state.ccf?.catalog === "ABC" ? this.state.ccf :
    (this.initial ??= initialCcfOptions(this.state.ccf ?? {}, venues));
  private data() {
    const day = localDay(new Date());
    const options = this.options();
    const previous = this.cache;
    if (!previous || previous.day !== day || previous.options.feed !== options.feed || previous.options.journals !== options.journals) {
      this.cache = { day, options, result: buildCcf(options, day) };
    } else if (previous.options.includeNew !== options.includeNew || previous.options.exceptions !== options.exceptions ||
        previous.options.history !== options.history) {
      const { records } = previous.result;
      this.cache = { day, options, result: { records, layer: calendarLayer(records, options, day) } };
    }
    return this.cache!.result;
  }
  layer() { return this.state.ccfEnabled ? this.data().layer : undefined; }
  setVisible(visible: boolean) { return this.change({ hidden: !visible }); }
  private hasFollows() { return this.state.entries.some(e => e.ccfFollow && !e.ccfFollow.paused); }
  following = () => this.state.ccfEnabled && this.hasFollows()
    ? followViews(this.state, this.data().records) : [];

  // Called inside the same serial transaction as a data update or sync.
  // Save new source dates and the corresponding edits together. A failed
  // write must leave both the visible calendar and the sync queue untouched.
  async reconcile(update?: CcfOptions) {
    if (!this.state.ccfEnabled || this.stopped || !this.hasFollows()) return;
    const day = localDay(new Date());
    const data = update ? buildCcf(update, day) : this.data();
    let changed = 0, moved = 0;
    const entries = this.state.entries.map(e => {
      const next = redateFollow(e, data.records);
      if (!next) return e;
      changed++;
      if (next.task !== e.task) moved++;
      return next;
    });
    if (!update && !changed) return;
    await this.persist({ ...this.state, entries, ccf: update ?? this.state.ccf });
    if (update) {
      this.state.ccf = update;
      this.cache = { day, options: update, result: data };
    }
    entries.forEach((e, i) => {
      if (e !== this.state.entries[i]) Object.assign(this.state.entries[i], e);
    });
    if (moved) {
      this.actions.edited();
      new Notice(t(`已更新 ${moved} 个关注的截稿日期。`, `Updated ${moved} followed deadlines.`));
    }
  }

  follow = async (request: FollowRequest) => {
    if (this.stopped || !this.state.ccfEnabled) return;
    const state = this.state;
    const stale = () => new Error(t("日期、关注或目标清单已变更，请重新选择。", "The deadline, follow or list changed. Select it again."));
    const stop = "taskId" in request;
    const key = !stop && ccfSlotKey(request.slot);
    const existing = () => state.entries.find(e => {
      if (!e.ccfFollow || e.cleanup) return false;
      if ("taskId" in request) return e.task.id === request.taskId && !e.ccfFollow.paused;
      const current = matchCcfTarget(e.ccfFollow.target, this.data().records);
      return current && ccfSlotKey(current.slot) === key;
    });
    const entry = existing();
    if (stop ? !entry : entry && !entry.ccfFollow?.paused) throw stale();
    const project = state.projects.find(p => p.id === entry?.task.projectId);
    const destination = stop ? undefined : this.actions.destination();
    if (destination?.error) throw new Error(destination.error);
    if (!stop && entry && destination?.project?.id !== entry.task.projectId) {
      throw new Error(t("原任务仍保留在其他清单。请切回原同步方式或在清单中核对该任务。", "The existing task belongs to a different list. Switch back to its service or check that task first."));
    }
    const secret = state.secretId;
    const previous = entry?.ccfFollow;
    const original = entry?.task;
    const name = destination ? methodLabel(destination.method) + " · CCF" : project ? listLabel(project) : "CCF";
    const weekly = !!this.options().weekly;
    const decision = await confirmCcfFollow(this.app, {
      title: stop ? entry!.task.title : followTitle(request.record, request.slot),
      date: stop ? entry!.task.startDate.replace("T", " ") : pastLabel(request.slot) + " · " + localLabel(request.slot),
      destination: name, create: !!destination?.create, stopping: stop, resume: !stop && !!entry,
      weekly, cloud: destination?.method !== "local", manual: !state.interval,
      conference: !stop && request.record.venue.kind === "conference",
    });
    if (!decision) return;
    await this.serial(async () => {
      if (this.stopped || !state.ccfEnabled || existing() !== entry || previous !== entry?.ccfFollow ||
          original !== entry?.task || weekly !== !!this.options().weekly) throw stale();
      if ("taskId" in request) {
        if (!entry?.ccfFollow) throw stale();
        const ccfFollow = { ...entry.ccfFollow, paused: true };
        await this.persist({ ...state, entries: state.entries.map(e => e === entry ? { ...e, ccfFollow } : e) });
        entry.ccfFollow = ccfFollow;
        new Notice(t("已取消关注，原任务已保留。", "Stopped following. Task kept."));
        return;
      }
      const current = this.actions.destination();
      if (!destination || current.error || current.method !== destination.method || current.project?.id !== destination.project?.id ||
          secret !== state.secretId || !this.data().records.some(r => r === request.record) ||
          !request.record.slots.includes(request.slot)) throw stale();
      const target = current.method === "dida" ? await this.actions.ensureDidaList(current.project) :
        current.project ?? (current.method === "local" && current.create
          ? { id: "local:" + crypto.randomUUID(), name: "CCF", color: "#5865ce" } : undefined);
      if (!target || this.stopped) throw stale();
      const saved = entry ? resumeFollow(entry, request) : createFollow(request.record, request.slot, target.id);
      assertRoute(saved);
      const ccf = { ...this.options(), weekly: decision.weekly };
      const projects = current.create && current.method === "local" ? [...state.projects, target] : state.projects;
      const entries = entry ? state.entries.map(e => e === entry ? saved : e) : [...state.entries, saved];
      await this.persist({ ...state, projects, entries, ccf });
      if (entry) Object.assign(entry, saved);
      else state.entries.push(saved);
      state.projects = projects;
      state.ccf = ccf;
      if (weekly !== decision.weekly) this.schedule();
      if (current.method !== "local") this.actions.edited();
      new Notice(t("已关注 · ", "Following · ") + name);
    });
  };

  private change = (patch: Partial<CcfOptions>) => this.serial(async () => {
    if (this.stopped || !this.state.ccfEnabled) return;
    const ccf = { ...this.options(), ...patch };
    if (("feed" in patch || "journals" in patch) && this.hasFollows()) {
      await this.reconcile(ccf);
    } else {
      await this.persist({ ...this.state, ccf });
      this.state.ccf = ccf;
    }
    if ("weekly" in patch) this.schedule();
  });

  private refresh = () => {
    if (!this.running) {
      this.lastAttempt = Date.now();
      this.running = this.fetchDates().finally(() => { this.running = undefined; });
    }
    return this.running;
  };
  private async fetchDates() {
    try {
      const response = await requestUrl({ url: conferenceURL, method: "GET", throw: false });
      if (this.stopped || !this.state.ccfEnabled) return;
      if (response.status !== 200 || response.text.length > 16_000_000) throw new Error();
      const feed = updateFeed(JSON.parse(response.text));
      await this.change({ feed });
    } catch {
      throw new Error(t("未能更新会议，仍使用上次数据。请检查网络或稍后重试。", "Conference update failed. Previous data kept. Check the network and try again."));
    }
  }
  check = () => {
    const prefs = this.options();
    if (this.stopped || !this.state.ccfEnabled || !prefs.weekly || window.navigator.onLine === false ||
        Date.now() - this.lastAttempt < hour || Date.now() - (ccfSources(prefs).feed?.fetched ?? 0) < 7 * 24 * hour) return;
    void this.refresh().catch(this.report);
  };
  schedule() {
    window.clearInterval(this.timer);
    if (!this.state.ccfEnabled || this.stopped) {
      this.modal?.close();
      this.modal = undefined;
      this.cache = undefined;
      return;
    }
    // The bundled directory may have changed during a plugin upgrade.
    if (this.hasFollows()) {
      void this.serial(() => this.reconcile()).catch(this.report);
    }
    if (!this.options().weekly) return;
    this.timer = window.setInterval(this.check, hour);
    this.check();
  }
  stop() { this.stopped = true; this.schedule(); }

  open = (record: CcfRecord, slot?: CcfSlot) => {
    this.modal?.close();
    this.modal = undefined;
    void this.serial(async () => {
      if (this.stopped || !this.state.ccfEnabled) return;
      const sources = ccfSources(this.options());
      const date = record.venue.kind === "journal" ? sources.journal.asOf : sources.asOf;
      const result = await venueNote(this.app, this.state.folder, record, slot, directoryURL, date);
      if (this.stopped) return;
      if (result.preserved) new Notice(t("已有文件或资料区被编辑，未覆盖。最新日期请查看投稿日历。",
        "Existing content kept. Check the submission calendar for current dates."));
      await this.app.workspace.getLeaf("tab").openFile(result.file);
    }).catch(this.report);
  };
  browse = (visit?: (day: string) => void) => {
    if (this.stopped || !this.state.ccfEnabled) return;
    this.modal?.close();
    const modal = this.modal = new CcfBrowser(this.app, {
      options: this.options, records: () => this.data().records, change: this.change, refresh: this.refresh,
      follow: this.follow, following: this.following,
      open: this.open, visit: visit && (day => { modal.close(); visit(day); }),
    });
    modal.open();
  };
}
