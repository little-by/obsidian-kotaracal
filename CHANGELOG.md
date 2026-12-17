# KotaraCal · 版本说明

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
