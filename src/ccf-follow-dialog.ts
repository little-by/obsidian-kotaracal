import { Modal, type App } from "obsidian";
import { t } from "./i18n";

interface FollowOptions {
  title: string;
  date: string;
  destination: string;
  create: boolean;
  stopping: boolean;
  resume: boolean;
  weekly: boolean;
  cloud: boolean;
  manual: boolean;
  conference: boolean;
}

type Decision = { weekly: boolean } | undefined;

class CcfFollowDialog extends Modal {
  private result?: Decision;

  constructor(app: App, private options: FollowOptions, private done: (result: Decision) => void) {
    super(app);
  }

  onOpen() {
    const { contentEl: root, options: o } = this;
    const action = o.stopping ? t("取消关注", "Stop following") :
      o.resume ? t("恢复关注", "Resume following") : t("关注截稿日期", "Follow deadline");
    this.setTitle(action);
    root.addClass("kc-transfer");
    const summary = root.createDiv("kc-ccf-settings");
    summary.createEl("strong", { text: o.title });
    summary.createDiv({ text: o.date });
    summary.createDiv({ cls: "dida-help", text: o.destination });

    let weekly: HTMLInputElement | undefined;
    if (o.stopping) {
      root.createEl("p", { text: t(
        "这项任务将停止跟随截稿日期变化。本地任务和已有云端副本都会保留。如需删除，请到清单中操作。",
        "The task will stop following deadline changes. Your local task and any cloud copy will stay in place. You can delete the task from its list.") });
    } else {
      if (o.create) root.createEl("p", { text: o.cloud
        ? t("确认后将立即联网创建「CCF」清单，即使已设置为手动同步。", "Confirming creates the CCF list online now, even with manual sync.")
        : t("确认后将在本机新建「CCF」清单。", "Confirming creates a local CCF list.") });
      root.createEl("p", { text: o.resume
        ? t("将把原任务的日期改回上方截稿日期，继续跟随本轮改期。", "The existing task will use the deadline above and follow future changes to this round.")
        : t("只为这一轮创建一项任务，使用公开征稿信息。关注不会上传你的笔记。", "Only this round becomes a task, using public call details. Following does not upload your notes.") });
      if (o.cloud) root.createEl("p", { cls: "dida-help", text: o.manual
        ? t("请点「立即同步」将任务和后续改期发送到云端。", "Use Sync now to send the task and later date changes to the cloud.")
        : t("任务和后续改期会随清单同步。共享清单的成员也能看到任务。", "The task and later date changes sync with the list. Members of shared lists can see the task.") });
      if (o.conference && !o.weekly) {
        const label = root.createEl("label", { cls: "dida-check" });
        weekly = label.createEl("input", { type: "checkbox", cls: "kc-ccf-follow-weekly" });
        label.createSpan({ text: t("每周从 CCFDDL 检查会议改期（推荐）", "Check CCFDDL for changes weekly (recommended)") });
      }
      const source = o.conference
        ? o.weekly ? t("已开启每周更新会议。", "Weekly conference updates are on.")
          : t("也可以在「CCF」中手动更新会议。", "You can also refresh conference dates manually in CCF.")
        : t("期刊和专刊日期随导入的期刊数据或插件新版更新。", "Journal and special issue dates update with imported journal data or new plugin releases.");
      root.createEl("p", { cls: "dida-help", text: source + t(
        "关闭设置中的 CCF 总开关会暂停跟踪改期。", " Turning off CCF in settings pauses deadline tracking.") });
    }

    const controls = root.createDiv("dida-controls");
    const cancel = controls.createEl("button", { type: "button", cls: "kc-ccf-follow-cancel",
      text: o.stopping ? t("继续关注", "Keep following") : t("取消", "Cancel") });
    cancel.onclick = () => this.close();
    const confirm = controls.createEl("button", { type: "button", cls: "mod-cta kc-ccf-follow-confirm", text: action });
    confirm.onclick = () => {
      this.result = { weekly: o.weekly || !!weekly?.checked };
      this.close();
    };
    cancel.focus();
  }

  onClose() {
    this.contentEl.empty();
    this.done(this.result);
  }
}

export function confirmCcfFollow(app: App, options: FollowOptions): Promise<Decision> {
  return new Promise(resolve => new CcfFollowDialog(app, options, resolve).open());
}
