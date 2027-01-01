# KotaraCal · 版本说明

## Obsidian 0.12.0 · Android 0.4.0 · 2027-01-02

### 简体中文

本次从插件 0.11.0 和 Android 0.3.3 升级。

- **CCF 投稿日历**　收录 A、B、C 类 386 个会议和 291 种期刊。可按等级、领域和类型筛选，查看征稿来源、审稿资料与历史日期。默认关闭，在「视图与快捷键」中开启。
- **关注截稿**　勾选刊会只控制显示。确认关注某一轮后，插件才会把它加入独立的 CCF 清单。可选每周从 CCFDDL 更新会议，确认同届同轮改期后更新原任务。取消关注会保留任务。
- **清单与同步**　一次启用一种同步方式。各方式分别记住默认清单和复选框同步目标。日历可多选清单并显示新任务去向。清单管理支持逐项暂停、恢复、迁移和批量合并。
- **数据保护**　临时停用请选「暂停同步」，两端数据都会保留。「仅本地（云端删除）」须再次确认，只处理本机已保存并核对的滴答任务，保留清单和未下载的历史。请先备份。冲突处理也可选择同时移除本地记录和笔记。
- **日历与安卓**　统一日期导航、筛选和同步按钮。开关支持点按和横滑。Android 新增「显示已完成」，月历、周历、当天清单和 +N 计数随之变化。手机可手动同步同一份云端 CCF 清单，改期检查由插件负责。

**升级提示**　若之前同时启用了多种服务，升级后将先使用本地模式。请在「连接与同步」选择要恢复的服务。手动安装请备份后只替换 `main.js`、`manifest.json` 和 `styles.css`，保留 `data.json`。

### English

Changes since plugin 0.11.0 and Android 0.3.3.

- **CCF submission calendar** covers 386 conferences and 291 journals across ranks A, B and C. Filter by rank, field or type and check sources, review information and past deadlines. Enable it under **Views and hotkeys**.
- **Follow deadlines** to create tasks in a separate CCF list. Selecting venues only changes visibility. Optional weekly CCFDDL refreshes can reschedule the same task for a confirmed change to that edition and round. Unfollowing keeps the task.
- **Lists and sync** now use one active service at a time. Each method remembers its default list and checkbox destination. Filter multiple lists, see where new tasks go, pause or resume a list, transfer local tasks and merge selected lists.
- **Data protection** lets you pause sync and keep both copies. **Local only (delete cloud tasks)** requires confirmation and checks locally saved Dida365 tasks individually. The cloud list and undownloaded history remain. Back up first. Conflict review can also remove a local record together with its note.
- **Calendar and Android** share updated controls and swipe switches. Android’s **Show completed** filter updates the month, week, day list and overflow counts. Manually sync the same cloud CCF list on your phone. The plugin checks for schedule changes.

**Upgrade** · If multiple services were active, select one in **Connections and sync** to resume. Manual installs should replace only `main.js`, `manifest.json` and `styles.css`. Back up first and keep `data.json`.

**Android 0.4.0 仅供测试 / Test APK only** · Android 8+，调试签名，尚未完成真机及真实账号验证。请用测试清单试用。Debug signed. Physical-device and live-account testing are pending. Use a test list.

