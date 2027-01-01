import {
  addIcon, App, FuzzySuggestModal, getLanguage, ItemView, Notice, Plugin, PluginSettingTab, removeIcon, requestUrl, setIcon, TFile, WorkspaceLeaf,
} from "obsidian";
import { setLanguage, t } from "./i18n";
import { DIDA_ENABLED, LOCAL_INBOX, localList } from "./features";
import { fromPrefixRelease, isWorkspaceCache, localWorkspace } from "./local-workspace";
import { DidaApi } from "./api";
import { DavAccounts } from "./dav-account";
import { manageDav } from "./dav-dialog";
import { openGuide } from "./guide";
import { prepareDavDeletion, syncDav } from "./dav-sync";
import { assertRoute, canMove, dav, didaCatalog, didaList, didaEntrySelected, didaSelected, didaScope, inactiveService, newTaskIn, serviceActive, syncedLists, syncLabel, withDav, workspaceLists } from "./routing";
import { convertToLocalOnly } from "./local-only";
import { confirmLocalOnly } from "./local-only-dialog";
import { hasPendingUnlink, unlinkDidaList, unlinkEntries } from "./unlink-list";
import { bindingSnapshot, chooseDidaLists } from "./dida-scope";
import { chooseSyncDefault } from "./default-list-dialog";
import { allowedDefault, methodLabel, switchDefault } from "./default-lists";
import { switchNativeTarget } from "./native-targets";
import { chooseListPlan } from "./list-merge-dialog";
import { planSnapshot, prepareCloudMerge, type ListPlan } from "./list-merge";
import { mergeLocalLists } from "./merge-local-lists";
import { chooseLocalTransfer, type TransferChoice } from "./transfer-dialog";
import { finishLocalTransfers, stageLocalTransfer, transferEntries } from "./local-transfer";
import { backupBatch } from "./backups";
import { ApprovalCancelled, ApprovalPending, nativeApproved, previewCheckboxes, reviewUploads } from "./upload-review";
import { reconcileFile, reconcileFiles } from "./bridge";
import { CalendarView, type CalendarActions, type CalendarData } from "./calendar";
import { localDay } from "./calendar-dates";
import { CcfService } from "./ccf-service";
import { ccfDestination } from "./ccf-destination";
import { ConfirmRemoval, confirmUploads, DescriptionDialog, IssuesDialog, ProjectDialog, settings, SettingsDialog, TaskDialog, type Decision, type Preferences, type PreferencesValues, type Removal } from "./dialogs";
import { LeftoversDialog } from "./leftovers-dialog";
import { findLeftovers, handleLeftovers, type LeftoverResult } from "./leftovers";
import { moveFamily, parentProblem, subtree } from "./hierarchy";
import { assertNoteUnchanged, prepareRemoval } from "./removal";
import { draft, merge, reschedule, same } from "./merge";
import type { Project, Task } from "./model";
import type { ProjectDraft } from "./project-form";
import { noteFolderParts, noteId, TaskNotes } from "./notes";
import { assertEditorSaved } from "./editor-snapshot";
import { validateNotePrefix, notePrefixHistory } from "./note-keys";
import { migrateNotePrefixes, scanNotePrefixes } from "./note-migration";
import { PrefixDialog } from "./prefix-dialog";
import { registerMobileCanvasShortcut } from "./mobile-canvas";
import { clearLinks } from "./note-links";
import { maintainLinks } from "./related-notes";
import { checkboxScopeError, NativeTasks, normalizeNativePath } from "./native-tasks";
import { checkboxRow, reconcileCheckboxes } from "./checkbox-sync";
import { isBackgroundFile, resolveBackground } from "./themes";
import {
  emptyState, hasProblem, message, pending, resolve, resolveMoveGroup, SaveFailure, SyncEngine, type Entry, type FileAction, type State,
} from "./sync";

const VIEW = "kotaracal-view";
const ICON = "kotaracal-calendar";
const tokenKey = /^(?:kotaracal-token|dida-calendar)-[a-f0-9-]+$/;
// Cut the K out of the calendar so the icon follows Obsidian's theme.
const iconPaths = '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="' +
  'M21 11H23.5V15A6.5 6.5 0 0 0 36.5 15V11H63.5V15A6.5 6.5 0 0 0 76.5 15V11H79C89 11 97 19 97 29V79C97 89 89 97 79 97H21C11 97 3 89 3 79V29C3 19 11 11 21 11Z' +
  'M26 7A4 4 0 0 1 34 7V15A4 4 0 0 1 26 15ZM66 7A4 4 0 0 1 74 7V15A4 4 0 0 1 66 15Z' +
  'M28 37.5A5.7 5.7 0 0 1 39.4 37.5V52L60.1 33.6C62.6 31.2 66.1 31.2 68.3 33.5C70.5 35.8 70.3 39.2 67.8 41.5L50 57Q53 57 55.4 59.4L72.5 76.1C75 78.6 75 82 72.7 84.3C70.4 86.6 66.9 86.5 64.5 84.1L44.6 64C42.5 61.9 39.4 62.7 39.4 65.6V80.4A5.7 5.7 0 0 1 28 80.4Z"/>';
type Destination = "month" | "week" | "today" | "lists";
const notice = (error: unknown) => { new Notice("KotaraCal · " + message(error), 6500); };

function sourceLabel({ path, line }: { path: string; line: number }) {
  return path + t(` · 第 ${line + 1} 行`, ` · Line ${line + 1}`);
}

class ChooseVaultPath extends FuzzySuggestModal<string> {
  constructor(app: App, private kind: "background" | "native", private select: (path: string) => void) {
    super(app);
    this.setPlaceholder(kind === "background" ? t("搜索库内图片或 SVG", "Search vault images and SVGs") : t("搜索 Markdown 文件或文件夹", "Search Markdown files and folders"));
  }
  getItems() {
    return this.app.vault.getAllLoadedFiles().filter(file =>
      this.kind === "background" ? file instanceof TFile && isBackgroundFile(file.path)
        : file instanceof TFile ? file.extension === "md" : !!file.path && file.path !== "/"
    ).map(file => file.path);
  }
  getItemText(path: string) { return path; }
  onChooseItem(path: string) { this.select(path); }
}

class BindTask extends FuzzySuggestModal<Entry> {
  constructor(app: App, private state: State, private choose: (item: Entry) => void) {
    super(app);
    this.setPlaceholder(t("选择任务，把任务属性添加到当前笔记", "Select a task to add its properties to this note"));
  }
  getItems() { return this.state.entries.filter(entry => !entry.checkbox && !entry.path && !entry.noteError); }
  getItemText({ task }: Entry) {
    const project = this.state.projects.find(p => p.id === task.projectId)?.name;
    return [task.title, project, task.startDate || task.dueDate, task.status ? t("已结束", "Closed") : ""].filter(Boolean).join(" · ");
  }
  onChooseItem(item: Entry) { this.choose(item); }
}

class CalendarPane extends ItemView {
  private calendar?: CalendarView;
  constructor(leaf: WorkspaceLeaf, private owner: DidaPlugin) { super(leaf); }
  getViewType() { return VIEW; }
  getDisplayText() { return "KotaraCal"; }
  getIcon() { return ICON; }
  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass("dida-pane");
    this.calendar = new CalendarView(this.contentEl, this.owner.actions, setIcon);
    this.refresh();
  }
  refresh() { this.calendar?.render(this.owner.snapshot()); }
  goTo(mode: Destination) { this.calendar?.goTo(mode); }
  async onClose() { this.calendar?.destroy(); }
}

class PreferencesTab extends PluginSettingTab {
  icon = ICON;
  constructor(private owner: DidaPlugin) { super(owner.app, owner); }
  private finish?: () => void;
  display() {
    this.finish?.();
    this.finish = settings(this.containerEl, this.owner.preferences());
  }
  hide() {
    this.finish?.();
    this.finish = undefined;
  }
}

export default class DidaPlugin extends Plugin {
  private state = emptyState();
  private academic?: CcfService;
  private local!: ReturnType<typeof localWorkspace>;
  private dormant: Entry[] = [];
  private previousKey?: string;
  private syncing = false;
  private syncQueued = false;
  private retryOnline = false;
  private lastResume = 0;
  private offline = window.navigator.onLine === false;
  private waitingForApproval = false;
  private pauseReason = "";
  private lastError = "";
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  private timer?: number;
  private pushTimer?: number;
  private fileTimer?: number;
  private changed = new Set<string>();
  private native!: NativeTasks;
  private nativeTimer?: number;
  private nativeChanges = new Map<TFile, string | undefined>();
  private nativeRescan = false;
  private prefixDialog?: PrefixDialog;

