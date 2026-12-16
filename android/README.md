# KotaraCal · Android 0.1.1

[English](#english) · [与电脑交换任务](#与电脑交换任务) · [隐私与权限](#隐私与权限) · [构建与测试](#构建与测试) · [MIT](LICENSE)

**KotaraCal 的 Android 应用和 Obsidian 插件都能独立离线使用。** 在手机上打开应用就能创建清单和任务，无需安装 Obsidian、注册 KotaraCal 账号或配置服务器。

需要多设备同步时，再连接自己的 WebDAV 服务。为每份共享清单建一个专用目录，让各台设备上的同一份清单连接同一个目录。手机端手动同步，CalDAV 仅限 Obsidian 插件使用。

欢迎在 [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues) 或 [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) 提问、报告问题或分享建议。贴图前请遮住账号、口令和私人任务。

![虚构数据的日程、月历和清单预览](preview.png)

上图来自浏览器演示页，使用虚构数据。手机应用首次打开时，清单中没有示例任务。

## 从一条任务开始

1. 在 Android 8.0 或更高版本的设备上安装 APK，建议保持 Android 系统 WebView 更新。如需自行生成 APK，请参阅[构建与测试](#构建与测试)。
2. 打开「日程」，点右下角的加号，输入「周五读书会」。选择日期、时间和清单，按需填写优先级、标签、说明及检查项。全天任务如果跨越多日，截止日期选择最后一个要显示的日期。
3. 点任务行编辑，点左侧方框切换完成状态，点右侧箭头新增子任务。试着把「选一本书」添加到读书会下，在「清单」中查看父子关系。
4. 打开「日历」，点日期查看安排，左右滑动或点箭头切换月份或周。顶部可以搜索任务和说明，「设置」里可以选择语言和深浅配色。

删除父任务会一起移除子任务。同步前可在「设置 → 回收站」逐项还原，建议先还原父任务。

## 与电脑交换任务

每个清单对应一个独立目录。手机端仅在你发起同步时联网处理该清单，不会定时拉取。请先备份重要数据，用示例任务完成一次来回验证。

1. 在支持 HTTPS、Basic 认证、条件写入和强 ETag 的 WebDAV 服务上新建专用空目录。请勿选择整个网盘或笔记库的根目录。
2. 在 Obsidian 的「设置 → KotaraCal」中选择 WebDAV，添加该目录对应的清单。在这个 **WebDAV 清单**中创建任务并同步。电脑上的本地清单保持独立。
3. 手机打开「清单」，新建或选择一个清单，点「WebDAV」。输入相同的 HTTPS 目录直链、用户名和应用专用密码。核对任务数及待删除数，再点「确认同步」。**首次同步也会上传手机所选清单中的现有任务。** 若只想接收服务器任务，先新建一个空清单。
4. 在手机上修改任务标题并点「同步」，再在电脑同步并查看结果。反向修改一个检查项，确认手机也能读回。清单显示名称、设备提醒和登录信息不会随任务传输。切换目录或账号时，请新建清单。
5. 若两端都改了同一任务，在「清单」中打开冲突，比较内容、选择保留的版本并再次同步。确认同步会提交待删除项。服务器删除后，手机可能移除未改动的本地副本，电脑插件会保留缺失的任务并提示核对。

两端使用 `kotaracal.task.v1` 格式，每个任务对应一个 `kotaracal-<UUID>.json` 文件。子任务通过 `parentUid` 关联，单份文档上限为 4 MiB。全天跨日任务在文件中使用不含结束日的日期范围，界面会自动转换。手机端支持 WebDAV 手动同步，暂不接入 CalDAV。已有的重复规则会保留，手机端不会生成下一次任务。

## 隐私与权限

- **本地数据。** 应用把任务保存在私有目录。卸载应用、清除存储或丢失设备可能导致数据丢失。请保留独立备份。没有开发者运营的中转服务器、广告或使用分析。
- **网络。** 应用直连你选择的 WebDAV 服务器，同步任务标识、标题、正文、日期、时间、时区、状态、优先级、层级、标签、检查项及重复规则。Android 应用不读取你的 Obsidian 笔记库，但能读到插件写入该目录的任务描述和笔记正文。HTTPS 保护传输，服务器上的 JSON 文件对有读取权限的人可见。
- **凭据。** 地址、用户名和密码由系统原生窗口处理。选择记住时，应用使用 Android Keystore 中的密钥与 AES-GCM 加密后存储。连接窗口的「忘记凭据」会移除保存的登录信息，保留任务及清单绑定关系。
- **通知。** 设置设备提醒后，应用会在需要时请求通知权限。提醒按设备本地时间计算，未指定时间的全天任务在当天 09:00 提醒。应用使用非精确闹钟，系统省电策略可能延迟通知。开机广播用于重建设备提醒，不会启动网络同步。
- **浏览器演示。** `build/preview.html` 使用虚构任务，修改保存在当前浏览器中，可从「设置」重置。演示页无法读取手机应用数据、连接服务器或发送提醒。

## 许可与权利反馈

界面由系统 WebView 加载打包在应用内的页面，图标和插图随本项目提供。存储、提醒、凭据处理和 WebDAV 通信由 Java 实现。项目自有代码按 [MIT 许可证](LICENSE) 提供。SDK、JDK 和测试依赖按各自条款使用。

如发现疑似侵权，请通过 [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues)、[Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) 或发布平台反馈版本和具体位置，附上可公开的原作链接。请勿公开证件、凭据或笔记。维护者会核实并及时更正、替换、删除或下架侵权内容。

## 构建与测试

在 Windows 上使用 PowerShell 7、JDK 17 或 21、Android SDK Platform 36 和 Build Tools 36.0.0。配置 `JAVA_HOME` 和 `ANDROID_HOME` 后，在本目录运行以下命令。浏览器演示页构建使用 Node.js 22。

```powershell
./build.ps1
node preview.mjs
./tests/dav.ps1 -DownloadTestJar -Loopback
```

- 构建脚本使用本地工具，无需 Gradle 或父工程。它生成使用本机调试签名的 `build/KotaraCal-0.1.1-debug.apk`。保管好 `build/` 下的签名文件，不要提交或对外分发私钥。正式发行时请使用单独管理的发行签名。
- 第二条命令生成独立演示页。第三条命令从 Maven Central 下载并校验 Android JSON 测试库，也可以用 `-JsonJar` 指定已有副本。该库仅用于 JVM 测试。回环测试使用临时证书和测试 JVM 的独立信任库。

如需跨端联调和打包源码，请在包含插件及 Android 目录的完整工程根目录中运行以下命令。先完成上方的 Java 测试编译，确保可用的 Android JSON 测试库位于默认位置。

```powershell
npm ci
node --test android/tests/ui.test.mjs
node --import tsx android/tests/interop.mjs
node android/package.mjs
```

界面测试使用 jsdom，联调测试通过模拟服务器验证手机端和插件的实际同步逻辑。最后一条命令使用 `fflate` 校验 APK 内容，在 `android/build/` 下生成独立源码包及校验文件。

## English

**The Android app and the Obsidian plugin each work offline on their own.** You can plan tasks on your phone without installing Obsidian, creating a KotaraCal account or setting up a server.

To sync across devices, connect to your own WebDAV service. Use a separate folder for each shared list and enter the same folder URL for that list on every device. Android syncs manually. Only the Obsidian plugin supports CalDAV.

Questions, bugs or suggestions? Let us know on [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues) or [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues). Please hide account details, passwords and private tasks in screenshots.

### Plan a day

Use Android 8.0 or newer with an up-to-date Android System WebView. The app starts with an empty list. The screenshot shows fictional tasks from the separate browser demo.

Open **Agenda** and tap **+** to add a task. Choose a list and date, then add notes, tags, a priority, a checklist or a device reminder. For an all-day range, choose the last day you want to see on the calendar.

Tap the row to edit, the box to complete or reopen the task, and the arrow to add a subtask. **Lists** shows nested tasks. In **Calendar**, select a day and swipe between months or weeks. **Settings** controls language and appearance. Deleting a parent includes its descendants. Restore pending local deletions in **Settings → Trash** before syncing, starting with the parent.

### Connect to Obsidian

Create a dedicated HTTPS WebDAV folder with Basic authentication, conditional writes and strong ETags. Back up first. In the Obsidian plugin, connect a WebDAV list to that folder, create a sample task in the connected list and sync it. Local lists in the plugin stay separate.

On Android, open **Lists**, choose a list and tap **WebDAV**. Enter the same folder, username and app password. Review the task and deletion counts, then confirm. **The first sync uploads tasks already in that phone list.** Start with an empty list if you only want to receive tasks. To change folders or accounts, create a new list.

Edit the title on your phone, sync and check the change in Obsidian. Then edit a checklist item on the computer and sync both devices. List names, credentials and device reminders stay local. For conflicts, compare both copies in **Lists**, pick the version to keep and sync again. Sync sends pending deletions to the server. A remote deletion can remove an unchanged phone copy, while the plugin flags a missing task for review.

Android supports manual WebDAV sync only. Each task uses one `kotaracal-<UUID>.json` file in the `kotaracal.task.v1` format, up to 4 MiB. Subtasks use `parentUid`. The app preserves recurrence rules but does not create new occurrences.

### Privacy and permissions

Tasks stay in private app storage unless you choose to sync. Uninstalling the app or clearing storage can erase local data. Keep an independent backup. The developer operates no relay or analytics service.

WebDAV sync sends credentials and task data directly to your server, including titles, descriptions, scheduling, completion, tags, relationships and checklist items. The app has no access to your Obsidian vault but can read synced note bodies on the server. HTTPS protects transmission. Anyone with read access to the folder can read its task files.

Optional saved credentials are encrypted with AES-GCM using an Android Keystore key. **Forget login** clears saved credentials and keeps the list binding and tasks. Device reminders use local time and inexact alarms. All-day reminders default to 09:00. Power management can delay notifications. The boot receiver restores reminders without syncing. The browser demo stores edits in the current browser, with sync and notifications unavailable.

### Building and reporting issues

Use the [build commands](#构建与测试) in PowerShell 7 on Windows with JDK 17 or 21, Android SDK Platform 36, Build Tools 36.0.0 and Node.js 22. Set `JAVA_HOME` and `ANDROID_HOME`. The APK uses a local debug signature. Keep the signing key private and manage release signing separately. The APK builds independently. Cross-client tests and source packaging use the full repository.

The project’s own code uses the [MIT license](LICENSE). Report rights concerns to [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues), [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) or the publishing platform. Include the version and location of the affected content. Keep private documents and credentials out of public discussions. The maintainer will review reports and promptly correct or remove confirmed infringements.
