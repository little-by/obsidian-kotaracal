import { Modal, type App } from "obsidian";
import { t } from "./i18n";
import { DEFAULT_NOTE_PREFIX } from "./note-keys";
import { DIDA_ENABLED } from "./features";

type Topic = "calendar" | "services" | "notes" | "review";
interface Page {
  topic: Topic;
  label: string;
  title: string;
  steps: [string, string][];
}

function pages(): Page[] {
  return [
    {
      topic: "calendar", label: t("日历", "Calendar"),
      title: t("从一条任务开始", "Start with one task"),
      steps: [
        [t("手机白板", "Canvas on mobile"), t(
          "在白板右侧工具栏点日历图标可直接打开日历。也可以在命令面板执行「打开日历」。",
          "Tap the calendar icon on the right toolbar of a canvas to open your calendar. You can also run Open calendar from the command palette.")],
        [t("新建任务", "Create a task"), t(
          "在月历或周历的空白处双击，输入「周五读书会」。先选「本地收件箱」试用。即使之后连接同步服务，本地清单也不会上传。",
          "Double-click an empty space in the month or week view. Try adding “Friday book club” to Local inbox. Local lists stay offline even after you connect a service.")],
        [t("单击看详情", "Click for details"), t(
          "点标题、日期或优先级即可修改。点「添加子任务」记下「选一本书」。拖动任务可以改期。",
          "Click the title, date or priority to edit it. Use Add subtask for “Pick a book”. Drag a task to reschedule it.")],
        [t("双击打开笔记", "Double-click for a note"), t(
          "也可以在详情里点「打开笔记」。首次打开会创建关联笔记。打开原生复选框任务时，会定位到原来那一行。",
          "You can also select Open note. KotaraCal creates the linked note if needed. For a Markdown checkbox, it takes you to the original line.")],
      ],
    },
    {
      topic: "services", label: t("连接清单", "Connections"),
      title: t("选好任务的去向", "Choose where tasks go"),
      steps: [
        [t("先选同步方式", "Choose a service"), t(
          "在「设置 → KotaraCal → 连接与同步」中选择服务。自动同步间隔对所有已启用的连接生效。想自己控制首次同步时间，先选「仅手动」。",
          "Choose a service in Settings → KotaraCal → Connections and sync. The automatic sync interval applies to all active connections. To control the first sync, select Manual only before connecting.")],
        DIDA_ENABLED ? [t("滴答清单", "Dida365"), t(
          "在滴答网页版「设置 → 账户与安全」创建个人 API 口令，粘贴到插件设置，点「验证并连接」并核对同步范围。每个库只使用自己的同一账号。新建任务时选带「滴答清单」标记的清单即可同步。",
          "Create a personal API token under Account & security in the Dida365 web app. Paste it in settings, choose Verify and connect, and check the sync scope. Keep one personal account per vault. Choose a list marked Dida365 for tasks you want to sync.")]
          : [t("连接手机", "Connect your phone"), t(
            "在安卓端与这里选择同一 WebDAV 专用目录。在这个清单中新建测试任务，然后在两端同步。清单显示名称可以不同。",
            "Connect the Android app and this plugin to the same dedicated WebDAV folder. Add a test task to that list and sync both devices. The list names can differ.")],
        [t("CalDAV 或 WebDAV", "CalDAV or WebDAV"), t(
          "CalDAV 填支持 VTODO 的任务日历地址，WebDAV 填专用文件夹地址。输入用户名和应用专用密码，点「只读测试」，核对服务器和数量后再启用。",
          "Use the CalDAV URL of a VTODO calendar or the WebDAV URL of a dedicated folder. Enter a username and app password. Test read access, then check the server and count before enabling.")],
        [t("核对默认清单", "Check your default list"), t(
          "「默认清单」选好后自动保存。先用一条示例任务验证来回修改。手动模式下点「立即同步」。切换设置面板不会搬移任务。",
          "Choosing a default list saves it automatically. Test edits both ways with one sample task. In manual mode choose Sync now. Switching panels does not move tasks.")],
      ],
    },
    {
      topic: "notes", label: t("笔记与勾选", "Notes & tasks"),
      title: t("哪些文字会出现在任务描述里？", "What appears in a task description?"),
      steps: [
        [t("区分两个目录", "Where notes and tasks come from"), t(
          "「任务笔记目录」存放新建的整篇任务笔记。「复选框扫描范围」从普通笔记里读取待办行。建议分开设置，例如把任务笔记放在 KotaraCal，只扫描日记文件夹。更改目录不会移动已有笔记。",
          "Task notes folder is where new task notes are created. Checkbox scan scope reads tasks from individual lines in ordinary notes. For example, store task notes in KotaraCal and scan only your journal folder. Changing folders keeps existing notes in place.")],
        [t("已关联的任务笔记", "Linked notes"), t(
          "在「新任务笔记的描述来源」为新笔记选模式。已有笔记可从任务详情的「正文同步」逐篇调整。两种模式都会同步任务标题、日期等字段。",
          "Set Description source for new notes in settings. For an existing note, use Note sync in task details. Both modes also sync task fields such as title and date.")],
        [t("任务属性前缀", "Task property prefix"), t(
          "新笔记的属性默认以 k- 开头。在设置里自定义前缀后，旧笔记仍用各自的前缀。需要统一改为 k- 时，在命令面板运行「检查旧版任务笔记前缀」。",
          "New task properties start with k- by default. Changing the prefix in settings preserves existing notes. Run Review older task note prefixes to convert older KotaraCal properties to k-.")],
        [t("原生复选框", "Markdown checkboxes"), t(
          "先在「原生复选框任务」中选好文件或文件夹和已连接的目标清单，点「统计任务」核对范围，再开启双向同步并确认。保留行末的隐藏标识，方便下次识别。",
          "In Native Markdown checkboxes, select a file or folder and a connected list. Use Count tasks to review the scope before enabling and confirming two-way sync. Keep the hidden line markers for future syncs.")],
      ],
    },
    {
      topic: "review", label: t("暂停与恢复", "Controls"),
      title: t("随时调整同步范围", "Stay in control"),
      steps: [
        [t("暂停自动同步", "Pause automatic sync"), t(
          "选「仅手动」即可停止自动同步。管理连接和确认删除仍会立即访问对应服务。DAV 清单也可以在「管理清单」中单独暂停或恢复。",
          "Choose Manual only to stop automatic sync. Connection changes and confirmed deletions still contact the service immediately. Pause or resume individual DAV lists in Manage lists.")],
        [t("断开连接", "Disconnect"), DIDA_ENABLED ? t(
          "可在设置中断开滴答，或在对应 DAV 清单中断开。插件会清除该连接保存的凭据。已有本地笔记和服务器上的任务都会保留。",
          "Disconnect Dida365 in settings or a DAV list in Manage lists. KotaraCal forgets that connection’s credentials. Local notes and tasks already on the server remain.") : t(
          "在「管理清单」中断开对应 DAV 清单后，插件会清除该连接保存的凭据。已有本地笔记和服务器上的任务都会保留。",
          "Disconnect the DAV list in Manage lists to forget its credentials. Existing notes and tasks on the server are kept.")],
        [t("处理冲突", "Review conflicts"), t(
          "两端改了同一处内容时，到「待处理」比较版本后选择。批量更改前的恢复副本在插件目录的 backups 文件夹中，可能含整篇笔记，请仅作私人备份。",
          "When both sides change the same field, compare versions in Review. The backups folder in the plugin directory holds local recovery copies for batch changes. They can include whole notes, so keep them private.")],
      ],
    },
  ];
}

