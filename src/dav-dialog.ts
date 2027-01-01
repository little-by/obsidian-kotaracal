import { type App, Modal, Notice } from "obsidian";
import { DIDA_ENABLED } from "./features";
import { locale, t } from "./i18n";
import { guideButton } from "./guide";

export interface DavInput {
  kind: "caldav" | "webdav";
  reconnectId?: string;
  name: string;
  url: string;
  username: string;
  password: string;
}

interface DavList {
  id: string;
  name: string;
  kind: DavInput["kind"];
  host: string;
  enabled: boolean;
  connected: boolean;
  lastSync?: string;
  error?: string;
  count: number;
}

export interface DavActions {
  lists(): DavList[];
  test(input: DavInput): Promise<number>;
  save(input: DavInput): Promise<void>;
  toggle(id: string, enabled: boolean): Promise<void>;
  disconnect(id: string): Promise<void>;
}

const protocol = { caldav: "CalDAV", webdav: "WebDAV" };
const taskCount = (n: number) => t(`${n} 条任务`, `${n} task${n === 1 ? "" : "s"}`);

function button(parent: HTMLElement, text: string, click: () => void | Promise<void>, cls = "") {
  const element = parent.createEl("button", { type: "button", text, cls });
  element.onclick = () => {
    click()?.catch(() => new Notice(t("操作失败，请重试。", "The operation failed. Try again.")));
  };
  return element;
}

function field(parent: HTMLElement, caption: string, type: "text" | "url" | "password" = "text") {
  const label = parent.createEl("label", { cls: "dida-field" });
  label.createSpan({ text: caption });
  const input = label.createEl("input", { type });
  input.autocomplete = type === "password" ? "new-password" : "off";
  input.autocapitalize = "none";
  input.spellcheck = false;
  input.required = true;
  return input;
}

class DavDialog extends Modal {
  constructor(app: App, private actions: DavActions, private kind: DavInput["kind"], private finished: () => void) { super(app); }

  onOpen() { this.overview(); }
  onClose() { this.reset(); this.finished(); }

  private lists() { return this.actions.lists().filter(list => list.kind === this.kind); }

  private reset() {
    const password = this.contentEl.querySelector<HTMLInputElement>('input[type="password"]');
    if (password) password.value = "";
    this.contentEl.empty();
    this.contentEl.scrollTop = 0;
  }

  private page(title: string) {
    this.reset();
    this.setTitle(protocol[this.kind] + " · " + title);
    return this.contentEl.createDiv("dida-dav");
  }

  // Closing the modal during a request must not restore the form or start
  // the next step. Lock every control during the operation.
  private async run(page: HTMLElement, error: HTMLElement, action: () => Promise<void>) {
    if (page.hasAttribute("aria-busy")) return;
    page.setAttribute("aria-busy", "true");
    const controls = [...page.querySelectorAll<HTMLInputElement | HTMLButtonElement>("input:enabled, button:enabled")];
    for (const el of controls) el.disabled = true;
    error.empty();
    try {
      await action();
    } catch (reason) {
      error.setText(reason instanceof Error ? reason.message : t("操作失败，请重试。", "The operation failed. Try again."));
    } finally {
      for (const el of controls) el.disabled = false;
      page.removeAttribute("aria-busy");
    }
  }