[安装与使用](https://github.com/little-by/obsidian-kotaracal/blob/0.12.0/README.zh-CN.md) · [User guide](https://github.com/little-by/obsidian-kotaracal/blob/0.12.0/README.md) · [权利反馈 / Rights reports](https://github.com/little-by/obsidian-kotaracal/blob/0.12.0/DISCLAIMER.md)

## Obsidian 0.11.0 · 2026-12-19

**从 0.10.0 升级**　先备份笔记库和插件数据。手动更新时，停用插件，只替换 `main.js`、`manifest.json` 和 `styles.css`，保留 `data.json`。依赖旧属性名的模板和查询可继续使用，转换前缀后需手动调整。

**Upgrading from 0.10.0** — Back up your vault and plugin data. For a manual update, disable the plugin and replace only `main.js`, `manifest.json` and `styles.css`. Keep `data.json`. If you choose to convert note prefixes, update any queries or templates that reference the old names.

### 简体中文

- **任务笔记**　新笔记默认使用 `k-`，可在设置里自定义。旧笔记保留各自的前缀。识别到从 0.10.0 直接升级并找到可转换的笔记时，插件会询问一次。也可执行「检查旧版任务笔记前缀」命令。
- **移动端白板**　在白板右侧工具栏点日历按钮，打开或切回 KotaraCal。
- **快捷键**　默认按 Alt+K 打开日历，保留已有自定义快捷键。
- **银灰主题**　移至主题列表末尾。日期格换成白底，移除方格底纹与渐变，用蓝色圆标突出今天。
- **设置**　常规选项逐项自动保存，错误显示在对应设置旁。原生任务缺少目标清单时仍可更改其他选项。连接账号和扩大同步范围仍需确认。
- **检查遗留笔记**　可筛选、勾选多篇笔记，统一跳过、归档或移到回收站。弹窗解释每种操作，未处理的笔记会显示原因。

### English

- **Task notes** now use `k-` by default and support a custom prefix. Existing notes keep their own property names. When a direct upgrade from 0.10.0 is detected, KotaraCal offers to convert eligible notes once. You can also run **Review older task note prefixes**.
- **Mobile Canvas** has a calendar shortcut in its right toolbar.
- **Alt+K** opens the calendar by default. Existing custom shortcuts take priority.
- **Silver** now appears last in the theme picker. A blue date marker highlights today on a white calendar with no grid texture or gradients.
- **Settings** save individually and show errors beside the relevant field. A missing checkbox destination no longer blocks unrelated edits. Connecting accounts and expanding sync still require confirmation.
- **Review unmatched notes** now lets you filter and select multiple notes to skip, archive or move to trash. The dialog explains each action and shows why a file could not be processed.

## Android 0.3.3 · 测试版 / Test build · 2026-12-19

相对上次随插件发布的 Android 0.3.0，以下是手机端的主要变化。APK 使用调试签名，需要 Android 8 或更高版本，尚未完成真机和真实账号验证。请先备份重要数据，用测试清单试用。

These changes cover Android 0.3.0 through 0.3.3. The debug-signed APK requires Android 8 or later. Physical-device and live-account testing are still pending. Back up important data and try a test list first.

### 简体中文

- **月历与周历**　「连续滚动」移到月历内，保留原来的浏览偏好。关闭时左右滑动翻月，每格按可用高度显示任务条。开启后上下滑动跨月浏览。周历仍在日期下方列出当天任务。
- **统一行高**　翻页和连续滚动共用行高计算。跨月滑动时行高保持稳定，停下后按当月周数调整，顶部可见周保持原位。
- **当天安排**　两种月历都可以点任务条直接编辑。点日期、格内空白处或 `+N` 打开当天清单，查看全部任务、勾选或新增。
- **外观和设置**　新增银灰主题。语言和外观逐项自动保存，失败时恢复原值并就近提示。「管理清单」可直接打开清单列表。手机端仍须手动发起并确认每次同步。

### English

- **Month and Week** retain your previous viewing preference. In Month, turn **Continuous scroll** off to page horizontally through months. The number of task bars adapts to the available height. Turn it on to scroll vertically across months. Week still lists the selected day’s tasks below the dates.
- **Consistent row heights** across both month layouts. While scrolling, rows stay the same height. Once scrolling stops, the calendar adjusts to the new month’s week count while keeping the top week in place.
- **Day details** work the same in both month layouts. Tap a task bar to edit it, or tap a date, empty space in a cell or `+N` to review, complete or add tasks for that day.
- **Appearance** adds Silver at the end of the theme list. Existing preferences stay in place.
- **Settings** save language and appearance individually. A failed save restores the previous selection and shows a message beside it. Manage lists opens the list view. Each sync still requires manual confirmation.

## Obsidian 0.10.0 · 2026-12-17

### 简体中文

- **支持滴答清单双向同步**　在「设置 → KotaraCal → 双向同步方式」选择「滴答清单」，填入自己的个人 API 口令。插件通过中国版滴答清单 Open API 直接同步清单和任务，口令保存在 Obsidian 密钥库中。
- **核对同步范围**　插件同步滴答收集箱和账号可访问的所有未关闭任务清单。本地清单、CalDAV 和 WebDAV 任务不会转发到滴答。同步关联笔记正文或指定范围的复选框前，请核对插件显示的上传范围。
- **保护编辑中的笔记**　同步遇到尚未保存的编辑会暂缓写入。停用插件后，仍在等待网络响应的同步会停止后续处理。

KotaraCal 是独立项目，与滴答清单官方无隶属关系。详见[使用说明](README.zh-CN.md)和[隐私说明](PRIVACY.zh-CN.md)。

### English

- **Optional two-way sync with Dida365.** Choose **Settings → KotaraCal → Two-way sync method → Dida365** and enter your personal API token. The plugin connects directly to the Dida365 Open API in China and stores the token in Obsidian’s secret storage.
- **Review the sync scope.** The plugin syncs your Dida365 Inbox and all accessible active task lists. Local, CalDAV and WebDAV tasks stay separate. Review the upload scope before syncing linked note bodies or selected Markdown checkboxes.
- **Protect work in progress.** Pending edits in an open note defer sync writes. Disabling the plugin stops further processing of pending sync responses.

KotaraCal is an independent project with no affiliation to Dida365. See the [user guide](README.md) and [privacy notice](PRIVACY.md).

## Android 0.3.0 · 测试版 / Test build · 2026-12-17

### 简体中文

- **滴答清单手动双向同步**　在手机「清单」中新建空清单，点「连接 → 滴答清单」。输入个人 API 口令，点「读取清单」，选择一个已有清单或收集箱。确认后同步所选清单的未完成任务和近 90 天的完成记录。首次同步会上传这份手机清单的现有任务。
- **两端各自选择同步范围**　手机端每次手动同步一个清单。使用 Obsidian 插件时，插件会同步滴答账号的收集箱和所有可访问的未关闭任务清单。可继续使用独立的 CalDAV、WebDAV 清单和本地清单。
- **任务与日历**　支持普通任务、嵌套子任务和检查项。重复任务的完成状态请在滴答修改。连续月历可上下滚动，点任务条即可编辑。

随插件 0.10.0 附上 [Android 0.3.0 调试签名测试包](https://github.com/little-by/obsidian-kotaracal/releases/download/0.10.0/KotaraCal-0.3.0-debug.apk)。尚未完成真机和真实滴答账号验证，建议先备份，再用专用清单试用。详见[与手机同步](README.zh-CN.md#与手机同步)和[安卓端隐私说明](PRIVACY.zh-CN.md#android-应用)。

### English

- **Manual Dida365 sync.** Create an empty phone list, tap **Connect → Dida365**, enter your personal API token and select **Load lists**. Choose an existing list or Inbox. Confirm to sync open tasks and completions from the past 90 days. The first sync uploads any existing tasks in that phone list.
- **Separate sync scopes.** Android syncs one list at a time. The Obsidian plugin checks your Dida365 Inbox and all accessible active task lists. Local, CalDAV and WebDAV lists remain separate.
- **Tasks and calendar.** Work with ordinary tasks, nested subtasks and checklist items. Change the completion status of recurring tasks in Dida365. Scroll across months and tap a task bar to edit.

The 0.10.0 release includes a [debug-signed Android 0.3.0 test APK](https://github.com/little-by/obsidian-kotaracal/releases/download/0.10.0/KotaraCal-0.3.0-debug.apk). Physical device and live Dida365 account tests are still pending. Back up your data and use a dedicated test list. See [Sync with Android](README.md#sync-with-android) and the [Android privacy notice](PRIVACY.md#android-app).

## Obsidian 0.9.0

### 简体中文

KotaraCal 把任务日历和 Markdown 笔记放在同一个工作区。先打开「本地收件箱」，在月历的空白日期上双击，新建第一条任务。无需注册账号或连接服务器。

- **安排日程**　在月视图、周视图、今日待办和清单之间切换。单击查看详情，拖动改期，双击打开或创建关联笔记。
- **拆分项目**　用嵌套子任务和检查项记录步骤，按需显示父子任务笔记之间的双链。
- **管理笔记**　插件自动填写 `kotaracal-` 任务属性。可选择同步笔记正文，或仅用 `kotaracal-content` 作为描述。也可选择文件或文件夹，将其中的 Markdown 复选框作为任务。
- **连接设备**　按清单连接 CalDAV 任务日历或 WebDAV 专用目录。Android 0.1.1 可通过同一个 WebDAV 目录手动交换任务。连接前请核对同步范围并备份重要笔记。

[安装与使用](README.zh-CN.md) · [隐私说明](PRIVACY.zh-CN.md) · [权利反馈](DISCLAIMER.md#权利反馈与侵权处理)

### English

KotaraCal puts tasks and Markdown notes in one Obsidian workspace. Open **Local inbox** and double-click an empty date in the month view to create a task. You can start without an account or a server.

- **Plan your day.** Switch between month, week, today and list views. Click for details, drag to reschedule or double-click to open or create the linked note.
- **Break down a project.** Add nested subtasks and checklist items. You can also link parent and child notes automatically.
- **Work in Markdown.** The plugin fills in the `kotaracal-` properties. Choose the note body or just `kotaracal-content` as the description. Optionally include Markdown checkboxes from a selected file or folder.
- **Connect devices.** Link individual lists to a CalDAV task calendar or a dedicated WebDAV folder. The separate Android 0.1.1 app can exchange tasks manually through the same WebDAV folder. Check the scope and back up important notes before connecting.

[Installation and user guide](README.md) · [Privacy](PRIVACY.md) · [Rights reports](DISCLAIMER.md#rights-reports-and-takedowns)