function control(parent: HTMLElement, label: string, action: () => void) {
  const button = parent.createEl("button", { type: "button", text: label });
  button.onclick = action;
  return button;
}

// Examples use fixed text. The guide never reads a vault, connects an account
// or changes a real checkbox, note mode, or consent decision.
function example(parent: HTMLElement, prefix: string) {
  const contentKey = prefix + "content";
  const box = parent.createDiv("kc-guide-example");
  box.createEl("small", { text: t("试一试 · 仅演示，不改变设置", "Try it · Example only, no setting changes") });
  const choices = box.createDiv("kc-guide-nav");
  const summary = t("带上纸质书", "Bring a printed copy");
  const body = t("讨论第三章，准备两个问题。", "Discuss chapter three and prepare two questions.");
  const show = (useBody: boolean) => {
    bodyButton.setAttribute("aria-pressed", String(useBody));
    propertyButton.setAttribute("aria-pressed", String(!useBody));
    property.hidden = useBody;
    output.textContent = useBody
      ? t("任务描述会同步完整正文", "The full body syncs to the task") + " · " + body
      : t(`只用 ${contentKey} 作为描述，正文留在本地`, `Only ${contentKey} syncs as the description. The body stays local`) + " · " + summary;
  };
  const bodyButton = control(choices, t("正文模式", "Note body"), () => show(true));
  const propertyButton = control(choices, t("属性模式", "Property"), () => show(false));
  const property = box.createDiv({ text: contentKey + " · " + summary });
  box.createDiv({ text: t("笔记正文", "Note body") + " · " + body });
  const output = box.createEl("p", { cls: "kc-guide-output" });
  output.setAttribute("aria-live", "polite");
  show(true);
}