  async onload() {
    const data: unknown = await this.loadData();
    setLanguage("auto", getLanguage());
    if (data != null && !isWorkspaceCache(data)) {
      throw new Error(t("KotaraCal 缓存格式错误，未覆盖原有数据。", "KotaraCal could not read the cache. Your data was left unchanged."));
    }
    setLanguage(data?.language, getLanguage());
    this.local = localWorkspace(data, DIDA_ENABLED);
    this.dormant = this.local.dormant;
    this.state = this.local.state;
    this.academic = new CcfService(this.app, this.state, action => this.serial(action), this.persist, notice, {
      destination: () => ccfDestination(this.state, !!this.token(), this.davConnected),
      ensureDidaList: project => this.ensureCcfProject(project),
      edited: () => this.edited(),
    });
    const current = this.manifest?.version;
    const reviewPrefixes = !!current && current !== data?.pluginVersion && fromPrefixRelease(data);
    if (current) this.state.pluginVersion = current;
    if (DIDA_ENABLED && !this.state.didaInbox && typeof data?.secretId === "string" && tokenKey.test(data.secretId)) {
      this.previousKey = data.secretId;
    }
    this.pauseCheckboxes();
    // "inbox" is a synthetic list. Never translate user-defined list names.
    const inbox = this.state.projects.find(project => project.id === "inbox");
    if (inbox) inbox.name = t("收集箱", "Inbox");
    this.native = new NativeTasks(this.app, this.state);
    addIcon(ICON, iconPaths);
    this.registerView(VIEW, leaf => new CalendarPane(leaf, this));
    this.addRibbonIcon(ICON, t("打开 KotaraCal 日历", "Open KotaraCal calendar"), () => void this.openCalendar().catch(notice));
    this.addCommand({
      id: "open", name: t("打开日历", "Open calendar"),
      hotkeys: [{ modifiers: ["Alt"], key: "K" }],
      callback: () => void this.openCalendar().catch(notice),
    });
    this.addCommand({ id: "guide", name: t("打开使用教程", "Open user guide"), callback: () => openGuide(this.app, "calendar", this.state.notePrefix) });
    const destinations = {
      month: t("打开月视图", "Open month view"), week: t("打开周视图", "Open week view"),
      today: t("打开今日待办", "Open today’s tasks"), lists: t("打开清单视图", "Open lists view"),
    };
    for (const mode of Object.keys(destinations) as Destination[]) {
      this.addCommand({ id: "open-" + mode, name: destinations[mode],
        callback: () => void this.openCalendar(mode).catch(notice) });
    }
    this.addCommand({ id: "native-rescan", name: t("重新扫描原生复选框", "Rescan Markdown checkboxes"), checkCallback: checking => {
      if (!this.nativeReady()) return false;
      if (!checking) void this.serial(async () => {
        if (await this.scanNative()) this.edited();
        await this.persist();
        new Notice(t("已刷新原生复选框任务。", "Markdown tasks refreshed."));
      }).catch(notice);
      return true;
    } });
    this.addCommand({ id: "new", name: t("新建任务", "New task"), callback: () => this.actions.create(localDay(new Date())) });
    this.addCommand({ id: "new-project", name: t("新建清单", "New list"), callback: () => this.projectDialog() });
    this.addCommand({ id: "sync", name: t("立即双向同步", "Sync now"), callback: () => this.sync(true) });
    this.addCommand({ id: "issues", name: t("处理同步冲突", "Resolve sync conflicts"), callback: () => this.actions.issues() });
    this.addCommand({ id: "leftovers", name: t("检查遗留的任务笔记", "Review orphaned task notes"), callback: this.leftovers });
    this.addCommand({ id: "note-description", name: t("设置当前笔记与任务描述的同步方式", "Choose how this note syncs with its task description"), checkCallback: checking => {
      const file = this.app.workspace.getActiveFile();
      const id = file && noteId(this.app, file, this.state);
      const entry = id && this.find(id);
      if (!checking && entry) this.description(entry);
      return !!entry;
    } });
    this.addCommand({ id: "bind", name: t("将当前笔记关联到已有任务", "Link this note to an existing task"), checkCallback: checking => {
      const file = this.app.workspace.getActiveFile();
      if (!file || file.extension !== "md" || noteId(this.app, file, this.state)) return false;
      if (!checking) new BindTask(this.app, this.state, entry => {
        void this.serial(async () => {
          if (entry.path || !this.state.entries.includes(entry)) throw new Error(t("关联状态已变化，请重新选择任务。", "The link changed. Select the task again."));
          await this.notes().bind(file, entry.task);
          entry.path = file.path;
          entry.written = entry.task;
          delete entry.linkOnly;
          delete entry.noteRemoved;
          await this.saveLinks();
          new Notice(t(`已关联任务「${entry.task.title}」`, `Linked to “${entry.task.title}”.`));
        }).catch(notice);
      }).open();
      return true;
    } });
    this.addCommand({ id: "edit-linked", name: t("编辑当前笔记关联的任务", "Edit the task linked to this note"), checkCallback: checking => {
      const file = this.app.workspace.getActiveFile();
      const id = file && noteId(this.app, file, this.state);
      const found = id && this.find(id);
      if (!checking && found) this.edit(found);
      return !!found;
    } });
    this.addCommand({ id: "review-note-prefixes",
      name: t("检查旧版任务笔记前缀", "Review older task note prefixes"),
      callback: () => void this.serial(() => this.reviewNotePrefixes(true)).catch(notice) });
    this.addSettingTab(new PreferencesTab(this));
    this.app.workspace.onLayoutReady(() => {
      if (this.closed) return;
      registerMobileCanvasShortcut(this, ICON, () => void this.openCalendar().catch(notice));
      this.offline = window.navigator.onLine === false;
      window.addEventListener("online", this.networkChanged);
      window.addEventListener("offline", this.networkChanged);
      window.addEventListener("focus", this.networkChanged);
      window.document?.addEventListener("visibilitychange", this.networkChanged);
      window.document?.addEventListener("resume", this.networkChanged);
      this.registerEvent(this.app.metadataCache.on("changed", file => this.fileChanged(file)));
      this.registerEvent(this.app.workspace.on("file-open", file => {
        if (!file) return;
        // Following a native wikilink also counts as opening this task.
        const entry = this.state.entries.find(item => item.linkOnly && item.path === file.path);
        if (!entry) return;
        void this.serial(async () => {
          if (!entry.linkOnly || file.path !== entry.path || !this.state.entries.includes(entry)) return;
          const notes = this.notes();
          if (await notes.locate(entry.task.id, entry.path) !== file) return;
          delete entry.linkOnly;
          await this.saveLinks(notes);
        }).catch(notice);
      }));
      this.registerEvent(this.app.vault.on("rename", (file, old) => {
        if (file instanceof TFile) this.fileChanged(file, old);
        this.nativeChanged(file instanceof TFile ? file : undefined, old);
      }));
      this.registerEvent(this.app.vault.on("delete", file => {
        if (file instanceof TFile) this.fileChanged(file, file.path);
        this.nativeChanged(file instanceof TFile ? file : undefined);
      }));
      this.registerEvent(this.app.vault.on("create", file => {
        if (file instanceof TFile) this.nativeChanged(file);
      }));
      this.registerEvent(this.app.vault.on("modify", file => {
        if (file instanceof TFile) this.nativeChanged(file);
      }));
      if (this.local.chooseService) new Notice(t(
        "之前有多个同步服务同时启用，现已切换到本地使用。清单和设置均已保留，请在「连接与同步」选择一个服务恢复同步。",
        "Multiple sync services were active. Local use is now on. Your lists and settings are saved. Choose one service in Connections and sync to resume."), 12000);
      if (this.local.chooseService || (current && current !== data?.pluginVersion)) {
        // Remember a declined or empty review before any network sync, even
        // if the user later cancels the separate upload approval dialog.
        void this.serial(async () => {
          await this.persist();
          if (reviewPrefixes && !this.closed) await this.reviewNotePrefixes(false);
        }).catch(notice);
      }
      this.schedule();
      this.academic?.schedule();
      if (!this.offline && this.connected() && this.state.interval) this.sync();
      else void this.serial(async () => {
        await this.backupSync();
        await reconcileFiles(this.state.entries, this.notes());
        await this.scanNative();
        await this.saveLinks();
      }).catch(notice);
    });
  }

  onunload() {
    this.closed = true;
    this.academic?.stop();
    window.removeEventListener("online", this.networkChanged);
    window.removeEventListener("offline", this.networkChanged);
    window.removeEventListener("focus", this.networkChanged);
    window.document?.removeEventListener("visibilitychange", this.networkChanged);
    window.document?.removeEventListener("resume", this.networkChanged);
    this.prefixDialog?.close();
    removeIcon(ICON);
    window.clearInterval(this.timer);
    window.clearTimeout(this.pushTimer);
    window.clearTimeout(this.fileTimer);
    window.clearTimeout(this.nativeTimer);
  }

  private async reviewNotePrefixes(manual: boolean) {
    const stopped = () => this.closed;
    const { notes, skipped } = await scanNotePrefixes(this.app, this.state, stopped);
    if (this.closed) return;
    if (!notes.length) {
      if (manual) new Notice(skipped
        ? t(`没有可安全转换的旧版笔记，已跳过 ${skipped} 篇。请检查冲突或未保存的编辑。`,
          `No safe conversions. Skipped ${skipped} notes. Check for conflicts or unsaved edits.`)
        : t("没有找到需要转换的旧版任务笔记。", "No older task notes to convert."));
      return;
    }
    const approved = await new Promise<boolean>(resolve => {
      this.prefixDialog = new PrefixDialog(this.app, notes.length, skipped, resolve);
      this.prefixDialog.open();
    });
    this.prefixDialog = undefined;
    if (!approved || this.closed) return;
    const result = await migrateNotePrefixes(this.app, notes, this.state, stopped);
    if (this.closed) return;
    const missed = skipped + result.skipped;
    new Notice(t(`已更新 ${result.changed} 篇任务笔记，跳过 ${missed} 篇。`,
      `Updated ${result.changed} task notes. Skipped ${missed}.`));
  }

  private notes() { return new TaskNotes(this.app, this.state); }

  private backup(reason: Parameters<typeof backupBatch>[1], entries: Entry[], paths?: Iterable<string>) {
    return backupBatch(this.app, reason, entries, paths, this.state);
  }

  private token() {
    if (!DIDA_ENABLED || this.state.syncMethod !== "dida" || !this.state.didaInbox) return "";
    const id = this.state.secretId;
    if (!id || !tokenKey.test(id)) return "";
    return this.app.secretStorage.getSecret(id) || "";
  }

  private accounts() {
    return new DavAccounts(this.state, this.app.secretStorage, async opts => {
      if (this.closed) throw new Error();
      const response = await requestUrl(opts);
      if (this.closed) throw new Error();
      return response;
    }, this.persist);
  }

  private davConnected = (id: string) => {
    const list = this.state.davLists?.find(l => l.id === id);
    return !!list && list.kind === this.state.syncMethod && this.accounts().connected(list);
  };

  // Run in the existing serial transaction, only after an explicit action.
  // Declining this optional step must never undo a successful connection.
  private async offerSyncDefault() {
    const state = this.state;
    if (this.closed || state.syncDefaultPrompted) return;
    try {
      const available = () => syncedLists(state, !!this.token(), this.davConnected);
      const targets = available();
      if (!targets.length) return;
      const original = state.defaultProject;
      const current = workspaceLists(state).find(p => p.id === original);
      const canHide = () => original === LOCAL_INBOX && !!current &&
        !state.entries.some(e => e.migratingFrom === LOCAL_INBOX || e.task.projectId === LOCAL_INBOX);
      const selected = targets.some(p => p.id === original) ? undefined
        : await chooseSyncDefault(this.app, current, targets, canHide());
      if (this.closed) return;
      const next: State = { ...state, syncDefaultPrompted: true };
      if (selected) {
        if (state.defaultProject !== original || !available().some(p => p.id === selected.id)) {
          throw new Error(t("清单已变化，请在设置中重新选择。", "Lists changed. Choose a default in settings."));
        }
        // Older checkbox configurations may still use the previous default
        // implicitly. Do not redirect their uploads along with future tasks.
        if (state.nativeEnabled && !state.nativeProject) next.nativeProject = original;
        next.defaultProject = selected.id;
        if (selected.hideInbox && selected.id === "inbox" && canHide()) {
          next.localInboxHidden = true;
          next.projects = state.projects.filter(p => p.id !== LOCAL_INBOX);
        }
      }
      await this.persist(next);
      Object.assign(state, next);
    } catch (error) {
      new Notice(t("同步设置已保留，默认清单设置未保存。", "Sync settings were kept. The default list could not be saved. ") + message(error));
    }
  }

  private connected() {
    return !!this.token() || !!this.state.davLists?.some(l =>
      l.kind === this.state.syncMethod && l.enabled && this.accounts().connected(l));
  }

  private nativeStatus(review: boolean) {
    const { syncMethod, nativeEnabled, nativeProject } = this.state;
    if (syncMethod === "local") return t("原生复选框同步已暂停，切回原服务后按原设置恢复。",
      "Checkbox sync is paused. Switch back to restore each service’s settings.");
    if (!nativeProject) return t("此服务未设置复选框目标清单，复选框不会同步。",
      "No checkbox list is set for this service. Checkboxes won’t sync.");
    const name = this.state.projects.find(p => p.id === nativeProject)?.name;
    if (!name) return t("原复选框目标清单不可用，请重新选择。", "The saved checkbox list is unavailable. Choose another list.");
    if (review) return t(`复选框扫描范围已变化。已保留「${name}」，请重新开启同步并确认范围。`,
      `The checkbox scope changed. “${name}” is saved. Turn sync back on to review the scope.`);
    if (!nativeEnabled) return t(`复选框目标清单为「${name}」，同步仍关闭。`,
      `Checkbox list restored to “${name}”. Checkbox sync remains off.`);
    if (!this.nativeReady() || this.lastError) return t(`复选框同步已暂停，请检查「${name}」的连接、同步状态和扫描范围。`,
      `Checkbox sync is paused. Check the connection and sync status for “${name}” and the scan scope.`);
    return t(`原生复选框同步已恢复，新增复选框保存到「${name}」。`,
      `Checkbox sync resumed. New checkboxes go to “${name}”.`) +
      (this.state.interval ? "" : t("点「立即同步」后上传。", " Choose Sync now to upload."));
  }

