# KotaraCal · Android 0.1.1

[English](#english) · [隐私与权限](#隐私与权限) · [构建与测试](#构建与测试) · [MIT](LICENSE)

![虚构数据的日程、月历和清单预览](preview.png)

这是一个独立的 Android 任务日历。界面在系统 WebView 中加载随应用打包的本地文件，任务存储、提醒、授权确认和 WebDAV 通信由 Java 实现。首次打开是空白清单，无需注册。截图来自浏览器中的同一套页面，使用虚构数据。

## 试用

1. 在 Android 8.0 及以上设备上安装本地测试包 `KotaraCal-0.1.1-debug.apk`，建议保持系统 WebView 更新。安装包使用本机测试签名。请保留测试签名文件以便覆盖升级，避免卸载时丢失本机数据。公开发行请另行管理正式签名和版本号。
2. 在「日程」点右下角的加号。输入任务标题，按需设置日期、时间、优先级、标签、说明和检查项。编辑全天跨日任务时，选最后一个要显示的日期。「接下来」列出未来任务，「无日期」便于收集想法。
3. 点任务行编辑，点左侧方框切换完成状态，点右侧折线箭头新增子任务。「清单」展示嵌套关系。删除父任务会一起移除其子任务。在下次同步前，可从「设置 → 回收站」逐项还原，建议先还原父任务。
4. 在「日历」点日期查看任务。左右滑动或点箭头可切换月份或周。顶部可以搜索标题、说明、清单、标签和检查项。「设置」可切换语言和深浅配色。

## 与电脑交换任务

1. 在支持 HTTPS、Basic 验证和强 ETag 的 WebDAV 服务上新建一个专用空目录。建议先用虚构数据。每个清单使用自己的目录。请勿填写整个网盘或笔记库的根目录。
2. 在 KotaraCal 0.8.1 插件设置中选择 WebDAV，添加该目录对应的清单。**在这个 WebDAV 清单中创建任务**，再执行一次同步。已有的本地清单和其他账号数据不会自动迁入。
3. 手机打开「清单」，新建或选择一个清单，点 WebDAV，填写相同的 HTTPS 目录直链、用户名和应用专用密码。核对任务数和待删除数后点「确认同步」。如果清单里已有本机任务，首次连接也会上传这些任务。完成首次连接后，该清单绑定一个目录和账号。要更换目标请新建清单。
4. 手机修改一条任务并手动同步。电脑端同步后应看到修改。反过来也请测试一次。手机不会在后台定期拉取。清单名称、设备提醒和登录信息不随任务同步。
5. 冲突时在「清单」比较两端内容，选择保留哪个版本，再次同步应用选择。同步删除会影响服务器。手机端回收站仅用于还没同步的本地删除。服务器删除可能导致手机端移除未改动的本地副本，插件端遇到缺失任务会保留内容并提示处理。

两端使用 `kotaracal.task.v1` 文档，每个任务一个 `kotaracal-<UUID>.json` 文件。一个多日全天任务的结束日期在协议中不包含当天，编辑器会自动转换。子任务通过 `parentUid` 关联，正文、标签及检查项随任务传输。单份文档上限为 4 MiB。仅支持符合该格式的 WebDAV 目录。手机端暂不接入 CalDAV，不生成周期任务的下一次实例，已有重复规则会保留。

## 隐私与权限

- 默认保存在应用私有目录，卸载应用、清除存储或丢失设备可能导致数据丢失。没有开发者服务器、广告或使用分析。同步无法代替独立备份。
- 网络权限用于手动连接用户选择的 WebDAV 服务。同步涉及任务标题、正文、日期、时区、状态、优先级、层级、标签、检查项和重复规则。HTTPS 保护传输，服务器持有可读的 JSON 文件，具体访问范围取决于目录权限。应用不读取整座笔记库。
- 用户名、地址和密码由安卓原生窗口处理。勾选记住时使用 Android Keystore 中的密钥与 AES-GCM 加密后存储。可在连接窗口点「忘记凭据」。清除凭据不清除任务或绑定记录。
- 仅在设置设备提醒后申请通知权限。提醒以本机时间计算，未指定时间的全天任务在当天 09:00 提醒。使用非精确闹钟，省电策略可能延迟通知。开机广播用于重建本机提醒。提醒不唤起网络同步。请勿依靠它处理不能延迟的事项。
- `build/preview.html` 是带虚构数据的浏览器预览，修改保存在当前浏览器中。预览不读取安卓数据，也不连接服务器或发送提醒。可在「设置」中重置。

## 作品与权利反馈

移动端采用本项目的 日出与翻页标识、自绘的山丘日景、线条图标和独立编写的页面与同步逻辑，字体使用系统默认字体。没有内嵌第三方任务客户端、品牌素材或其账号服务。开发与测试使用的 SDK、JDK 和测试依赖按各自条款使用。项目自有代码按 [MIT 许可证](LICENSE) 提供。

如发现疑似侵权，请向发布仓库 Issues 或发布平台提供版本、具体位置及原作公开链接。请勿公开证件、凭据或笔记。维护者会核实并及时更正、替换、删除或下架侵权内容。

## 构建与测试

在 Windows PowerShell 7 下使用 JDK 17 或 21、Android SDK Platform 36 和 Build Tools 36.0.0。配置 `JAVA_HOME` 和 `ANDROID_HOME` 后，在本目录运行下列命令。无需 Gradle。构建脚本只使用本地工具。签名文件仅保存在被忽略的 `build/` 内，不能提交或对外分发。

```powershell
./build.ps1
node preview.mjs
./tests/dav.ps1 -DownloadTestJar -Loopback
```

第三条命令首次从 Maven Central 获取校验过的 Android JSON 测试库。它只用于 JVM 测试。可使用 `-JsonJar` 指定已有副本。回环测试只使用临时证书和本机测试 JVM 的信任库。界面测试使用 Node.js 22 和 jsdom 26。在包含插件源码的完整工程根目录运行以下命令，跨端联调还需要相邻的插件源码和上方已编译的 Java 测试。

```powershell
npm ci
node --test android/tests/ui.test.mjs
node --import tsx android/tests/interop.mjs
node android/package.mjs
```

最后一条命令核对 APK 内容、生成独立源码包和校验文件，依赖完整工程的 `fflate`。若仅下载安卓源码，构建 APK 不依赖父工程，跨端联调和源码打包两个命令需要在完整工程内执行。

## English

KotaraCal is an independent, offline-first Android task calendar for Android 8 or newer with an up-to-date System WebView. The app bundles its own interface and uses Java for local storage, reminders, credential handling and WebDAV. Choose English in Settings. The separate browser preview contains fictional examples. The actual app starts empty.

Use **Agenda** to add tasks, checklists and reminders. Select a day in **Calendar** and swipe between weeks or months. **Lists** shows nested tasks. Deleting a parent includes its descendants. Restore pending local deletions in Settings → Trash before syncing.

For interoperability with the desktop plugin, create a dedicated HTTPS WebDAV folder with strong ETags and Basic authentication. Connect one WebDAV list to that folder in the plugin and create a sample task there. On Android, select a list, enter the same folder, user and app password, check the scope and confirm. Sync on both devices after changes. The first sync uploads existing tasks in the selected list. Review conflicts before syncing again. Use a new list for a different account or folder. The phone currently supports manual WebDAV sync only. It preserves recurrence data but does not create new occurrences.

The developer operates no server and collects no usage data. Notes and checklist items are readable on your WebDAV server. Optional saved credentials are encrypted with an Android Keystore key. Device reminders use local time and Android inexact alarms, which may be delayed. Back up before testing. Removing the app can erase local data. This test APK is signed locally. Keep its signing key private and use a separate release key for distribution. Report rights concerns via the publishing platform or repository without posting personal information. Confirmed infringing material will be corrected or removed.