  private overview() {
    const lists = this.lists();
    if (!lists.length) return this.editor();
    const page = this.page(t("同步清单", "Synced lists"));
    const bar = page.createDiv("dida-controls");
    bar.createSpan({ cls: "dida-help", text: t("每个清单独立同步。", "Each list syncs separately.") });
    button(bar, t("添加清单", "Add list"), () => this.editor(), "mod-cta");
    for (const list of lists) {
      const card = page.createEl("section", { cls: "dida-dav-card" });
      const header = card.createDiv("dida-dav-header");
      header.createEl("strong", { text: list.name });
      header.createSpan({ cls: "dida-dav-status", text: !list.connected ? t("已断开", "Disconnected")
        : !list.enabled ? t("已暂停", "Paused") : list.error ? t("需处理", "Needs attention") : t("已启用", "Enabled") });
      card.createEl("p", { cls: "dida-help", text: list.host });
      const stamp = list.lastSync && new Date(list.lastSync);
      const last = stamp && Number.isFinite(stamp.valueOf())
        ? t("上次同步 ", "Last sync ") + stamp.toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })
        : t("尚未同步", "Never synced");
      card.createEl("p", { cls: "dida-help", text: taskCount(list.count) + " · " + last });
      if (list.error) card.createEl("p", { cls: "dida-error", text: list.error });
      const error = card.createDiv({ cls: "dida-error", attr: { role: "alert" } });
      const controls = card.createDiv("dida-controls");
      if (!list.connected) {
        button(controls, t("重新连接", "Reconnect"), () => this.editor(list));
        continue;
      }
      button(controls, t("断开连接", "Disconnect"), () => this.confirmDisconnect(list));
      button(controls, list.enabled ? t("暂停同步", "Pause sync") : t("恢复同步", "Resume sync"),
        () => this.run(page, error, async () => {
          await this.actions.toggle(list.id, !list.enabled);
          if (page.parentElement) this.overview();
        }));
    }
  }

  private confirmDisconnect(list: DavList) {
    const page = this.page(t("断开连接？", "Disconnect this list?"));
    page.createEl("strong", { text: list.name + " · " + list.host });
    page.createEl("p", { cls: "dida-help", text: t(
      "这会暂停同步并清除该清单保存的密码。本地任务、关联笔记和服务器数据都会保留。可用相同地址和用户名重新连接。若它是复选框目标清单，重连后需重新开启复选框同步。",
      "This pauses sync and forgets the password. Tasks, notes and server data stay in place. Reconnect with the same URL and username. If this is the checkbox destination, turn checkbox sync back on after reconnecting.") });
    const error = page.createDiv({ cls: "dida-error", attr: { role: "alert" } });
    const bar = page.createDiv("dida-controls");
    button(bar, t("取消", "Cancel"), () => this.overview()).focus();
    button(bar, t("断开连接", "Disconnect"), () => this.run(page, error, async () => {
      await this.actions.disconnect(list.id);
      if (page.parentElement) this.overview();
    }), "mod-warning");
  }

  private editor(previous?: DavList) {
    const page = this.page(previous ? t("重新连接清单", "Reconnect list") : t("添加清单", "Add list"));
    const hasLists = this.lists().length > 0;
    page.createEl("p", { cls: "dida-help", text: previous
      ? t(`请填写「${previous.name}」在 ${previous.host} 上原来的地址和用户名。`,
        `Use the original URL and username for “${previous.name}” on ${previous.host}.`)
      : DIDA_ENABLED ? t("每个地址对应一个独立清单。现有滴答任务会留在原清单。", "Each URL connects one separate list. Existing Dida365 tasks stay in their lists.")
      : t("每个地址对应一个独立清单。本地清单中的任务不会上传。", "Each URL connects a separate list. Tasks in local lists stay on this device.") });
    const name = field(page, t("清单名称", "List name"));
    name.maxLength = 100;
    name.value = previous?.name ?? "";
    name.placeholder = t("例如，个人计划", "e.g. Personal plans");
    const url = field(page, t("服务器地址", "Server URL"), "url");
    const cal = this.kind === "caldav";
    url.placeholder = cal ? "https://example.org/calendars/me/tasks/" : "https://example.org/dav/kotaracal/";
    url.parentElement!.createSpan({ text: cal
      ? t("填写支持 VTODO 的现有日历完整地址。", "Enter the full URL of an existing calendar that supports VTODO tasks.")
      : t("填写已建好的专用文件夹地址。只同步 KotaraCal 任务文件。", "Enter the URL of a dedicated folder you created. Only KotaraCal task files sync.") });
    const row = page.createDiv("dida-pair");
    const username = field(row, t("用户名", "Username"));
    const password = field(row, t("应用专用密码", "App password"), "password");
    page.createEl("p", { cls: "dida-help", text: t(
      "只读测试用你填写的账号和密码直接向该服务器查询列表，不上传任务。保存后，连接凭据由 Obsidian 密钥库保管。",
      "The read test sends your credentials directly to this server to list resources. It uploads no tasks. Saved credentials go into Obsidian’s secret storage.") });
    const error = page.createDiv({ cls: "dida-error", attr: { role: "alert" } });
    const review = page.createDiv("dida-dav-card");
    const summary = review.createEl("strong", { attr: { role: "status" } });
    review.createEl("p", { cls: "dida-help", text: t(
      "只同步这个清单的任务。正文模式下，关联笔记的完整正文（含链接和复选框文字）与任务描述双向更新。其他笔记和附件文件不会随之上传。共享清单的成员可能看到描述。",
      "Only this list's tasks sync. For linked notes in body mode, the full body, including links and checkbox text, syncs both ways with the task description. Other notes and attachment files stay out. People sharing the list may see descriptions.") });
    review.createEl("p", { cls: "dida-help", text: t(
      "开启自动同步时，保存后会开始同步。仅手动模式下，点「立即同步」才开始。取消会保留原设置。",
      "With automatic sync on, saving starts sync. In manual mode, choose Sync now when ready. Cancel keeps your current settings.") });
    const consent = review.createEl("label", { cls: "dida-check" });
    const allow = consent.createEl("input", { type: "checkbox" });
    consent.createSpan({ text: t("允许此清单的任务和描述与该服务器双向同步", "Allow this list’s tasks and descriptions to sync both ways with this server") });
    const bar = page.createDiv("dida-controls");
    button(bar, hasLists ? t("返回", "Back") : t("取消", "Cancel"), () => hasLists ? this.overview() : this.close());
    guideButton(bar, this.app, "services");
    const read = (): DavInput => ({
      kind: this.kind, ...(previous && { reconnectId: previous.id }), name: name.value.trim(),
      url: url.value.trim(), username: username.value.trim(), password: password.value,
    });
    let verified: DavInput | undefined;
    const matches = () => {
      const current = read();
      return !!verified && verified.kind === current.kind && verified.reconnectId === current.reconnectId
        && verified.name === current.name && verified.url === current.url
        && verified.username === current.username && verified.password === current.password;
    };
    const testLabel = t("只读测试", "Test read access");
    const test = button(bar, testLabel, async () => {
      resetReview();
      for (const input of [name, url, username, password]) {
        if (!input.reportValidity()) return;
        if (!input.value.trim()) {
          error.setText(t("请补全连接信息。", "Complete all connection fields."));
          input.focus();
          return;
        }
      }
      const input = read();
      test.setText(t("正在测试…", "Testing…"));
      await this.run(page, error, async () => {
        const count = await this.actions.test(input);
        if (!page.parentElement) return;
        verified = input;
        if (!matches()) return resetReview();
        const host = new URL(input.url).host;
        summary.setText([input.name, host, taskCount(count)].join(" · "));
        review.hidden = false;
        save.hidden = false;
        test.classList.remove("mod-cta");
      });
      test.setText(testLabel);
      if (verified) allow.focus();
    }, "mod-cta");
    const save = button(bar, t("保存并启用", "Save and enable"), () => {
      if (!allow.checked || !verified || !matches()) return resetReview();
      const approved = verified;
      return this.run(page, error, async () => {
        await this.actions.save(approved);
        if (page.parentElement) this.overview();
      });
    }, "mod-cta");
    const resetReview = () => {
      verified = undefined;
      review.hidden = true;
      allow.checked = false;
      save.disabled = true;
      save.hidden = true;
      test.classList.add("mod-cta");
      error.empty();
    };
    for (const input of [name, url, username, password]) input.oninput = resetReview;
    allow.onchange = () => { save.disabled = !allow.checked || !matches(); };
    resetReview();
    (previous ? url : name).focus();
  }
}

export function manageDav(app: App, actions: DavActions, kind: DavInput["kind"], onClose: () => void): void {
  new DavDialog(app, actions, kind, onClose).open();
}