  private notifyDestination(missing: boolean, review: boolean) {
    const { syncMethod, defaultProject: id } = this.state;
    const project = workspaceLists(this.state).find(p => p.id === id);
    if (!syncMethod || !project) return;
    const method = methodLabel(syncMethod);
    const title = t(`已切换到${method}。新任务默认保存到「${project.name}」。`,
      `Switched to ${method}. New tasks default to “${project.name}”.`);
    const reason = missing ? t("原默认清单已不可用。", "The previous default is unavailable. ") : "";
    const status = syncMethod === "local" ? t(
      "所有任务同步已停止。清单的同步或暂停设置已保留，切回原服务后生效。",
      "Task sync has stopped. Saved sync and pause settings apply when you switch back.")
      : localList(id) ? t("这是本地清单，新任务不会同步。", "This is a local list. New tasks won’t sync.")
      : this.listStatus(id);
    new Notice(title + "\n" + reason + status + "\n" + this.nativeStatus(review), 8500);
  }

  // One writer owns the cache, network transactions and all note creation.
  // This also serializes two clicks received before the metadata cache catches up.
  private serial(action: () => Promise<void>) {
    const next = this.queue.then(async () => {
      if (this.closed) return;
      try { await action(); } finally { if (!this.closed) this.refresh(); }
    });
    this.queue = next.catch(() => {});
    return next;
  }

  // A queued sync can finish after the vault reloads. Never let an old
  // instance replace the next instance's cache with a stale checkpoint.
  private persist = async (candidate = this.state) => {
    if (this.closed) throw new SaveFailure(t("插件已停用，已停止写入。", "Plugin unloaded. Writes stopped."));
    await this.saveData(this.local.cache(candidate));
  };

  private async backupSync() {
    const ordinary = this.state.entries.filter(item => !item.checkbox);
    if (ordinary.length) await this.backup("sync", ordinary);
  }

  // Called only after a complete local operation, never at an intermediate
  // network checkpoint where task and file IDs can temporarily differ.
  private async saveLinks(notes = this.notes()) {
    const linked = this.state.entries.filter(item => !item.checkbox && item.path);
    if (linked.length > 1 && linked.some(item => item.task.parentId || item.written?.parentId)) {
      await this.backup("links", linked);
    }
    await maintainLinks(this.state, notes).catch(notice);
    await this.persist();
  }

  private find(id: string) {
    return this.state.entries.find(entry => entry.task.id === id || entry.written?.id === id);
  }

  private async openCalendar(mode?: Destination) {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await ws.revealLeaf(leaf);
    ws.setActiveLeaf(leaf, { focus: true });
    if (mode && leaf.view instanceof CalendarPane) leaf.view.goTo(mode);
  }

