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
          "双击月历或周历的空白处，输入「周五读书会」。先选「本地收件箱」试用。连接同步服务不会自动上传已有的本地任务。",
          "Double-click an empty space in Month or Week. Try adding “Friday book club” to Local inbox. Connecting a service does not automatically upload existing local tasks.")],
        [t("核对新任务去向", "Check the destination"), t(
          "看日历上的「新建到」和同步状态。只勾选一个清单时，双击新建的任务会放进该清单。多选或全选时使用当前同步方式的默认清单。保存前可以改选。",
          "Check New in and the sync status in the calendar. Filter to one list to create tasks there by double-clicking. With all or several lists selected, new tasks use the default list for the current sync method. You can switch lists before saving.")],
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
          "「设置 → KotaraCal → 连接与同步 → 双向同步方式」默认选中「本地使用」，无需账号。选回它会停止所有任务的自动和手动同步。选择服务后，只有该服务中设为「同步」的清单会同步。想自行控制首次同步时间，连接前先将自动同步间隔设为「仅手动」。",
          "Settings → KotaraCal → Connections and sync → Two-way sync method defaults to Local use. No account is needed. Switching back to Local use stops both automatic and manual task sync. Once you choose a service, only lists set to Sync on that service sync. To control the first sync, set Automatic sync interval to Manual only before connecting.")],
        [t("切换服务", "Switch services"), t(
          "切换时会提示普通新任务的默认去向和复选框同步状态。插件保留连接和各清单的同步设置，不会移动已有任务。切回原服务后，按原范围和自动或手动设置恢复同步，已暂停的清单仍会暂停。",
          "Switching shows the default for new calendar tasks and the checkbox sync status. Your connections, per-list settings and existing tasks stay the same. Switching back restores the previous sync scope and follows your automatic or manual settings. Paused lists stay paused.")],
        DIDA_ENABLED ? [t("滴答清单", "Dida365"), t(
          "在滴答网页版「设置 → 账户与安全」创建个人 API 口令，在插件中选择「滴答清单」，粘贴口令，点「验证并连接」。每个库固定使用同一账号。首次连接默认全选，可勾选「下一步匹配本地清单」核对已有本地任务的去向。",
          "Create a personal API token under Account & security in the Dida365 web app. Select Dida365 in the plugin, paste the token and choose Verify and connect. Use one account per vault. All lists sync by default. Choose Match local lists next to review destinations for existing local tasks.")]
          : [t("连接手机", "Connect your phone"), t(
            "在安卓端与这里选择同一 WebDAV 专用目录。在这个清单中新建测试任务，然后在两端同步。清单显示名称可以不同。",
            "Connect the Android app and this plugin to the same dedicated WebDAV folder. Add a test task to that list and sync both devices. The list names can differ.")],
        [t("CalDAV 或 WebDAV", "CalDAV or WebDAV"), t(
          "选 CalDAV 时填支持 VTODO 的任务日历地址，选 WebDAV 时填专用文件夹地址。输入用户名和应用专用密码，点「只读测试」，核对服务器和数量后再启用。",
          "Choose CalDAV and enter the URL of a VTODO calendar, or choose WebDAV and enter the URL of a dedicated folder. Enter a username and app password. Test read access, then check the server and count before enabling.")],
        [t("每种方式单独记住默认清单", "A default list for each method"), t(
          "「本地使用」初始为「本地收件箱」。每个同步服务首次有可同步清单时会询问一次。可选择同步清单，也可以让新任务默认只存本地。之后可在「常规 → 默认清单」更改当前方式的选择。",
          "Local use starts with Local inbox. Each service asks once when a list first becomes available to sync. Pick a synced list or keep new tasks local by default. Under General → Default list, you can change the choice for the current method.") + (DIDA_ENABLED ? t(
          "选中滴答清单且收集箱已开启同步时，插件会优先推荐它。首次启用滴答时还可隐藏空的本地收件箱。",
          " When Dida365 is selected, KotaraCal suggests its Inbox if it syncs. When you first enable Dida365, you can also hide an empty local inbox.") : "")],
        [t("切回时的默认清单", "When you switch back"), t(
          "只要上次选择的清单还在，切回时就会恢复该选择。若清单已暂停同步或断开连接，插件会提示暂不同步。若清单已失效，插件不会自动改用其他云端清单。",
          "Switching back restores your previous list if it still exists. If the list is paused or disconnected, you’ll see that it isn’t syncing. If it’s gone, the plugin won’t automatically choose another cloud list.")],
        ...(DIDA_ENABLED ? [
          [t("管理每份清单", "Manage individual lists"), t(
            "在「清单管理」右侧选「同步」可双向更新当前服务的任务。若下拉框不可用，先在「双向同步方式」选中对应服务。选「暂停同步」会保留两端任务，暂时不传送修改。滴答清单另有「仅本地（云端删除）」，再次确认后会删除核对过的云端任务。",
            "In Manage lists, choose Sync on the right to exchange changes with the selected service. If the dropdown is disabled, select the list’s service under Two-way sync method first. Pause sync keeps tasks on both sides and stops exchanging changes. Dida365 also offers Local only (delete cloud tasks), which deletes verified cloud tasks after a separate confirmation.")],
          [t("本地清单", "Local lists"), t(
            "本地清单选「仅本地」时不会上传任务。选中滴答清单后，将本地清单改为「同步」，再确认在滴答新建同名清单或合并到已有清单。日常点「立即同步」不会自动迁移本地任务。",
            "Local lists set to Local only stay on this device. Select Dida365, then choose Sync to create a matching Dida365 list or merge into an existing list after confirmation. Sync now leaves local lists in place.")],
          [t("合并清单", "Merge lists"), t(
            "左侧勾选只用于合并。表头全选框旁的「合并」按钮会显示已选清单数。点它选择目标，默认选第一份可用的滴答同步清单。即使勾选了目标清单，它也会保留。核对任务数、目标和共享权限再确认。仅立即同步涉及的滴答清单。共享成员可能看到描述和正文模式下的完整笔记。",
            "The left checkboxes select lists for merging only. The Merge button beside the select-all checkbox shows the number selected. Click it to choose a destination. The first eligible Dida365 list is the default. The destination stays in place even if checked. Review task counts, destination and permissions before confirming. Only the Dida365 lists involved sync immediately. Shared list members may see descriptions, including full notes in body mode.")],
          [t("哪些任务会移动", "Which tasks move"), t(
            "本地清单可合并到本地或滴答。已开启同步的滴答清单只能合并到另一份已启用的滴答清单。仅移动本机已同步并核对的任务，保留云端原清单和未下载的历史记录。如有新任务，请先同步再核对。DAV 清单不参与合并。",
            "Local lists can merge into local or Dida365 lists. Enabled Dida365 lists can merge only into other enabled Dida365 lists. Only synced, reviewed tasks move. The source cloud list and undownloaded history stay in place. Sync and review new tasks first. DAV lists are excluded.")],
        ] as [string, string][] : []),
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
          "各服务分别记住开关、目标清单和已确认范围。首次启用每个服务时，在「原生复选框任务」中选好扫描路径和目标清单，点「统计任务」核对后开启并确认。普通任务的默认清单不适用。",
          "Each service remembers its own on/off setting, destination list and approved scope. Under Native Markdown checkboxes, choose a scan path and a destination for the selected service. Use Count tasks to review, then enable sync and confirm. The default for calendar tasks doesn’t apply.")],
        [t("切换复选框同步服务", "Switch checkbox sync services"), t(
          "「本地使用」会暂停扫描和复选框同步。切回时，之前已开启且授权仍有效的同步会恢复。只有新纳入的复选框会进入当前目标清单。保留行末隐藏标识，已有任务不会因切换而迁移或重复上传。",
          "Local use pauses scanning and checkbox sync. Switching back resumes sync if it was on and the approval is still valid. Only newly imported checkboxes go to the current destination. Keep the hidden line markers so switching services won’t move or reupload linked tasks.")],
        [t("何时需要重新确认", "When to review again"), t(
          "各服务共用扫描路径和任务笔记目录。范围或目标清单变化、目标失效后，请核对设置并重新开启。插件不会自行改投其他清单。",
          "All services share the scan path and task notes folder. If the scope or destination changes or the destination becomes unavailable, review the settings and enable sync again. KotaraCal won’t automatically send tasks to another list.")],
      ],
    },
    {
      topic: "review", label: t("暂停与恢复", "Controls"),
      title: t("随时调整同步范围", "Stay in control"),
      steps: [
        [t("暂停自动同步", "Pause automatic sync"), t(
          "离线编辑先保存在本机。自动模式会在启动、网络恢复和 Obsidian 回到前台时检查当前服务的变更。只想手动同步时，将自动同步间隔设为「仅手动」，需要时点「立即同步」。管理连接、确认云端合并或删除仍会立即访问对应服务。",
          "Offline edits stay on your device. Automatic sync checks for changes on the selected service at startup, when the network returns and when Obsidian comes back to the foreground. To sync on demand, set Automatic sync interval to Manual only and choose Sync now when ready. Connection changes and confirmed cloud merges or deletions still contact the service immediately.")],
        ...(DIDA_ENABLED ? [
          [t("只暂停某些清单", "Pause individual lists"), t(
            "在「清单管理」中选「暂停同步」，本地和云端的任务都会保留。改回「同步」后，下次同步该服务时会处理暂停期间的修改。",
            "Choose Pause sync in Manage lists to keep tasks on both sides. Switch back to Sync to include pending edits the next time that service syncs.")],
          [t("仅本地（云端删除）", "Local only (delete cloud tasks)"), t(
            "再次确认后，插件先备份并保留本地任务和笔记，后续修改不再同步。只删除本机已完整保存且与滴答核对一致的云端任务。滴答清单、未下载的历史任务和含未核实子任务的父任务会保留。删除会影响其他设备和共享成员。",
            "After you confirm, the plugin backs up and keeps local tasks and notes. Future edits stop syncing. Only cloud tasks with complete, matching copies on this device are deleted. Dida365 keeps the list, undownloaded history and parents of unverified subtasks. Deletions affect other devices and shared list members.")],
          [t("中断与重新导入", "Interruptions and reimporting"), t(
            "遇到冲突或中断时，插件会停止删除，不会自动重试。请到滴答核对剩余任务。若想同步剩余或新增任务，在「滴答清单 · 不再同步」这行点「重新导入…」并确认。本地副本会保留，可能出现重复任务。",
            "A conflict or interruption stops deletion. The plugin won’t retry automatically. Check Dida365 for remaining tasks. To sync remaining or new tasks, choose Import again… on the row marked Dida365 · No longer syncing and confirm. Your local copy stays in place, so tasks may appear twice.")],
        ] as [string, string][] : []),
        [t("断开连接", "Disconnect"), DIDA_ENABLED ? t(
          "断开滴答会清除保存的口令，保留默认清单、任务和笔记。重连原账号并将相应清单设为「同步」后，待提交的改动会恢复同步。可在 DAV 设置的「管理清单」中断开单个 DAV 清单。",
          "Disconnecting Dida365 clears the token and keeps your default list, tasks and notes. Pending edits sync when you reconnect the same account and set those lists to Sync. Disconnect individual DAV lists in Manage lists under DAV settings.") : t(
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
