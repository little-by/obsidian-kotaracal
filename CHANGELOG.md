# KotaraCal

## 0.8.1

- 采用日出与翻页图标。侧栏和标签页使用单色版本，离线预览与 Android 0.1.1 使用彩色版本。同步和数据格式保持不变。
- Introduced a sunrise and turning page. The ribbon and tab strip use a monochrome mark. The offline preview and Android 0.1.1 share the color icon. Sync and storage formats are unchanged.

## 0.8.0

- 默认构建提供本地清单、CalDAV 和 WebDAV。旧账号入口和后台同步均已停用，旧数据保留，默认安装包不含原服务的网络实现。插件 ID 保持不变，升级前请备份笔记库。
- 新增独立的 KotaraCal Android 客户端。两端可通过同一个 WebDAV 专用目录交换任务。移动端源码和测试包单独提供。
- The default build offers local lists, CalDAV and WebDAV. The previous account integration and its background sync are disabled. Its data is retained and the default plugin omits its network client. Back up the vault before upgrading. The plugin ID is unchanged.
- A separately distributed Android app exchanges tasks with the plugin through a dedicated WebDAV collection.

## 0.7.2

- 在使用教程和离线演示中加入可展开的[权利反馈与侵权处理](DISCLAIMER.md#权利反馈与侵权处理)说明。补充反馈渠道、隐私提示，以及核实后更正、删除或下架的流程。同步设置和权限保持不变。
- Added a collapsible [rights reporting and takedown notice](DISCLAIMER.md#rights-reports-and-takedowns) to the guide and offline demo. It explains where to send reports, what to keep private and how the maintainer handles confirmed issues. Sync settings and permissions are unchanged.

## 0.7.1

- 首次确认同步时，分别说明正文和复选框的范围、同步方向与生效时间。滴答正文确认框显示当前使用正文模式的关联笔记数量。取消时保留原设置或暂停本次同步。
- 在设置、同步确认框和命令面板中打开中英文使用教程。用离线示例比较正文模式与属性模式，无需提交任何数据。

- Sync reviews explain which notes and checkboxes are included, where changes go and when sync begins. The Dida365 review counts linked notes in body mode. Canceling keeps existing settings or pauses the current sync.
- Open the bilingual user guide from settings, sync reviews or the command palette. Try note body and property sync on a local example without sharing any data.

## 0.7.0

- 在「设置 → 双向同步方式」配置滴答清单、CalDAV 或 WebDAV。可同时连接多个清单，沿用原有日历界面。已有任务不会自动迁移到其他服务。
- CalDAV 支持 VTODO，WebDAV 在专用目录中为每条任务保存一个 JSON 文件。任务笔记、父子关系和指定范围的原生复选框均可同步。服务器需要支持条件写入和强 ETag。
- 新连接先只读测试，再逐清单确认同步范围。可单独暂停、断开或重连。跨来源移动暂不开放。

- Configure Dida365, CalDAV and WebDAV under Settings → Two-way sync method. Lists can coexist in the same calendar. Existing tasks stay with their original service.
- Sync VTODO tasks on CalDAV or one JSON file per task in a dedicated WebDAV folder. Task notes, subtask links and selected Markdown checkboxes work with both. Servers must support conditional writes and strong ETags.
- Test read access and review data sharing before enabling each list. Pause, disconnect or reconnect lists independently. Moving tasks between services is disabled.

## 0.6.1

项目更名为 **KotaraCal**。插件 ID、设置、快捷键及笔记关联保持不变。新备份使用 `kotaracal` 前缀，旧备份仍会参与去重和保留数量计算。

The plugin is now **KotaraCal**. The plugin ID, settings, hotkeys and note links stay the same. New snapshots use the `kotaracal` prefix. Existing snapshots still count toward retention and duplicate checks.

## 0.6.0

### 简体中文

- 采用独立图标。插件 ID 仍为 `dida-calendar`，可保留原有目录、`data.json`、笔记关联和快捷键。
- 首次上传笔记正文前需要确认，已有连接升级后也需确认。同步时取消会暂停本次会话的自动重试，可手动点击「同步」或再次保存设置。
- 开启原生复选框同步时，先核对来源、目标清单、任务总数及预计新增量。重新连接或变更范围和清单时再次确认。
- 批量变更与删除前可生成本地恢复快照，每类操作最多保留五份。快照可能包含整篇私人笔记，无法撤销已完成的云端删除。
- 增加[隐私说明](PRIVACY.zh-CN.md)、[免责声明](DISCLAIMER.md)和[第三方声明](THIRD_PARTY_NOTICES.md)。日历可离线使用。联网同步仅供个人自用或测试，公开分发的授权方式仍待滴答清单确认。

### English

- Added a custom icon. The plugin ID remains `dida-calendar`. Keep the existing folder and `data.json` to preserve settings, note links and hotkeys.
- Review the first note body upload, including after an upgrade. Canceling during sync pauses automatic retries for this session until you select **Sync** or save settings again.
- Review the checkbox source, destination, task count and estimated new uploads before enabling sync. Reconfirm after reconnecting or changing the scope or list.
- Local recovery snapshots before bulk changes and deletions retain up to five copies per operation type. They may contain complete private notes and cannot undo completed cloud deletions.
- Added [privacy information](PRIVACY.md), a [disclaimer](DISCLAIMER.md) and [third-party notices](THIRD_PARTY_NOTICES.md). The calendar works offline. Sync is for personal use or testing while the authorization method for public distribution awaits clarification from Dida365.

## 0.5.0

### 简体中文

- 保留插件 ID `dida-calendar`。升级时只替换 `main.js`、`manifest.json` 和 `styles.css`，保留原目录和 `data.json`。
- 日历、快捷编辑、设置、命令、同步提示和冲突处理支持简体中文和英文。默认跟随 Obsidian，手动选择后请保存设置并重新加载插件。
- 可下载 `preview.html` 在浏览器中用虚构任务体验两种语言。刷新或切换语言会重置示例。
- 适用于中国版滴答清单。新任务笔记默认同步正文，普通 Markdown 复选框同步默认关闭。请先在私人清单验证同步范围。

### English

- Keep the existing `dida-calendar` folder and `data.json` when upgrading. Replace only `main.js`, `manifest.json` and `styles.css`.
- Choose English or Simplified Chinese for the calendar, quick edits, settings, commands and sync dialogs. The default follows Obsidian. Save and reload the plugin after changing the language.
- Open `preview.html` offline to try both languages with sample tasks. Reloading or switching languages resets the demo.
- This version supported Dida365 in China and used the full body of new task notes by default. Markdown checkbox sync was opt-in.