  private refresh() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)) {
      if (leaf.view instanceof CalendarPane) leaf.view.refresh();
    }
  }

  snapshot(): CalendarData {
    const { lastSync, nativeEnabled, theme, background, backgroundOpacity, levels, continuous } = this.state;
    const projects = workspaceLists(this.state);
    const entries = this.state.entries.filter(e => !e.checkbox || (nativeEnabled && !e.checkbox.paused));
    const nativeSources = new Map<string, string>();
    for (const entry of entries) {
      const source = entry.checkbox;
      if (source) nativeSources.set(entry.task.id, sourceLabel(source));
    }
    let backgroundUrl = "";
    try { if (background) backgroundUrl = resolveBackground(this.app.vault, background); }
    catch { /* The image may be missing on a different device. */ }
    const didaConnected = !!this.token();
    const activeDav = this.state.davLists?.filter(l => l.kind === this.state.syncMethod && l.enabled) ?? [];
    const activeIds = new Set(activeDav.map(l => l.id));
    return {
      ccf: this.academic?.layer(),
      ccfHidden: this.state.ccf?.hidden === true,
      ccfFollowing: this.academic?.following(),
      syncMethod: this.state.syncMethod,
      defaultProject: this.state.defaultProject,
      listStatus: Object.fromEntries(projects.map(p => [p.id, this.listStatus(p.id, didaConnected)])),
      continuous, levels, appearance: { theme, backgroundUrl, backgroundOpacity }, nativeSources,
      tasks: entries.filter(e => !e.cleanup).map(e => e.task), projects, connected: this.connected(),
      lastSync: activeDav.reduce((latest, l) => l.lastSync && l.lastSync > latest ? l.lastSync : latest, didaConnected ? lastSync : ""),
      linkedIds: entries.filter(e => e.path).map(e => e.task.id),
      syncing: this.syncing, pending: entries.filter(e => pending(e) &&
        (activeIds.has(e.task.projectId) || (didaConnected && didaEntrySelected(this.state, e)))).length,
      issues: entries.filter(hasProblem).length, error: this.lastError,
      paused: this.waitingForApproval ? this.pauseReason : "",
    };
  }

  // Mobile webviews can miss the online event while suspended. Coalesce
  // resume, visibility and focus without delaying a genuine reconnection.
  private networkChanged = (event: Event) => {
    const network = event.type === "online" || event.type === "offline";
    if (this.closed || (!network && window.document?.visibilityState === "hidden")) return;
    const wasOffline = this.offline;
    this.offline = network ? event.type === "offline" : window.navigator.onLine === false;
    if (this.offline !== wasOffline) this.refresh();
    if (this.offline || (!wasOffline && Date.now() - this.lastResume < 15_000)) return;
    this.lastResume = Date.now();
    this.academic?.check();
    if (!this.state.interval || this.waitingForApproval || !this.connected()) return;
    // An earlier request may not have reported the connection loss yet.
    if (this.syncQueued && wasOffline) this.retryOnline = true;
    else if (!this.syncQueued) this.sync(false, wasOffline);
  };

  private listStatus(id: string, didaConnected = !!this.token()) {
    return syncLabel(this.state, id, dav(id) ? this.davConnected(id) : didaConnected, this.offline);
  }

  private schedule() {
    window.clearInterval(this.timer);
    window.clearTimeout(this.pushTimer);
    if (this.closed) return;
    if (this.state.interval && this.connected()) {
      this.timer = window.setInterval(() => this.sync(), this.state.interval * 60000);
    }
  }

  private edited() {
    if (!this.state.interval || !this.connected() || this.closed) return;
    window.clearTimeout(this.pushTimer);
    this.pushTimer = window.setTimeout(() => this.sync(), 1800);
  }

  private pauseCheckboxes() {
    for (const entry of this.state.entries) if (entry.checkbox) entry.checkbox.paused = true;
  }

  private activeNativeLists() {
    const { nativeProject: id, nativePath } = this.state;
    if (!id || !nativePath || !nativeApproved(this.state)) return;
    const scope = this.app.vault.getAbstractFileByPath(nativePath);
    if (!scope || (scope instanceof TFile && scope.extension !== "md")) return;
    const active = new Set(syncedLists(this.state, !!this.token(), this.davConnected).map(p => p.id));
    return active.has(id) ? active : undefined;
  }

  private nativeReady() {
    return !!this.activeNativeLists();
  }

  private resetNativeIndex() {
    window.clearTimeout(this.nativeTimer);
    this.nativeChanges.clear();
    this.nativeRescan = false;
    this.pauseCheckboxes();
    this.native = new NativeTasks(this.app, this.state);
  }

  private async refreshNativeLists() {
    this.resetNativeIndex();
    if (!this.state.nativeEnabled) return;
    await this.scanForSync();
    await this.persist();
  }

  private async reconcileNative(choice?: Parameters<typeof reconcileCheckboxes>[2]) {
    const active = this.activeNativeLists();
    if (!active) {
      this.pauseCheckboxes();
      return false;
    }
    const paths = new Set<string>(), keys = new Set<string>();
    const ignored = new Set(this.state.ignoredCheckboxes);
    for (const task of this.native.tasks) {
      const row = this.native.source(task.id);
      if (!row || (row.key && ignored.has(row.key))) continue;
      paths.add(row.path);
      if (row.key) keys.add(row.key);
    }
    // Trust only current in-scope paths, never a stale path from a prior scan.
    const bound = this.state.entries.filter(e => e.checkbox && keys.has(e.checkbox.key))
      .map(e => ({ ...e, checkbox: { ...e.checkbox!, paused: true } }));
    if (paths.size) await this.backup("native", bound, paths);
    return reconcileCheckboxes(this.state, this.native, choice, this.dormant, id => active.has(id));
  }

  private async scanNative(reviewed?: NativeTasks) {
    if (reviewed) this.native = reviewed;
    else await this.native.scan(this.nativeReady(), this.state.nativePath || "", this.state.folder);
    return this.reconcileNative();
  }

  // A busy editor or unreadable file must not stop ordinary task notes from
  // syncing. Skip the native batch until we have checked all marker identities.
  private async scanForSync(reviewed?: NativeTasks) {
    try {
      return await this.scanNative(reviewed);
    } catch (error) {
      this.pauseCheckboxes();
      this.lastError = t("原生复选框本轮暂停。", "Skipped Markdown checkboxes for this sync. ") + message(error);
      return false;
    }
  }

  private nativeChanged(file?: TFile, oldPath?: string) {
    const { nativeEnabled, nativePath } = this.state;
    if (!nativeEnabled || !nativePath || this.closed || !nativeApproved(this.state)) return;
    const inside = (path: string) => path === nativePath || path.startsWith(nativePath + "/");
    if (file) {
      if (file.extension !== "md" || (!inside(file.path) && !inside(oldPath || ""))) return;
      this.nativeChanges.set(file, this.nativeChanges.get(file) || oldPath);
    } else this.nativeRescan = true;
    window.clearTimeout(this.nativeTimer);
    const index = this.native;
    this.nativeTimer = window.setTimeout(() => {
      void this.serial(async () => {
        if (index !== this.native) return;
        const changes = [...this.nativeChanges];
        const full = this.nativeRescan;
        this.nativeRescan = false;
        this.nativeChanges.clear();
        if (!this.nativeReady()) {
          this.pauseCheckboxes();
          return;
        }
        if (full) {
          if (await this.scanNative()) this.edited();
        } else {
          for (const [changed, previous] of changes) await this.native.refresh(changed, previous);
          if (await this.reconcileNative()) this.edited();
        }
        await this.persist();
      }).catch(notice);
    }, 750);
  }

  private fileChanged(file: TFile, old?: string) {
    if (file.extension !== "md") return;
    const id = noteId(this.app, file, this.state);
    const entry = (id && this.find(id)) || this.state.entries.find(e => e.path === (old || file.path));
    if (!entry) return;
    this.changed.add(entry.task.id);
    window.clearTimeout(this.fileTimer);
    this.fileTimer = window.setTimeout(() => {
      void this.serial(async () => {
        const ids = [...this.changed];
        this.changed.clear();
        if (ids.length > 1) await this.backup("links",
          ids.map(id => this.find(id)).filter((entry): entry is Entry => !!entry && !entry.checkbox));
        const notes = this.notes();
        for (const id of ids) {
          const item = this.find(id);
          if (!item || item.cleanup) continue;
          const before = item.task;
          await reconcileFile(item, notes);
          if (!same(item.task, before)) this.edited();
        }
        await this.saveLinks(notes);
      }).catch(notice);
    }, 850);
  }

  private api(token: string) {
    if (!DIDA_ENABLED || this.state.syncMethod !== "dida") throw new Error(inactiveService(this.state, "inbox"));
    return new DidaApi(token, async options => {
      if (this.closed) throw new Error(t("插件已停用。", "The plugin is disabled."));
      const result = await requestUrl(options);
      if (this.closed) throw new Error(t("插件已停用。", "The plugin is disabled."));
      return result;
    }, this.state.didaInbox);
  }

  private async ensureCcfProject(project?: Project) {
    const token = this.token();
    if (!token) throw new Error(t("请先连接滴答清单。", "Connect Dida365 first."));
    const api = this.api(token);
    if (project) {
      // Existing lists may have been renamed, shared read-only, or removed.
      // Offline drafts remain pinned to the already selected list ID.
      if (this.offline) return project;
      await api.identifyInbox();
      const matches = (await api.projects([project.id])).filter(p => p.name.trim().toLowerCase() === "ccf");
      if (token !== this.token() || matches.length !== 1 || matches[0].id !== project.id) {
        throw new Error(t("滴答的 CCF 清单已变化。请先同步核对。", "The Dida365 CCF list changed. Sync to check it first."));
      }
      return project;
    }
    if (this.offline) throw new Error(t("首次创建滴答 CCF 清单需要联网。", "Connect to the internet to create the CCF list on Dida365."));
    const saved = await api.createProject("CCF", "#5865ce");
    if (this.closed || token !== this.token() || !didaList(saved.id) || this.state.projects.some(p => p.id === saved.id) ||
        this.state.didaDetachedIds?.includes(saved.id)) {
      throw new Error(t("未能确认新建的 CCF 清单。请先同步核对。", "Could not confirm the CCF list. Sync to check it first."));
    }
    this.state.projects.push(saved);
    const ids = this.state.didaProjectIds;
    if (ids && !ids.includes(saved.id)) this.state.didaProjectIds = [...ids, saved.id];
    // The list was created remotely. Checkpoint its ID before adding a task.
    try { await this.persist(); }
    catch {
      throw new Error(t("滴答已创建 CCF 清单，但本机保存失败。请同步核对后再关注。",
        "Dida365 created CCF but local storage failed. Sync before following again."));
    }
    return saved;
  }

  private async manageLists(ids: string[], enable = false) {
    const plan = await chooseListPlan(this.app, this.state, !!this.token(), ids, enable);
    if (this.closed) return;
    const snapshot = planSnapshot(this.state, plan);
    if (plan.target && localList(plan.target)) {
      const members = this.state.entries.filter(e => plan.sources.includes(e.task.projectId) || e.task.projectId === plan.target);
      await this.backup("move", members);
      await reconcileFiles(members, this.notes());
      this.ensurePlan(plan, snapshot);
      await this.checkMergeNotes(members);
      await mergeLocalLists(this.state, plan.sources, plan.target, this.persist);
      await reconcileFiles(this.state.entries.filter(e => e.task.projectId === plan.target), this.notes());
      await this.saveLinks();
      new Notice(t("已合并本地清单。", "Local lists merged."));
      return;
    }
    if (this.offline) throw new Error(t("当前离线，请联网后重新确认。", "You’re offline. Reconnect and confirm again."));
    const sources = plan.sources.filter(localList);
    await this.runSync(true, {
      transfer: sources.length ? { sources, target: plan.target } : undefined,
      merge: { plan, snapshot },
    });
  }

  private ensurePlan(plan: ListPlan, snapshot: string) {
    if (planSnapshot(this.state, plan) !== snapshot) {
      throw new Error(t("清单或任务已变化，请重新核对范围。", "Lists or tasks changed. Review the selection again."));
    }
  }

  private async checkMergeNotes(entries: State["entries"]) {
    for (const entry of entries) {
      if (!entry.path) continue;
      const file = this.app.vault.getFileByPath(entry.path);
      if (!file) throw new Error(t("笔记已移动，请重新核对范围。", "A note moved. Review the selection again."));
      assertEditorSaved(this.app, file, await this.app.vault.read(file));
    }
  }

  private sync(manual = false, reconnect = false) {
    if (!manual && this.offline) return;
    if (this.syncQueued || this.closed || (!manual && this.waitingForApproval)) {
      return;
    }
    if (!this.connected()) {
      if (manual) this.actions.settings();
      return;
    }
    this.syncQueued = true;
    const method = this.state.syncMethod;
    window.clearTimeout(this.pushTimer);
    void this.serial(async () => {
      if (method !== this.state.syncMethod) return;
      await this.runSync(manual, { reconnect });
      if (manual && !this.lastError && !this.waitingForApproval) await this.offerSyncDefault();
    }).catch(notice).finally(() => {
      this.syncQueued = false;
      if (this.retryOnline) {
        this.retryOnline = false;
        if (!this.closed && this.state.interval) this.sync(false, true);
      }
    });
  }

  // Connection + transfer runs inside the same serial transaction. Never
  // queue an approved selection behind a later edit of the source lists.
  private async runSync(manual: boolean, { transfer, merge, reconnect }: {
    transfer?: TransferChoice;
    merge?: { plan: ListPlan; snapshot: string };
    reconnect?: boolean;
  } = {}) {
    const token = this.token();
    if ((transfer || merge) && !token) throw new Error(t("请重新连接滴答后再操作。", "Reconnect Dida365 first."));
    if (!this.connected() || (!manual && (this.offline || !this.state.interval || this.waitingForApproval))) return;
    let affected: string[] | undefined;
    const previous = { error: this.lastError, reason: this.pauseReason, waiting: this.waitingForApproval };
    this.lastError = "";
    this.pauseReason = "";
    this.syncing = true;
    this.refresh();
    try {
      if (!transfer && !merge) await this.academic?.reconcile();
      const { permissions, index } = await reviewUploads(this.app, this.state, review => confirmUploads(this.app, review),
        !!token, "sync", 0, { sources: transfer?.sources });
      if (this.closed || token !== this.token()) return;
      this.state.uploads = permissions;
      this.waitingForApproval = false;
      await this.backupSync();
      await reconcileFiles(this.state.entries, this.notes());
      if (transfer || merge) {
        if (hasPendingUnlink(this.state)) throw this.pendingUnlinkError();
        if (merge) this.ensurePlan(merge.plan, merge.snapshot);
        const entries = merge ? this.state.entries.filter(e => merge.plan.sources.includes(e.task.projectId))
          : transferEntries(this.state, transfer!);
        await this.checkMergeNotes(entries);
        await this.backup("move", entries);
        if (this.closed || token !== this.token()) return;
        const api = this.api(token);
        if (merge?.plan.target) {
          const next = await prepareCloudMerge(this.state, merge.plan, api);
          if (this.closed || token !== this.token()) return;
          this.ensurePlan(merge.plan, merge.snapshot);
          await this.persist(next);
          Object.assign(this.state, next);
          affected = [...merge.plan.sources.filter(didaList), merge.plan.target];
        } else if (transfer) {
          const before = new Set(this.state.projects.map(p => p.id));
          await stageLocalTransfer(this.state, transfer, api, this.persist);
          if (merge) affected = this.state.projects.filter(p => !before.has(p.id) && didaList(p.id)).map(p => p.id);
        }
      }
      await this.scanForSync(index);
      // A note can change mode between the initial review and the file read.
      if (DIDA_ENABLED && token && !permissions.body) {
        const check = await reviewUploads(this.app, this.state, review => confirmUploads(this.app, review));
        if (this.closed || token !== this.token()) return;
        this.state.uploads = check.permissions;
      }
      await this.persist();
      let transferred = 0;
      try {
        const errors: string[] = this.lastError ? [this.lastError] : [];
        if (DIDA_ENABLED && token && (manual || this.state.didaProjectIds?.length !== 0)) {
          const { scoped, publish } = didaScope(this.state, affected);
          try {
            if (hasPendingUnlink(this.state)) throw this.pendingUnlinkError();
            await new SyncEngine(scoped, this.api(token), async () => {
              publish();
              await this.persist();
            }).sync(new Date(), manual || reconnect);
          } catch (error) {
            if (error instanceof SaveFailure) throw error;
            errors.push(message(error));
          }
          finally { publish(); }
        }
        for (const list of merge ? [] : this.state.davLists ?? []) {
          if (this.closed || list.kind !== this.state.syncMethod || !list.enabled || (!manual && !this.accounts().connected(list))) continue;
          try {
            await syncDav(list, await this.accounts().open(list), this.state.entries, async () => {
              try { await this.persist(); }
              catch { throw new SaveFailure(t("无法保存同步记录，已暂停向服务器写入。", "Failed to save sync state. Remote writes stopped.")); }
            });
          } catch (error) {
            if (error instanceof SaveFailure) throw error;
            list.error = message(error);
            errors.push(list.name + " · " + list.error);
          }
        }
        this.lastError = errors.join(" · ");
      } finally {
        // Re-read after network I/O, including partially successful batches.
        if (!this.closed) {
          // Never replace a provisional ID in YAML if the new server ID
          // could not be saved in the task cache.
          const transferring = !!token && this.state.entries.some(e => e.migratingFrom);
          if (transferring) await this.persist();
          await reconcileFiles(this.state.entries, this.notes());
          if (await this.scanForSync()) this.edited();
          if (transferring) transferred = finishLocalTransfers(this.state, merge?.plan.sources);
          await this.saveLinks();
        }
      }
      if (manual && !this.closed) {
        const count = this.state.entries.filter(hasProblem).length;
        const summary = transferred ? t(`已迁移 ${transferred} 项本地任务。`, `Local tasks moved · ${transferred}. `) : "";
        new Notice(summary + (this.lastError || (count
          ? t(`同步结束，${count} 项需要处理。`, `Sync complete. ${count} ${count === 1 ? "item needs" : "items need"} review.`)
          : t("KotaraCal 已同步。", "KotaraCal sync complete."))));
      }
    } catch (error) {
      if (merge && !affected) {
        this.waitingForApproval = previous.waiting;
        this.pauseReason = previous.reason;
        this.lastError = previous.error;
        throw error;
      }
      if (error instanceof ApprovalPending) this.waitingForApproval = true;
      if (error instanceof ApprovalCancelled) {
        this.pauseReason = message(error);
        return;
      }
      this.lastError = message(error);
      if (manual && !this.closed) notice(error);
    } finally {
      this.syncing = false;
    }
  }

  private pendingUnlinkError() {
    return new Error(t("任务已保留在本机，还有笔记未更新。滴答同步已暂停，请在「待处理」中核对。",
      "Tasks were kept locally. Some notes still need updates. Review the issues before syncing Dida365."));
  }

  private leftovers = () => {
    void this.serial(async () => {
      // A note belonging to the other profile is never an orphan.
      const known = () => [...this.state.entries, ...this.dormant];
      const issues: { path: string; error: string }[] = [];
      const items = await findLeftovers(this.app, known(), this.state, (path, error) => issues.push({ path, error }));
      if (this.closed) return;
      new LeftoversDialog(this.app, items, async (selected, action) => {
        let results: LeftoverResult[] = [];
        await this.serial(async () => {
          results = await handleLeftovers(this.app, known(), selected, action, this.state,
            paths => this.backup("delete", [], paths));
        });
        return results;
      }, issues).open();
    }).catch(notice);
  };

  // Publish the new credential ID only after both its secret and the new
  // workspace have been saved. A failed save must leave the old pair usable.
  private async saveConnection(candidate: State, token: string, reuse?: string) {
    const old = this.state.secretId ?? this.previousKey;
    const id = token && !reuse ? "kotaracal-token-" + crypto.randomUUID() : undefined;
    candidate.secretId = reuse || id;
    try {
      if (id) this.app.secretStorage.setSecret(id, token);
      await this.persist(candidate);
    } catch (error) {
      if (id) this.app.secretStorage.setSecret(id, "");
      throw error;
    }
    Object.assign(this.state, candidate);
    this.previousKey = undefined;
    this.dormant = [];
    this.lastError = "";
    this.waitingForApproval = false;
    this.pauseReason = "";
    if (old && old !== candidate.secretId && tokenKey.test(old)) {
      try { this.app.secretStorage.setSecret(old, ""); }
      catch { new Notice(t("请在 Obsidian 密钥库中清除旧滴答口令。", "Remove the old Dida365 token from Obsidian secret storage.")); }
    }
  }

  private async disconnectDida() {
    if (!this.state.didaInbox) return;
    const candidate = { ...this.state };
    if (candidate.localInboxHidden) {
      candidate.localInboxHidden = false;
      if (!candidate.projects.some(p => p.id === LOCAL_INBOX)) {
        candidate.projects = [{ id: LOCAL_INBOX, name: t("本地收件箱", "Local inbox") }, ...candidate.projects];
      }
    }
    const native = candidate.nativeProject || candidate.defaultProject;
    if (didaList(native)) {
      candidate.nativeEnabled = false;
    }
    candidate.uploads = dav(native) ? { native: candidate.uploads?.native } : undefined;
    await this.saveConnection(candidate, "");
    this.resetNativeIndex();
    this.schedule();
    new Notice(t("已断开滴答清单，默认清单不变。滴答任务会保留在本地，重新连接并选中后恢复同步。",
      "Disconnected Dida365. Your default list is unchanged. Cached tasks sync again when you reconnect and select their lists.")
      + (candidate.nativeProject ? t("重连后需重新开启复选框同步。", " Turn checkbox sync back on after reconnecting.") : ""));
  }

  private async changeBinding(id: string, restore: boolean, snapshot: string) {
    if (!DIDA_ENABLED) return;
    if (snapshot !== bindingSnapshot(this.state, id)) {
      throw new Error(t("清单或关联笔记已变化，请重新核对。", "The list or linked notes changed. Review them again."));
    }
    const token = this.token();
    const project = this.state.projects.find(p => p.id === id);
    if (!token || !project || !!this.state.didaDetachedIds?.includes(id) !== restore) {
      throw new Error(t("请连接原滴答账号并重新选择清单。", "Reconnect the original Dida365 account and choose the list again."));
    }
    if (hasPendingUnlink(this.state)) throw this.pendingUnlinkError();
    if (!restore) {
      if (this.offline) throw new Error(t("请联网后再核对滴答任务。", "Go online to check the Dida365 tasks first."));
      const members = unlinkEntries(this.state, id);
      if (!members.length) throw new Error(t("本机还没有这份清单的任务。请选择「暂停同步」，或先同步再操作。",
        "No tasks from this list are on this device. Choose Pause sync or sync the list first."));
      const stopped = () => this.closed || this.offline || token !== this.token();
      const check = () => {
        if (stopped() || snapshot !== bindingSnapshot(this.state, id)) {
          throw new Error(t("任务、清单或连接已变化，请重新核对。", "Tasks, lists or the connection changed. Review them again."));
        }
      };
      await confirmLocalOnly(this.app, project.name, members.map(e => e.task));
      check();
      await this.checkMergeNotes(members);
      await reconcileFiles(members, this.notes());
      check();
      try {
        const count = await convertToLocalOnly(this.state, id, this.api(token), async () => {
          check();
          const local = await unlinkDidaList(this.app, this.state, id, this.persist,
            entries => this.backup("delete", entries), stopped);
          if (local.pendingNotes || hasPendingUnlink(this.state)) {
            throw new Error(t("本机任务已保留，还有笔记未更新。未从滴答删除任何任务，请先核对笔记。",
              "Tasks were kept locally. Some notes still need updates. Nothing was deleted from Dida365. Check your notes."));
          }
        }, stopped);
        if (!this.closed) new Notice(t("本机保留 " + count + " 项任务。已从滴答删除这些任务，云端清单保留。",
          "Kept " + count + " tasks locally and removed them from Dida365. The cloud list remains."));
      } catch (error) {
        if (!this.closed && this.state.didaDetachedIds?.includes(id)) new Notice(message(error), 12000);
        throw error;
      }
      return;
    }
    const candidate: State = { ...this.state, historyScan: undefined,
      didaDetachedIds: this.state.didaDetachedIds?.filter(key => key !== id),
      didaProjectIds: this.state.didaProjectIds && [...new Set([...this.state.didaProjectIds, id])] };
    const review = await reviewUploads(this.app, candidate, value => confirmUploads(this.app, value),
      true, "settings", 0, { lists: { names: [project.name], future: false, reimport: true } });
    if (this.closed || this.token() !== token) return;
    const api = this.api(token);
    await api.identifyInbox();
    if (!(await api.projects()).some(p => p.id === id && p.name === project.name)) {
      throw new Error(t("滴答清单已发生变化，请先同步。", "The Dida365 list changed. Sync first."));
    }
    candidate.uploads = review.permissions;
    await this.persist(candidate);
    Object.assign(this.state, candidate);
    this.waitingForApproval = false;
    this.pauseReason = "";
    if (this.state.interval) this.sync();
    else new Notice(t("已恢复同步，点「立即同步」下载任务。", "Sync enabled. Choose Sync now to download tasks."));
    await this.offerSyncDefault();
  }

  private preferenceDraft(changes: Partial<PreferencesValues>, token?: string | null) {
    const candidate: State = { ...this.state, ...changes };
    if (changes.notePrefix !== undefined) {
      candidate.notePrefix = validateNotePrefix(changes.notePrefix);
      candidate.notePrefixHistory = notePrefixHistory(this.state, candidate.notePrefix);
    }
    if (changes.background && changes.background !== this.state.background) {
      resolveBackground(this.app.vault, changes.background);
    }
    if (changes.folder !== undefined) {
      const parts = noteFolderParts(changes.folder.trim());
      candidate.folder = parts.join("/");
      for (let i = 1; i <= parts.length; i++) {
        if (this.app.vault.getAbstractFileByPath(parts.slice(0, i).join("/")) instanceof TFile) {
          throw new Error(t("这个位置已有同名文件，请选择其他文件夹。", "A file occupies this path. Choose another folder."));
        }
      }
    }

    // Check only the edited fields and the other values needed to determine
    // the effective checkbox scope. A stale destination cannot block the theme.
    const nativeEdit = changes.nativeEnabled === true || changes.nativePath !== undefined ||
      changes.nativeProject !== undefined || (candidate.nativeEnabled &&
        (candidate.folder !== this.state.folder || (!candidate.nativeProject && changes.defaultProject !== undefined)));
    if (nativeEdit && (candidate.nativeEnabled || changes.nativePath)) {
      try { candidate.nativePath = this.nativePath(candidate.nativePath ?? ""); }
      catch (error) { throw Object.assign(new Error(message(error)), { field: "nativePath" }); }
      const folder = candidate.folder.replace(/\\/g, "/").replace(/\/+$/, "");
      const conflict = checkboxScopeError(candidate.nativePath, folder);
      if (conflict) {
        const field = changes.folder !== undefined && changes.nativePath === undefined ? "folder" : "nativePath";
        throw Object.assign(new Error(conflict), { field });
      }
    }
    if (nativeEdit && (candidate.nativeEnabled || changes.nativeProject)) {
      const target = candidate.nativeProject ?? "";
      const ready = serviceActive(candidate, target) && (dav(target)
        ? candidate.davLists?.some(l => l.id === target && l.enabled && this.accounts().connected(l))
        : DIDA_ENABLED && didaSelected(candidate, target) && (token ?? this.token()));
      if (!ready || !candidate.projects.some(p => p.id === target)) {
        throw Object.assign(new Error(t("请选择已连接的滴答或 DAV 清单。本地清单不能用于复选框双向同步。",
          "Select a connected Dida365 or DAV list. Local lists cannot sync checkboxes.")), { field: "nativeProject" });
      }
      if (candidate.nativeEnabled) candidate.nativeProject = target;
    }
    return { candidate, nativeEdit };
  }

  preferences(): Preferences {
    const isDidaConnected = () => !!this.token();
    return {
      browseCcf: () => this.academic?.browse(),
      state: this.state, get connected() { return isDidaConnected(); }, canResume: !!this.previousKey, leftovers: this.leftovers,
      changeBinding: (id, restore, snapshot) => this.serial(() => this.changeBinding(id, restore, snapshot)),
      listStatus: id => this.listStatus(id),
      mergeLists: ids => this.serial(() => this.manageLists(ids)),
      davConnected: this.davConnected,
      setListMode: (id, enabled) => {
        if (localList(id)) return enabled ? this.serial(() => this.manageLists([id], true)) : Promise.resolve();
        if (dav(id)) return this.serial(async () => {
          if (!serviceActive(this.state, id)) throw new Error(inactiveService(this.state, id));
          await this.accounts().setEnabled(id, enabled);
          await this.refreshNativeLists();
          if (enabled) await this.offerSyncDefault();
          this.schedule();
          if (enabled && this.state.interval) this.sync();
        });
        const selected = new Set(this.state.didaProjectIds ?? this.state.projects.filter(p => didaList(p.id)).map(p => p.id));
        if (enabled) selected.add(id);
        else selected.delete(id);
        return this.preferences().configure({ didaProjectIds: [...selected] });
      },
      guide: () => openGuide(this.app, "calendar", this.state.notePrefix),
      manageDav: (kind, closed) => {
        if (kind !== this.state.syncMethod) {
          new Notice(t("请先在「连接与同步」中选择该 DAV 服务。", "Choose this DAV service in Connections and sync first."));
          return;
        }
        const accounts = this.accounts();
        const changed = (action: () => Promise<unknown>, sync: boolean) => this.serial(async () => {
          await action();
          if (sync) await this.offerSyncDefault();
          this.waitingForApproval = false;
          this.lastError = "";
          await this.refreshNativeLists();
          this.schedule();
          if (sync && this.state.interval) this.sync();
        });
        manageDav(this.app, {
          lists: () => (this.state.davLists ?? []).filter(l => l.kind === kind).map(l => ({
            ...l, connected: accounts.connected(l),
            count: this.state.entries.filter(e => e.task.projectId === l.id && !e.cleanup).length,
          })),
          test: input => accounts.test(input),
          save: input => changed(() => accounts.add(input), true),
          toggle: (id, enabled) => changed(() => accounts.setEnabled(id, enabled), enabled),
          disconnect: id => changed(() => accounts.setEnabled(id, false, true), false),
        }, kind, closed);
      },
      choosePath: (kind, select) => new ChooseVaultPath(this.app, kind, select).open(),
      backgroundUrl: path => resolveBackground(this.app.vault, path),
      hotkeys: () => {
        // Obsidian exposes commands publicly. Some builds also allow jumping
        // directly to the native hotkey picker. Never write its keymap file.
        const { setting } = this.app as App & {
          setting?: { open(): void; openTabById(id: string): { setQuery?(query: string): void } | undefined };
        };
        try {
          if (setting?.openTabById) {
            setting.open();
            const tab = setting.openTabById("hotkeys");
            if (tab?.setQuery) { tab.setQuery("KotaraCal"); return; }
          }
        } catch { /* The command is still available in Settings. */ }
        new Notice(t("在「设置 → 快捷键」搜索「KotaraCal」，点命令旁的加号设置按键。",
          "Search for KotaraCal in Settings → Hotkeys and click + next to a command."));
      },
      countNative: async (value, folder) => {
        const path = this.nativePath(value);
        return (await previewCheckboxes(this.app, this.state, path, folder)).summary;
      },
      configure: (changes, credential, chooseLists) => this.serial(async () => {
        if (!DIDA_ENABLED && (credential !== undefined || changes.syncMethod === "dida")) {
          throw new Error(t("此版本未启用该连接。", "This connection is disabled in this build."));
        }
        if ((credential !== undefined || "didaProjectIds" in changes) && this.state.syncMethod !== "dida") {
          throw new Error(inactiveService(this.state, "inbox"));
        }
        const reuse = typeof credential === "object" ? this.previousKey : undefined;
        const token = typeof credential === "object" ? (reuse && this.app.secretStorage.getSecret(reuse)) : credential;
        if (typeof credential === "object" && !token) {
          throw new Error(t("本机未找到之前的口令，请填写原账号的 API 口令。", "No saved token on this device. Enter a token for the original account."));
        }
        if (token === "") return this.disconnectDida();
        const { candidate, nativeEdit } = this.preferenceDraft(changes, token);
        const scopeChanged = "didaProjectIds" in changes;
        if (scopeChanged) {
          if (!this.state.didaInbox) throw new Error(t("请先连接滴答清单。", "Connect Dida365 first."));
          if (candidate.didaProjectIds !== undefined) {
            const known = new Set([...candidate.projects.map(p => p.id), ...(this.state.didaProjectIds ?? [])]);
            if (!Array.isArray(candidate.didaProjectIds) || candidate.didaProjectIds.some(id => !didaList(id) || !known.has(id))) {
              throw new Error(t("滴答清单列表已变化，请重新打开设置。", "The Dida365 lists changed. Reopen settings."));
            }
            candidate.didaProjectIds = [...new Set(candidate.didaProjectIds)];
          }
          candidate.historyScan = undefined;
        }
        const added = scopeChanged ? candidate.projects.filter(p =>
          didaSelected(candidate, p.id) && !didaSelected(this.state, p.id)) : [];
        const future = scopeChanged && !!this.state.didaProjectIds && candidate.didaProjectIds === undefined;
        const expansion = added.length || future ? { names: added.map(p => p.name), future } : undefined;
        if (expansion && !this.token()) throw new Error(t("请先连接滴答清单。", "Connect Dida365 first."));
        const prefixChanged = candidate.notePrefix !== this.state.notePrefix;
        const linkChanged = candidate.autoLinkNotes !== this.state.autoLinkNotes;
        const timerChanged = candidate.interval !== this.state.interval;
        const methodChanged = candidate.syncMethod !== this.state.syncMethod;
        const missingDefault = methodChanged && switchDefault(this.state, candidate);
        const reviewNative = methodChanged && switchNativeTarget(this.state, candidate);
        const nativeChanged = methodChanged || candidate.nativeEnabled !== this.state.nativeEnabled ||
          (!!candidate.nativeEnabled && (scopeChanged || candidate.nativePath !== this.state.nativePath ||
            candidate.nativeProject !== this.state.nativeProject || candidate.folder !== this.state.folder));
        const shareBody = this.state.newNoteMode === "property" && candidate.newNoteMode === "body";
        const needsReview = !!token || !!expansion || (!!candidate.nativeEnabled && nativeEdit) || shareBody || (timerChanged && !!candidate.interval);
        let resumeCount = 0;
        if (DIDA_ENABLED && token) {
          const api = this.api(token);
          const projects = await api.projects();
          candidate.didaInbox = await api.identifyInbox();
          if (!this.state.didaInbox) Object.assign(candidate, this.local.resume());
          candidate.projects = withDav([...candidate.projects.filter(p => localList(p.id)), ...didaCatalog(candidate, projects)], candidate.davLists);
          const records = candidate.entries.filter(e => didaList(e.task.projectId));
          if (!this.state.didaInbox || this.state.didaInbox === "inbox") resumeCount = records.length;
          // Existing DAV-only approvals do not grant access to Dida365 rows.
          candidate.uploads = dav(candidate.nativeProject || candidate.defaultProject) && !records.some(e => e.checkbox)
            ? { native: this.state.uploads?.native } : undefined;
          candidate.historyScan = undefined;
        }
        if (changes.defaultProject !== undefined) {
          if (!allowedDefault(candidate, changes.defaultProject) ||
              !workspaceLists(candidate).some(p => p.id === changes.defaultProject)) {
            throw new Error(t("请选择本地清单或当前同步服务的清单。", "Choose a local list or one from the current service."));
          }
          candidate.defaultProject = changes.defaultProject;
          if (!token && candidate.syncMethod !== "local") candidate.syncDefaultPrompted = true;
        }
        let transfer: TransferChoice | undefined;
        if (DIDA_ENABLED && token && chooseLists) {
          const result = await chooseDidaLists(this.app, candidate);
          if (!result) throw new ApprovalCancelled(t("已取消连接，原设置不变。", "Connection cancelled. Your settings are unchanged."));
          candidate.didaProjectIds = result.didaProjectIds;
          if (result.matchLocal) {
            const choice = await chooseLocalTransfer(this.app, candidate, false, true);
            if (!choice || choice === "skip") throw new ApprovalCancelled(t("已取消连接和迁移，原设置不变。",
              "Connection and transfer cancelled. Your settings are unchanged."));
            transferEntries(candidate, choice);
            transfer = choice;
          }
        }
        if (shareBody) candidate.uploads = { ...candidate.uploads, body: false };
        if (!candidate.nativeEnabled && candidate.uploads?.native) candidate.uploads = { body: candidate.uploads.body };
        let index: NativeTasks | undefined;
        if (needsReview && (token || this.connected())) {
          const reviewed = await reviewUploads(this.app, candidate, review => confirmUploads(this.app, review),
            !!(token ?? this.token()), "settings", resumeCount, { lists: expansion, sources: transfer?.sources });
          candidate.uploads = reviewed.permissions;
          index = reviewed.index;
        }
        if (this.closed) return;
        if (DIDA_ENABLED && token) await this.saveConnection(candidate, token, reuse);
        else {
          await this.persist(candidate);
          Object.assign(this.state, candidate);
        }
        if (this.closed) return;
        if (needsReview || methodChanged) {
          this.waitingForApproval = false;
          this.pauseReason = "";
        }
        if (methodChanged) {
          this.lastError = "";
          this.retryOnline = false;
        }
        if (prefixChanged || nativeChanged || index) this.resetNativeIndex();
        if (nativeChanged || index || (prefixChanged && this.nativeReady())) {
          if (methodChanged || scopeChanged) await this.scanForSync(index);
          else await this.scanNative(index);
          await this.persist();
        }
        if (linkChanged && candidate.autoLinkNotes) await this.saveLinks();
        if (timerChanged || token || methodChanged) this.schedule();
        if (changes.ccfEnabled !== undefined) this.academic?.schedule();
        if (transfer) await this.runSync(true, { transfer });
        if (token || expansion || methodChanged || (timerChanged && this.state.interval)) await this.offerSyncDefault();
        if (methodChanged) this.notifyDestination(missingDefault, reviewNative);
        if (!transfer && (needsReview || methodChanged) && this.state.interval && this.connected()) {
          if (methodChanged && this.syncQueued) this.retryOnline = true;
          else this.sync();
        }
      }),
    };
  }

  private nativePath(value: string) {
    const path = normalizeNativePath(value);
    const target = this.app.vault.getAbstractFileByPath(path);
    if (!target || (target instanceof TFile && target.extension !== "md")) {
      throw new Error(t("请选择实际存在的 Markdown 文件或文件夹。", "Choose an existing Markdown file or folder."));
    }
    return path;
  }

  private async openNote(entry: Entry) {
    if (entry.checkbox) {
      const row = checkboxRow(this.native, entry.checkbox.key);
      await this.native.open(row.id);
      return;
    }
    const notes = this.notes();
    await reconcileFile(entry, notes);
    if (entry.noteError) {
      const file = entry.path && this.app.vault.getFileByPath(entry.path);
      if (file) await this.app.workspace.getLeaf("tab").openFile(file);
      throw new Error(entry.noteError);
    }
    const file = await notes.ensure(entry.task, this.state.folder, entry.path, this.state.newNoteMode);
    entry.path = file.path;
    entry.written = entry.task;
    delete entry.linkOnly;
    delete entry.noteRemoved;
    await this.saveLinks(notes);
    await notes.reveal(file);
  }

  private description(entry: Entry) {
    void this.serial(async () => {
      const notes = this.notes();
      await reconcileFile(entry, notes);
      if (entry.noteError) throw new Error(entry.noteError);
      const task = entry.task;
      const file = await notes.locate(task.id, entry.path);
      if (!file) throw new Error(t("请先双击任务创建笔记。", "Double-click the task to create a note first."));
      const snapshot = await notes.description(file, task);
      new DescriptionDialog(this.app, file.path, snapshot, (mode, from) => this.serial(async () => {
        if (!this.state.entries.includes(entry) || !same(task, entry.task)) throw new Error(t("任务已更新，请重新核对。", "The task changed. Review it again."));
        const next = await notes.switchMode(file, task, mode, from, snapshot);
        entry.task = entry.written = next;
        await this.persist();
        this.edited();
        new Notice(mode === "body" ? t("已开启正文同步。", "Note body sync enabled.") : t("已切换到属性同步。", "Switched to property sync."));
      })).open();
    }).catch(notice);
  }

  private checkHierarchy(task: Task, original?: Task) {
    if (original && !canMove(original.projectId, task.projectId)) throw new Error(t("为避免误传，不能跨同步来源移动任务。", "Moving tasks between sync sources is disabled to avoid unintended uploads."));
    if (original) this.checkMoveScope(original.projectId, task.projectId);
    if (original && original.parentId === task.parentId && original.projectId === task.projectId) return;
    if (original && original.projectId !== task.projectId &&
        this.state.entries.some(e => e.task.parentId === task.id)) {
      throw new Error(DIDA_ENABLED && didaList(original.projectId) ? t("有子任务的任务请在滴答中整体移动，再同步到日历。", "Move the whole group in Dida365, then sync the calendar.")
        : t("请在任务详情中点击清单名，整组移动父子任务。", "Select the list name in task details to move the whole group."));
    }
    const map = new Map(this.state.entries.map(e => [e.task.id, e.task]));
    const issue = parentProblem(task, map);
    if (issue) throw new Error(issue);
    if (task.parentId && map.get(task.parentId)?.status) throw new Error(t("请选择未完成的父任务。", "Choose an open parent task."));
  }

  private checkMoveScope(from: string, to: string) {
    if (from !== to && !workspaceLists(this.state).some(p => p.id === to)) {
      throw new Error(t("目标清单已不可用，请重新选择。", "Destination unavailable. Choose another list."));
    }
    if (from !== to && didaList(from) && (!didaSelected(this.state, from) || !didaSelected(this.state, to))) {
      throw new Error(t("移动任务前，请在「清单管理」中将原清单和目标清单都设为「同步」。",
        "Enable sync for both lists in Manage lists before moving this task."));
    }
  }

  private projectDialog(id?: string, choose?: (project: Project) => void, restrictTo?: string) {
    if (id && dav(id)) {
      const list = this.state.davLists?.find(l => l.id === id);
      if (list) this.preferences().manageDav(list.kind, () => {});
      return;
    }
    const before = workspaceLists(this.state).find(project => project.id === id);
    if (id && (!before || id.startsWith("inbox") || id === LOCAL_INBOX)) {
      new Notice(t("无法编辑该清单。", "This list can’t be edited."));
      return;
    }
    const target = id || restrictTo;
    const connected = DIDA_ENABLED && !!this.token();
    if (target && didaList(target) && !connected) {
      new Notice(t("请在「连接与同步」中选中并连接滴答清单。", "Select and connect Dida365 in Connections and sync first."));
      this.actions.settings();
      return;
    }
    const location = !connected || (target && localList(target)) ? "local" : target ? "dida" : "choose";
    const secret = this.state.secretId;
    new ProjectDialog(this.app, before, this.state.defaultProject, location, draft => this.serial(async () => {
      if (draft.local) return this.saveLocalProject(before, draft, choose);
      if (before && !didaSelected(this.state, before.id)) {
        throw new Error(t("此清单已暂停，请先恢复同步再修改云端清单。", "Resume sync for this list before editing it on Dida365."));
      }
      const token = this.token();
      if (!token || this.state.secretId !== secret) throw new Error(t("连接已变更，请重新打开清单。", "The connection changed. Reopen the list."));
      const api = this.api(token);
      const saved = before ? await api.updateProject(before, draft.name, draft.color)
        : await api.createProject(draft.name, draft.color);
      const projects = this.state.projects;
      const index = projects.findIndex(project => project.id === saved.id);
      if (index < 0) projects.push(saved);
      else projects[index] = saved;
      // Creating a new, empty Dida365 list is an explicit opt-in for that
      // list alone. Do not switch a custom scope back to the entire account.
      if (!before && this.state.didaProjectIds && !this.state.didaProjectIds.includes(saved.id)) {
        this.state.didaProjectIds = [...this.state.didaProjectIds, saved.id];
      }
      if (draft.makeDefault) this.state.defaultProject = saved.id;
      // The cloud write is final even if the local cache fails. Do not leave
      // the creation form open to re-submit an already accepted project.
      try {
        await this.persist();
        if (!before) await this.offerSyncDefault();
        new Notice(t(`已在滴答${before ? "更新" : "创建"}清单「${saved.name}」。`, `${before ? "Updated" : "Created"} “${saved.name}” in Dida365.`) +
          (didaSelected(this.state, saved.id) ? "" : t("请在「连接与同步」中勾选它以同步任务。", " Select it in Connections and sync to sync tasks.")));
      } catch {
        new Notice(t("滴答已保存清单，但本地缓存写入失败。请检查库的可写权限并重新同步。", "Dida365 saved the list, but the local cache could not be updated. Check vault write permissions and sync again."));
      }
      choose?.(saved);
    }), this.state.newListPreference ?? "ask").open();
  }

  private async saveLocalProject(before: Project | undefined, draft: ProjectDraft, choose?: (project: Project) => void) {
    const projects = this.state.projects;
    if (before && !projects.includes(before)) throw new Error(t("清单已变更，请重新打开。", "The list changed. Reopen it and try again."));
    if (projects.some(p => localList(p.id) && p !== before && p.name === draft.name)) throw new Error(t("已有同名清单，请更换名称。", "A list with that name already exists."));
    const saved = { id: before?.id ?? "local:" + crypto.randomUUID(), name: draft.name, color: draft.color || before?.color };
    const next = { ...this.state,
      projects: before ? projects.map(p => p === before ? saved : p) : withDav([...projects, saved], this.state.davLists) };
    if (draft.makeDefault) {
      next.defaultProject = saved.id;
      if (next.syncMethod !== "local") next.syncDefaultPrompted = true;
    }
    await this.persist(next);
    Object.assign(this.state, next);
    choose?.(saved);
  }

  private edit(entry?: Entry, initial?: Task) {
    const original = entry?.task ?? initial!;
    new TaskDialog(this.app, original, workspaceLists(this.state), !entry, (next, open) =>
      this.serial(async () => {
        const item = entry ?? { task: newTaskIn(next, next.projectId) };
        if (entry) await this.applyEdit(item, original, next);
        else {
          if (!workspaceLists(this.state).some(p => p.id === item.task.projectId)) {
            throw new Error(t("目标清单已不可用。", "The destination list is no longer available."));
          }
          this.checkHierarchy(item.task);
          assertRoute(item);
          this.state.entries.push(item);
          try { await this.persist(); }
          catch (error) { this.state.entries.pop(); throw error; }
        }
        this.edited();
        if (open) await this.openNote(item).catch(notice);
        else if (!entry && next.parentId) await this.saveLinks().catch(notice);
      }), entry ? this.removalFor(entry) : undefined,
      this.state.entries.filter(e => !e.cleanup && !e.checkbox?.paused).map(e => e.task),
      !entry || localList(original.projectId) || (didaList(original.projectId) && this.token())
        ? choose => this.projectDialog(undefined, choose, entry?.task.projectId) : undefined,
      entry?.checkbox ? sourceLabel(entry.checkbox) : undefined,
      id => this.destinationLabel(id)).open();
  }

  private destinationLabel(id: string) {
    if (localList(id)) return t("仅保存在本地，不会同步到滴答或 DAV。", "Local only. This task won’t sync to Dida365 or DAV.");
    if (!serviceActive(this.state, id)) return inactiveService(this.state, id);
    if (didaList(id) && !this.token()) return t("滴答已断开。请重新连接，并为此清单开启同步。", "Dida365 is disconnected. Reconnect and enable sync for this list.");
    const list = this.state.davLists?.find(l => l.id === id);
    if (list && !this.accounts().connected(list)) return t("DAV 已断开。重新连接后才能同步。", "DAV is disconnected. Reconnect to sync.");
    if (didaList(id) ? !didaSelected(this.state, id) : !this.state.davLists?.some(l => l.id === id && l.enabled)) {
      return t("此清单已暂停同步，修改会先保存在本地。", "Sync is paused for this list. Changes stay here until you resume.");
    }
    if (this.offline) return this.state.interval
      ? t("离线保存，网络恢复后自动同步。", "Saved offline. Sync will resume when back online.")
      : t("离线保存，网络恢复后请点「立即同步」。", "Saved offline. Choose Sync now when back online.");
    return syncLabel(this.state, id, true) + (this.state.interval ? "" : t("。保存后请点「立即同步」。", ". Choose Sync now after saving."));
  }

  private removalFor(root: Entry): Removal | undefined {
    const all = this.state.entries;
    const byId = new Map(all.map(e => [e.task.id, e]));
    let tasks: Task[];
    try { tasks = subtree(root.task.id, all.map(e => e.task)); }
    catch { return; }
    const members = tasks.map(task => byId.get(task.id)!);
    const unsafe = (e: Entry) => e.cleanup || e.sending || e.moveGroup || e.verifyCreate ||
      (e.base && (!serviceActive(this.state, e.task.projectId) ||
        (didaList(e.task.projectId) && !didaEntrySelected(this.state, e)))) ||
      (e.checkbox && (e.checkbox.paused || !this.state.nativeEnabled));
    if (members.some(unsafe)) return;
    const paths = members.map(e => e.path);
    const nativeKeys = members.map(e => e.checkbox?.key);
    const cloud = members.some(e => e.base);
    const ids = new Set(tasks.map(t => t.id));
    return {
      cloud, policy: this.state.onDelete, paths: paths.filter((p): p is string => !!p),
      descendants: tasks.slice(1), nativeCount: nativeKeys.filter(Boolean).length,
      run: action => this.serial(async () => {
        const notes = this.notes();
        if (nativeKeys.some(Boolean)) await this.scanNative();
        const verify = () => {
          if (this.state.entries !== all || members.some((e, i) => !all.includes(e) || unsafe(e) || e.path !== paths[i] ||
            e.checkbox?.key !== nativeKeys[i] || e.task.id !== tasks[i].id || !same(e.task, tasks[i])) ||
            all.some(e => e.task.parentId && ids.has(e.task.parentId) && !ids.has(e.task.id)) ||
            members.some(e => !!e.base) !== cloud) throw new Error(t("任务或关联文件已变化，请重新核对删除范围。", "A task or linked file changed. Review what will be deleted."));
        };
        verify();
        await this.backup("delete", members);
        await reconcileFiles(members, notes);
        verify();
        if (members.some(e => hasProblem(e) || (e.base && pending(e)))) {
          throw new Error(t("请先同步并处理所选任务的本地修改，再删除。", "Sync and review local edits before deleting these tasks."));
        }
        // Capture all files before the first DELETE. A checkbox is only a
        // link to a line, never permission to trash its containing document.
        const plan = [];
        for (const entry of members) {
          const policy = entry.path && !entry.checkbox ? action : "keep";
          plan.push({ entry, policy, finish: await prepareRemoval(this.app, entry, policy, this.state) });
        }
        members.forEach(assertRoute);
        const isDav = dav(root.task.projectId);
        const listSource = this.state.davLists?.find(l => l.id === root.task.projectId);
        const deleteDav = cloud && isDav && listSource
          ? await prepareDavDeletion(listSource, await this.accounts().open(listSource), members) : undefined;
        const api = DIDA_ENABLED && cloud && !isDav && this.token() ? this.api(this.token()) : undefined;
        if (cloud && !api && !deleteDav) throw new Error(t("请先连接任务所属清单。", "Connect the task’s list first."));
        if (DIDA_ENABLED && api) {
          // Reading the Inbox checks the account itself. A shared task list
          // could be accessible through a different account, even with the same IDs.
          if (root.task.projectId !== "inbox" && this.state.didaInbox && this.state.didaInbox !== "inbox") {
            await api.identifyInbox();
          }
          const list = await api.tasks(root.task.projectId);
          if (list.some(t => t.parentId && ids.has(t.parentId) && !ids.has(t.id))) {
            throw new Error(t("滴答中还有未列出的子任务，请同步后重新确认。", "Dida365 has more subtasks. Sync and review the list again."));
          }
          for (const entry of members) {
            if (!entry.base) continue;
            const fresh = await api.get(entry.base.projectId, entry.base.id);
            if (!fresh || !same(fresh, entry.task)) throw new Error(t("滴答任务已变化，请先同步。", "The task changed in Dida365. Sync first."));
          }
        }
        let done = 0;
        try {
          // Delete leaves first. Persist every confirmed result but refresh
          // links only once, so pending file snapshots remain valid.
          for (const { entry, policy, finish } of plan.reverse()) {
            if (DIDA_ENABLED && entry.base && api) await api.remove(entry.base.projectId, entry.base.id);
            if (entry.base && deleteDav) await deleteDav(entry);
            if (entry.checkbox) (this.state.ignoredCheckboxes ??= []).push(entry.checkbox.key);
            await this.finishRemoval(entry, policy, finish, true);
            done++;
          }
        } catch (error) {
          throw new Error((done ? t(`已处理 ${done} 项，其余已暂停，请先同步核对。`,
            `Processed ${done}. The remaining tasks are paused. Sync to review them. `) : "") + message(error));
        } finally {
          await this.saveLinks(notes);
        }
      }),
    };
  }

  private entryIndex(entry: Entry) {
    const index = this.state.entries.indexOf(entry);
    if (index < 0) throw new Error(t("任务已变更，请重新核对。", "The task changed. Review it again."));
    return index;
  }

  private async finishRemoval(entry: Entry, action: FileAction, finish: () => Promise<void>, deferLinks = false) {
    if (action !== "keep") {
      this.entryIndex(entry);
      const { cleanup, problem } = entry;
      entry.cleanup = action;
      entry.problem = { message: t("任务已移除，关联笔记尚未处理。", "Task removed. Review its linked note.") };
      try { await this.persist(); }
      catch (error) {
        // A normal task deletion may already have committed on the server.
        // Only roll back a decision made locally in the review dialog.
        if (!deferLinks) {
          entry.cleanup = cleanup;
          entry.problem = problem;
        }
        throw error;
      }
      if (this.closed) throw new SaveFailure(t("插件已停用，已停止写入。", "Plugin unloaded. Writes stopped."));
      try { await finish(); }
      catch (error) {
        entry.problem.message += " " + message(error);
        await this.persist();
        throw new Error(entry.problem.message);
      }
    }
    this.state.entries.splice(this.entryIndex(entry), 1);
    if (action === "keep") await clearLinks(entry, this.notes()).catch(notice);
    if (deferLinks) await this.persist();
    else await this.saveLinks();
  }

  private async applyEdit(entry: Entry, before: Task, after: Task) {
    if (!this.state.entries.includes(entry)) throw new Error(t("任务已移除，请重新打开日历。", "The task was removed. Reopen the calendar."));
    const files = this.notes();
    if (entry.checkbox) {
      if (!this.nativeReady() || entry.checkbox.paused) throw new Error(t("原生任务同步已暂停。", "Markdown task sync is paused."));
      await this.scanNative();
      if (entry.checkbox.paused) throw new Error(t("原生任务同步已暂停。", "Markdown task sync is paused."));
    } else await reconcileFile(entry, files);
    if (entry.noteError) throw new Error(entry.noteError);
    const change = merge(before, after, entry.task);
    if (change.conflicts.length || (before.status !== after.status &&
        (entry.task.startDate !== before.startDate || entry.task.dueDate !== before.dueDate))) {
      throw new Error(t("编辑期间任务有变更，请重新打开任务核对。", "The task changed while you were editing. Reopen it to review."));
    }
    if (entry.migratingFrom && change.mine.projectId !== entry.task.projectId) {
      throw new Error(t("请先完成本地清单迁移，再更换清单。", "Finish the local list transfer before changing lists."));
    }
    if (entry.moveGroup && (change.mine.projectId !== entry.task.projectId || change.mine.parentId !== entry.task.parentId)) {
      throw new Error(t("请先同步整组移动，再修改清单或层级。", "Sync the group move before changing the list or hierarchy."));
    }
    this.checkHierarchy(change.mine, entry.task);
    if (entry.checkbox) {
      const row = checkboxRow(this.native, entry.checkbox.key);
      const next = change.mine;
      const date = (next.startDate || next.dueDate).slice(0, 10);
      await this.native.update(row, { title: next.title, startDate: date, status: next.status ? 2 : 0 });
      entry.checkbox.last = { ...entry.checkbox.last, title: next.title, date, done: !!next.status };
    }
    entry.task = change.mine;
    if (entry.problem?.canRetry && !entry.problem.groupMove) delete entry.problem;
    await this.persist();
    if (entry.path) {
      await reconcileFile(entry, files);
      await this.persist();
      if (entry.noteError) notice(new Error(entry.noteError));
    }
    if (before.title !== entry.task.title || before.parentId !== entry.task.parentId ||
        before.projectId !== entry.task.projectId) await this.saveLinks(files);
  }

  private async moveTogether(before: Task, projectId: string, confirmed: Task[]) {
    this.checkMoveScope(before.projectId, projectId);
    const entries = this.state.entries;
    const byId = new Map(entries.map(e => [e.task.id, e]));
    const notes = this.notes();
    const expected = new Map(confirmed.map(task => [task.id, task]));
    const members = confirmed.map(task => {
      const member = byId.get(task.id);
      if (!member || member.cleanup || member.migratingFrom || member.checkbox?.paused) throw new Error(t("任务范围已变化，请重新同步后再试。", "The group changed. Sync and try again."));
      return member;
    });
    if (members.some(e => e.checkbox)) await this.scanNative();
    await this.backup("move", members);
    await reconcileFiles(members, notes);
    const root = byId.get(before.id);
    if (!root) throw new Error(t("任务已移除，请重新打开日历。", "The task was removed. Reopen the calendar."));
    const family = moveFamily(root.task, entries.map(e => e.task));
    if (family.length !== members.length || !family.every(task => {
      const prev = expected.get(task.id);
      return prev && prev.parentId === task.parentId && prev.projectId === task.projectId &&
        prev.title === task.title && prev.status === task.status;
    })) throw new Error(t("任务或层级已发生变化，请重新打开详情核对。", "The task or its hierarchy changed. Reopen the details to review."));
    for (const e of members) {
      if (e.checkbox?.paused || hasProblem(e) || e.moveGroup || e.verifyCreate ||
        (e.base && (e.base.parentId !== e.task.parentId || e.base.projectId !== e.task.projectId))) {
        throw new Error(t(`请先同步并核对「${e.task.title}」，再移动整组任务。`, `Sync and review “${e.task.title}” before moving the group.`));
      }
    }
    const group = members.some(e => e.base) ? crypto.randomUUID() : undefined;
    const originals = members.map(e => e.task);
    for (const entry of members) {
      entry.task = { ...entry.task, projectId };
      if (group) entry.moveGroup = group;
    }
    // Persist the entire set in one checkpoint before updating individual notes.
    try { await this.persist(); }
    catch (error) {
      members.forEach((entry, i) => { entry.task = originals[i]; delete entry.moveGroup; });
      throw error;
    }
    await reconcileFiles(members, notes);
    await this.saveLinks(notes);
  }

  private change(id: string, transform: (task: Task) => Task, toggle = false) {
    const entry = this.find(id);
    if (!entry || (entry.task.status && !(toggle && entry.task.status === 2 &&
        (dav(entry.task.projectId) || localList(entry.task.projectId) || (entry.checkbox && !entry.task.repeatFlag))))) return;
    const before = entry.task;
    void this.serial(async () => {
      await this.applyEdit(entry, before, transform(before));
      this.edited();
    }).catch(notice);
  }

  private decide = (entry: Entry, decision: Decision, snapshot: string) => this.serial(async () => {
    if (!this.state.entries.includes(entry) || JSON.stringify(entry) !== snapshot) {
      throw new Error(t("任务已变更，请重新打开待处理列表。", "The task changed. Reopen Review."));
    }
    if (typeof decision === "object") {
      const { action, note } = decision;
      // This only retires a local record. Never send a DELETE or cascade to children.
      if (entry.checkbox || !(entry.cleanup || entry.problem?.missing || entry.sending === "create") ||
          [...this.state.entries, ...this.dormant].some(other => other !== entry &&
            (other.path === note.path || other.checkbox?.path === note.path ||
             other.task.id === entry.task.id || other.written?.id === entry.task.id))) {
        throw new Error(t("这篇笔记还有其他关联或任务状态已变化，已停止处理。",
          "The note has another link or the task status changed. No action was taken."));
      }
      await assertNoteUnchanged(this.app, note);
      const linked = { ...entry, path: note.path };
      await this.backup("delete", [linked]);
      const finish = await prepareRemoval(this.app, linked, action, this.state, this.notes(), note);
      await this.finishRemoval(entry, action, finish);
      return;
    }
    if (DIDA_ENABLED && entry.problem?.groupMove && (decision === "retry" || decision === "theirs")) {
      const members = this.state.entries.filter(e => e.moveGroup === entry.moveGroup);
      await this.backup("move", members);
      resolveMoveGroup(this.state.entries, entry, decision);
      const notes = this.notes();
      await reconcileFiles(members, notes);
      await this.saveLinks(notes);
      this.edited();
      return;
    }
    if (decision === "keep") {
      if (!entry.cleanup && !entry.problem?.missing) throw new Error(t("任务状态已变化。", "The task status changed."));
      await this.backup("delete", [entry]);
      await this.finishRemoval(entry, decision, await prepareRemoval(this.app, entry, decision, this.state));
      return;
    } else if (decision === "forget") {
      if (entry.checkbox) {
        const source = entry.checkbox;
        (this.state.ignoredCheckboxes ??= []).push(source.key);
        if (source.missing && entry.base) {
          delete entry.checkbox;
          delete entry.noteError;
          entry.task = entry.base;
          await this.persist();
          return;
        }
      }
      this.state.entries.splice(this.entryIndex(entry), 1);
      await clearLinks(entry, this.notes()).catch(notice);
    } else {
      const notes = this.notes();
      if (entry.checkbox) {
        if (decision === "file" || decision === "calendar") {
          const observed = entry.noteConflict!;
          if (!this.nativeReady()) throw new Error(t("请先确认复选框目标清单和同步范围。", "Review the checkbox destination and scope first."));
          await this.native.scan(true, this.state.nativePath!, this.state.folder);
          await this.reconcileNative({ entry, observed, useFile: decision === "file" });
        } else {
          resolve(entry, decision);
          await this.scanNative();
        }
        if (entry.noteError) throw new Error(entry.noteError);
      } else if (decision === "file" || decision === "calendar") {
        await reconcileFile(entry, notes, { observed: entry.noteConflict!, useFile: decision === "file" });
      } else {
        resolve(entry, decision);
        await reconcileFile(entry, notes);
      }
      this.edited();
    }
    await this.saveLinks();
  });

  readonly actions: CalendarActions = {
    browseCcf: visit => this.academic?.browse(visit),
    setCcfVisible: visible => { void this.academic?.setVisible(visible).catch(notice); },
    followCcf: request => { void this.academic?.follow(request).catch(notice); },
    openCcf: ({ record, slot }) => this.academic?.open(record, slot),
    rolloverCcf: () => this.refresh(),
    remove: id => {
      const entry = this.find(id);
      if (entry?.base && !serviceActive(this.state, entry.task.projectId)) {
        new Notice(t("删除已同步的任务前，请先切回它所属的同步服务。", "Switch back to this task’s service before deleting it."));
        return;
      }
      const removal = entry && this.removalFor(entry);
      if (!entry || !removal) return notice(new Error(t("存在未确认、已暂停或层级异常的任务，请先同步核对。", "Some tasks are pending, paused or have hierarchy issues. Sync and review them first.")));
      new ConfirmRemoval(this.app, entry.task, removal, () => {}).open();
    },
    quickEdit: (before, next, family) => this.serial(async () => {
      const entry = this.find(before.id);
      if (!entry || entry.task.id !== before.id || entry.cleanup || entry.sending || entry.task.status !== before.status) {
        throw new Error(t("任务已变更，请重新打开详情核对。", "The task changed. Reopen its details to review."));
      }
      if (same(before, next)) return;
      if (before.projectId !== next.projectId) {
        if (!canMove(entry.task.projectId, next.projectId)) throw new Error(t("暂不支持跨同步来源移动。", "Cannot move between sync sources."));
        if (entry.moveGroup) throw new Error(t("请先同步上一次整组移动。", "Sync the previous group move first."));
      }
      if (family) await this.moveTogether(before, next.projectId, family);
      else await this.applyEdit(entry, before, next);
      this.edited();
    }),
    setContinuous: value => {
      void this.serial(async () => {
        this.state.continuous = value;
        await this.persist();
      }).catch(notice);
    },
    createProject: () => this.projectDialog(),
    editProject: id => this.projectDialog(id),
    create: (date, projectId) => {
      const id = projectId || this.state.defaultProject;
      if (!workspaceLists(this.state).some(p => p.id === id)) {
        new Notice(t("清单已不可用，请先选择新任务的默认清单。", "List unavailable. Choose a default list for new tasks."));
        this.actions.settings();
        return;
      }
      this.edit(undefined, draft(id, date));
    },
    createChild: id => {
      const task = this.find(id)?.task;
      if (task && !task.status) this.edit(undefined, {
        ...draft(task.projectId, (task.startDate || task.dueDate).slice(0, 10)), parentId: task.id,
      });
    },
    toggleItem: (id, itemId) => this.change(id, task => ({
      ...task, items: task.items?.map(item => item.id === itemId ? { ...item, status: item.status ? 0 : 1 } : item),
    })),
    description: id => { const entry = this.find(id); if (entry) this.description(entry); },
    open: id => {
      const entry = this.find(id);
      if (entry) void this.serial(() => this.openNote(entry)).catch(notice);
    },
    edit: id => { const entry = this.find(id); if (entry) this.edit(entry); },
    toggle: id => this.change(id, task => ({ ...task, status: task.status ? 0 : 2 }), true),
    move: (id, date) => this.change(id, task => reschedule(task, date)),
    settings: () => new SettingsDialog(this.app, this.preferences()).open(),
    sync: () => this.sync(true),
    issues: () => new IssuesDialog(this.app, this.state, this.decide, entry => this.actions.open(entry.task.id)).open(),
  };
}