class UsageGuide extends Modal {
  constructor(app: App, private topic: Topic, private prefix: string) { super(app); }

  onOpen() {
    this.setTitle(t("KotaraCal 使用教程", "KotaraCal user guide"));
    const root = this.contentEl.createDiv("kc-guide");
    const all = pages();
    const nav = root.createDiv("kc-guide-nav");
    nav.setAttribute("role", "group");
    nav.setAttribute("aria-label", t("教程章节", "Guide sections"));
    const body = root.createDiv("kc-guide-page");
    const rights = root.createEl("details", { cls: "kc-guide-rights" });
    rights.createEl("summary", { text: t("关于 KotaraCal 与权利反馈", "About KotaraCal and rights reports") });
    rights.createEl("p", { text: DIDA_ENABLED ? t(
      "KotaraCal 是独立开发的第三方插件，与 Obsidian 和滴答清单官方均无隶属或合作关系。产品名称仅用于说明兼容性。",
      "KotaraCal is an independent third-party plugin, unaffiliated with Obsidian and Dida365. Product names identify compatible services.") : t(
      "KotaraCal 是独立开发的第三方插件，未获 Obsidian 官方背书。产品名称仅用于说明兼容性。",
      "KotaraCal is an independent third-party plugin. Product names identify compatible services. Obsidian does not endorse this project.") });
    rights.createEl("p", { text: t(
      "如发现疑似侵权内容，请在发布本版本的 GitHub 或 Gitee 仓库 Issues 中说明版本和具体位置，或使用发布平台的投诉渠道。请勿公开证件、授权书、口令或笔记。维护者会核查并及时更正、替换、删除或下架确认侵权的内容。",
      "Report concerns in the Issues section of the GitHub or Gitee repository for this release, or use the platform’s reporting process. Give the version and location. Keep personal documents, credentials and notes private. The maintainer will review reports and promptly correct, replace, remove or withdraw infringing material.") });
    const footer = root.createDiv("dida-controls");
    const current = footer.createSpan({ cls: "dida-help" });
    const close = control(footer, t("关闭教程", "Close guide"), () => this.close());
    const next = control(footer, t("下一步", "Next"), () => draw(all.findIndex(p => p.topic === this.topic) + 1));
    const tabs = all.map((page, i) => control(nav, page.label, () => draw(i)));
    const draw = (index: number) => {
      const page = all[index];
      if (!page) return;
      this.topic = page.topic;
      tabs.forEach((button, i) => button.setAttribute("aria-pressed", String(index === i)));
      body.empty();
      body.createEl("h3", { text: page.title });
      const steps = body.createEl("ol");
      for (const [i, [label, text]] of page.steps.entries()) {
        const step = steps.createEl("li");
        step.createEl("strong", { text: label });
        step.createEl("p", { text });
        if (i === 0 && page.topic === "notes") example(step, this.prefix);
      }
      current.textContent = (index + 1) + " / " + all.length;
      next.hidden = index === all.length - 1;
      close.classList.toggle("mod-cta", next.hidden);
      next.classList.add("mod-cta");
      if (next.hidden && next.ownerDocument.activeElement === next) close.focus();
      this.contentEl.scrollTop = 0;
    };
    draw(all.findIndex(p => p.topic === this.topic));
  }

  onClose() { this.contentEl.empty(); }
}

export function openGuide(app: App, topic: Topic = "calendar", prefix = DEFAULT_NOTE_PREFIX) {
  new UsageGuide(app, topic, prefix).open();
}

export function guideButton(parent: HTMLElement, app: App, topic: Topic = "calendar", prefix = DEFAULT_NOTE_PREFIX) {
  const button = control(parent, t("使用教程", "User guide"), () => openGuide(app, topic, prefix));
  button.setAttribute("aria-haspopup", "dialog");
  button.classList.add("kc-guide-button");
  return button;
}
