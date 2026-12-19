import { App, Modal } from "obsidian";
import { t } from "./i18n";

export class PrefixDialog extends Modal {
  private approved = false;
  constructor(app: App, private count: number, private skipped: number,
    private finish: (approved: boolean) => void) { super(app); }

  onOpen() {
    const { count, skipped, contentEl } = this;
    this.setTitle(t("将旧版任务属性改为 k-？", "Switch older task properties to k-?"));
    contentEl.createEl("p", { text: t(
      `找到 ${count} 篇使用旧前缀的任务笔记。例如，kotaracal-id 会改为 k-id。保留旧前缀也能继续同步。`,
      `Found ${count} task ${count === 1 ? "note" : "notes"} using an older prefix. For example, kotaracal-id will become k-id. Keeping the old names also preserves sync.`) });
    contentEl.createEl("p", { text: t(
      "只改任务属性名，保留属性值、正文和文件名。引用旧属性的查询和模板需自行调整。修改前会在插件的 backups 文件夹中备份笔记，请妥善保管。",
      "Only task property names change. Values, note bodies and filenames stay intact. Update any queries or templates that use the old names. Keep the copies made in the plugin’s backups folder private.") });
    if (skipped) contentEl.createEl("p", { cls: "dida-help", text: t(
      `另有 ${skipped} 篇无法安全修改，将跳过。`,
      `${skipped} additional notes cannot be safely updated and will be skipped.`) });
    const buttons = contentEl.createDiv("dida-controls");
    buttons.createEl("button", { type: "button", text: t("保留原前缀", "Keep existing names") }).onclick = () => this.close();
    buttons.createEl("button", { type: "button", cls: "mod-cta", text: t("统一改为 k-", "Change to k-") }).onclick = () => {
      this.approved = true;
      this.close();
    };
  }

  onClose() {
    this.contentEl.empty();
    this.finish(this.approved);
  }
}
