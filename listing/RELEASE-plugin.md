# KotaraCal 0.10.0 · 支持滴答清单双向同步 / Two-way sync with Dida365

## Release notes

### KotaraCal 0.10.0 · Obsidian 插件

本次新增**中国版滴答清单双向同步**。你可以在 Obsidian 月历里拖动任务改期，也可以在滴答清单里勾选完成。同步后，两端都会显示最新进度。KotaraCal 仍可独立离线使用，无需账号，也可继续使用 CalDAV 或 WebDAV。

- **连接滴答清单**　打开「设置 → KotaraCal → 双向同步方式」，选择「滴答清单」并填入个人 API 口令。插件直连滴答清单，口令保存在 Obsidian 密钥库中。
- **保护编辑中的笔记**　笔记有未保存的修改时，插件会暂缓写入。停用插件后，迟到的同步响应不会覆盖本地缓存。

> **首次同步前请核对范围。** 插件会同步滴答收集箱和账号可访问的所有未关闭任务清单。本地清单和 DAV 清单不会上传到滴答。对于已连接的清单，插件新建的任务笔记默认将完整正文同步为任务描述。若只想分享摘要，请改用 `kotaracal-content` 属性模式。

**安装与试用**　需要 Obsidian 1.11.4 或更高版本。下载 `kotaracal-0.10.0.zip`，解压到笔记库的 `.obsidian/plugins/`，重启后在社区插件中启用 KotaraCal。也可以下载 `preview.html`，用虚构任务离线体验日历。

[中文教程](https://github.com/little-by/obsidian-kotaracal/blob/0.10.0/README.zh-CN.md) · [隐私说明](https://github.com/little-by/obsidian-kotaracal/blob/0.10.0/PRIVACY.zh-CN.md)

### KotaraCal 0.10.0 · Obsidian plugin

This release adds **two-way sync with Dida365 (China)**. Reschedule a task on the Obsidian calendar or mark it complete in Dida365. Both apps reflect the change after syncing. You can still work offline without an account or use CalDAV or WebDAV.

- **Connect Dida365** under **Settings → KotaraCal → Two-way sync method**. The plugin connects directly to Dida365 and stores your personal API token in Obsidian’s secret storage.
- **Protect work in progress.** KotaraCal defers writes to notes with unsaved edits. Disabling the plugin prevents late sync responses from overwriting the local cache.

> **Review the scope before syncing.** The plugin syncs your Dida365 Inbox and all accessible active task lists. Local and DAV lists stay separate. On connected lists, new notes created by the plugin sync their full body as the task description by default. Choose property mode to share only the summary in `kotaracal-content`.

**Install or preview**　Extract `kotaracal-0.10.0.zip` into your vault’s `.obsidian/plugins/` folder. Restart Obsidian 1.11.4 or later and enable KotaraCal under Community plugins. Open `preview.html` to try the calendar offline with sample tasks.

[User guide](https://github.com/little-by/obsidian-kotaracal/blob/0.10.0/README.md) · [Privacy](https://github.com/little-by/obsidian-kotaracal/blob/0.10.0/PRIVACY.md)

---

欢迎在 [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues) 或 [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) 提问或分享建议。请勿公开口令或私人笔记。

Questions and suggestions are welcome. Please leave credentials and private notes out of reports.

KotaraCal 独立开发，与 Obsidian 和滴答清单官方均无隶属关系。

KotaraCal is independent and unaffiliated with Obsidian or Dida365.
