# KotaraCal · 版本说明

## Obsidian 0.10.0 · 未发布 · Unreleased

### 简体中文

- **支持滴答清单双向同步**　在「设置 → KotaraCal → 双向同步方式」选择「滴答清单」，填入自己的个人 API 口令。插件通过中国版滴答清单 Open API 直接同步清单和任务，口令保存在 Obsidian 密钥库中。
- **按清单选择同步范围**　本地清单仍可离线使用。连接滴答清单不会把本地、CalDAV 或 WebDAV 清单的任务转发到滴答。同步关联笔记正文或指定范围的复选框前，请核对插件显示的上传范围。

KotaraCal 是独立项目，与滴答清单官方无隶属关系。本次接入仅适用于 Obsidian 插件。详见[使用说明](README.zh-CN.md)和[隐私说明](PRIVACY.zh-CN.md)。

### English

- **Optional two-way sync with Dida365.** Choose **Settings → KotaraCal → Two-way sync method → Dida365** and enter your personal API token. The plugin connects directly to the Dida365 Open API in China and stores the token in Obsidian’s secret storage.
- **Choose what to share.** Local lists still work offline. Connecting Dida365 keeps local, CalDAV and WebDAV tasks separate. Review the upload scope before syncing linked note bodies or selected Markdown checkboxes.

KotaraCal is an independent project with no affiliation to Dida365. The integration is available in the Obsidian plugin only. See the [user guide](README.md) and [privacy notice](PRIVACY.md).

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
