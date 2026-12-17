## Android 0.3.0 · 测试版 / Test build

`KotaraCal-0.3.0-debug.apk` 适用于 Android 8.0 及以上。这是独立应用的调试签名测试包，可离线运行，无需安装 Obsidian。

- **新增滴答清单和 CalDAV 同步**，继续支持 WebDAV。每份手机清单可独立选择连接方式。
- **连续月历**支持上下滚动，任务直接显示在日期格内，点任务条即可编辑。
- **连接滴答清单**时，建议从一份空清单开始。点「连接 → 滴答清单」，输入个人 API 口令，再点「读取清单」，选择已有清单或收集箱。每次手动同步仅处理这份清单的未完成任务和近 90 天的完成记录。

> 请先备份并用专用清单试用。确认同步会上传本机清单中的已有任务并提交待删除项。重复任务的完成状态请在滴答中修改。本测试包尚未完成真机及真实滴答账号验证。

The standalone, debug-signed APK runs on Android 8.0 or later and works offline without Obsidian. It adds Dida365 and CalDAV alongside WebDAV, plus a continuously scrolling month view with tappable task bars.

For Dida365, start with an empty phone list. Choose **Connect → Dida365**, enter your token, tap **Load lists** and select an existing list or Inbox. Each manual sync covers that list’s open tasks and the past 90 days of completions.

> Back up first and use a dedicated test list. Confirming sync uploads existing tasks and applies pending deletions. Manage recurring task completion in Dida365. Testing on physical devices and with a live Dida365 account is still pending.

[Android 指南 / Guide](https://github.com/little-by/obsidian-kotaracal/tree/main/android)
