# KotaraCal · Android 0.2.1 开发版 · Development build

[English](#english) · [与电脑交换任务](#与电脑交换任务) · [隐私与权限](#隐私与权限) · [构建与测试](#构建与测试) · [MIT](LICENSE)

**KotaraCal 的 Android 应用和 Obsidian 插件都能独立离线使用。** 在手机上打开应用就能创建清单和任务，无需安装 Obsidian、注册 KotaraCal 账号或配置服务器。

需要多设备同步时，按清单选择自己的 CalDAV 任务日历或 WebDAV 专用目录。两种方式都由你手动发起双向同步。**本页介绍当前源码的 0.2.1 开发版。已发布的 Android 0.1.1 测试包仅支持 WebDAV。**

欢迎在 [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues) 或 [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) 提问、报告问题或分享建议。贴图前请遮住账号、口令和私人任务。

![使用虚构数据展示的日程、连续月历和任务编辑器](preview.png)

上图来自浏览器演示页，使用虚构数据。手机应用首次打开时，清单中没有示例任务。

## 从一条任务开始

1. 在 Android 8.0 或更高版本的设备上安装 APK，建议保持 Android 系统 WebView 更新。如需自行生成 APK，请参阅[构建与测试](#构建与测试)。
2. 打开「日程」，点右下角的加号，输入「周五读书会」。选择日期、时间和清单，按需填写优先级、标签、说明及检查项。全天任务如果跨越多日，截止日期选择最后一个要显示的日期。
3. 点任务行编辑，点左侧方框切换完成状态，点右侧箭头新增子任务。试着把「选一本书」添加到读书会下，在「清单」中查看父子关系。
4. 打开「日历」，切换「月视图」「周视图」或「连续月历」。应用会在这台设备上记住你的选择。月视图和周视图支持左右滑动，点日期查看当天安排。
5. 在「连续月历」中上下滑动，跨月浏览每天的彩色任务条。点任务条直接编辑，点日期或 `+N` 查看当天的全部任务，也可以从这里新建任务。

点顶部的搜索按钮查找任务和说明，在「设置」里选择语言和深浅配色。

删除父任务会一起移除子任务。同步前可在「设置 → 回收站」逐项还原，建议先还原父任务。

## 与电脑交换任务

先备份重要数据，用空清单和示例任务试一次。每个清单连接一个独立的服务器位置。两种协议都需要 HTTPS 直链、HTTP Basic 认证、强 ETag 和条件写入。请勿使用登录页、网盘根目录或整个笔记库。

| 同步方式 | 服务器上准备什么 | 任务与子任务 |
| --- | --- | --- |
| CalDAV | 支持 `VTODO` 的任务日历，例如 `https://example.org/calendars/me/tasks/` | 每个资源一条任务，通过 `RELATED-TO` 关联父任务。跳过日历事件（`VEVENT`）。 |
| WebDAV | 专用目录，例如 `https://example.org/dav/book-club/` | 每个任务一个 `kotaracal-<UUID>.json` 文件，使用 `kotaracal.task.v1` 格式和 `parentUid` 关联。 |

1. 在 Obsidian 的「设置 → KotaraCal → 双向同步方式」选择协议，连接上表中的任务日历或目录。在已连接的清单中新建一条示例任务并同步。电脑上的本地清单保持独立。
2. 在手机的「清单」中新建空清单，点「连接」。在原生窗口选择与电脑相同的协议，输入同一 HTTPS 直链、用户名和应用专用密码。
3. 点「只读测试」核对服务器任务数。CalDAV 会读取并校验任务内容和层级，WebDAV 只读取资源列表。测试不会上传任务、绑定清单或验证写入权限。
4. 核对本机任务数和待删除数，点「确认同步」。**首次同步也会上传手机所选清单中的现有任务。** 在手机上修改示例任务的标题，点「同步」并确认，再同步电脑，核对标题。反向修改一个检查项，确认手机也能读回。
5. 如有冲突，在「清单」中比较两份内容，选择保留的版本并再次同步。确认同步会提交待删除项。服务器删除后，手机可能移除未改动的本地副本，电脑插件会保留缺失的任务并提示核对。

已绑定的 WebDAV 清单沿用原连接。若需更换协议、地址或账号，请新建清单。清单显示名称、设备提醒和登录信息不会随任务同步。

单个任务资源上限为 4 MiB。手机会保留已有重复规则，不会自动生成后续任务。若 CalDAV 资源包含多条任务、单独修改过的重复实例或无法识别的时区，应用会停止该清单本次同步。遇到缺失或循环的父子关系时，请先核对服务器上的任务。其他客户端可能不识别 KotaraCal 的自定义检查项。

## 隐私与权限

- **本地数据。** 应用把任务保存在私有目录。卸载应用、清除存储或丢失设备可能导致数据丢失。请保留独立备份。没有开发者运营的中转服务器、广告或使用分析。
- **网络。** 只读测试和同步都会将登录信息直接发送给你选择的 DAV 服务器。同步内容包括任务标识、标题、正文、日期、时间、时区、状态、优先级、层级、标签、检查项及重复规则。应用不读取 Obsidian 笔记库，但能读到插件同步的笔记正文。HTTPS 保护传输，服务器上的任务内容对有读取权限的人可见。
- **凭据。** 地址、用户名和密码由系统原生窗口处理。选择记住时，应用使用 Android Keystore 中的密钥与 AES-GCM 加密后存储。连接窗口的「忘记凭据」会移除保存的登录信息，保留任务及清单绑定关系。
- **通知。** 设置设备提醒后，应用会在需要时请求通知权限。提醒按设备本地时间计算，未指定时间的全天任务在当天 09:00 提醒。应用使用非精确闹钟，系统省电策略可能延迟通知。开机广播用于重建设备提醒，不会启动网络同步。
- **浏览器演示。** `build/preview.html` 使用虚构任务，修改保存在当前浏览器中，可从「设置」重置。演示页无法读取手机应用数据、连接服务器或发送提醒。

## 许可与权利反馈

界面由系统 WebView 加载打包在应用内的页面，图标和插图随本项目提供。存储、提醒、凭据处理和 DAV 通信由 Java 实现。项目自有代码按 [MIT 许可证](LICENSE) 提供。SDK、JDK 和测试依赖按各自条款使用。

如发现疑似侵权，请通过 [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues)、[Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) 或发布平台反馈版本和具体位置，附上可公开的原作链接。请勿公开证件、凭据或笔记。维护者会核实并及时更正、替换、删除或下架侵权内容。

## 构建与测试

在 Windows 上使用 PowerShell 7、JDK 17 或 21、Android SDK Platform 36 和 Build Tools 36.0.0。配置 `JAVA_HOME` 和 `ANDROID_HOME` 后，在本目录运行以下命令。浏览器演示页构建使用 Node.js 22。

```powershell
./build.ps1
node preview.mjs
./tests/dav.ps1 -DownloadTestJar -Loopback
```

- 构建脚本使用本地工具，无需 Gradle 或父工程。它生成使用本机调试签名的 `build/KotaraCal-0.2.1-debug.apk`。保管好 `build/` 下的签名文件，不要提交或对外分发私钥。正式发行时请使用单独管理的发行签名。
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

To sync across devices, choose your own CalDAV task calendar or dedicated WebDAV folder for each list. Both protocols support manual two-way sync. **This guide covers the 0.2.1 development build from the current source. The published Android 0.1.1 test APK supports WebDAV only.**

Questions, bugs or suggestions? Let us know on [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues) or [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues). Please hide account details, passwords and private tasks in screenshots.

### Plan a day

Use Android 8.0 or newer with an up-to-date Android System WebView. The app starts with an empty list. The screenshot shows fictional tasks from the separate browser demo.

Open **Agenda** and tap **+** to add a task. Choose a list and date, then add notes, tags, a priority, a checklist or a device reminder. For an all-day range, choose the last day you want to see on the calendar.

Tap a task to edit it, the box to complete or reopen it, or the arrow to add a subtask. **Lists** shows nested tasks. Deleting a parent includes its descendants. Restore pending local deletions in **Settings → Trash** before syncing, starting with the parent.

In **Calendar**, choose **Month**, **Week** or **Scroll**. The app remembers your choice on this device. Swipe left or right in **Month** or **Week** and tap a date to see the day’s tasks.

In **Scroll**, swipe up or down across months. Each day shows colored task bars. Tap a bar to edit a task, or tap the date or `+N` to see all tasks for that day and add a new one. **Settings** controls language and appearance.

### Connect to Obsidian

Back up important data and try an empty list with sample tasks first. Each list needs a dedicated location with a direct HTTPS URL, HTTP Basic authentication, strong ETags and conditional writes. Avoid login pages, the root of a cloud drive and your vault.

| Method | Server location | Tasks and subtasks |
| --- | --- | --- |
| CalDAV | A task calendar with `VTODO` support, such as `https://example.org/calendars/me/tasks/` | One task per resource, with `RELATED-TO` for parent links. Calendar events (`VEVENT`) are skipped. |
| WebDAV | A dedicated folder, such as `https://example.org/dav/book-club/` | Each `kotaracal-<UUID>.json` file holds one `kotaracal.task.v1` task. Subtasks use `parentUid`. |

1. In Obsidian, choose the protocol under **Settings → KotaraCal → Two-way sync method** and connect the calendar or folder. Create a sample task in the connected list and sync. Local lists in the plugin stay separate.
2. On Android, open **Lists**, create an empty list and tap **Connect**. In the native dialog, choose the same protocol and enter the same HTTPS URL, your username and an app password.
3. Tap **Test read** to check the server task count. CalDAV downloads and validates task data and parent links. WebDAV reads the resource list only. Neither test uploads tasks, binds the list or verifies write access.
4. Review local task and pending deletion counts, then tap **Sync now**. **The first sync uploads tasks already in that phone list.** Change the title on your phone, tap **Sync** and confirm. Sync Obsidian and check the title. Edit a checklist item on the computer and sync both devices to check the other direction.
5. For conflicts, compare both copies in **Lists**, pick the version to keep and sync again. Sync sends pending deletions to the server. A remote deletion can remove an unchanged phone copy, while the plugin flags a missing task for review.

Existing WebDAV lists keep their connections. Create a new list to change protocols, URLs or accounts. List names, device reminders and login details stay local.

Each task resource is limited to 4 MiB. Android preserves repeat rules without generating future occurrences. A CalDAV resource with multiple tasks, a recurrence override or an unsupported time zone stops that sync for the list. Check the server for missing parent tasks or cycles if the hierarchy fails to load. Other clients may ignore KotaraCal’s custom checklist field.

### Privacy and permissions

Tasks stay in private app storage unless you choose to sync. Uninstalling the app or clearing storage can erase local data. Keep an independent backup. The developer operates no relay or analytics service.

Read tests and sync both send your login details directly to the selected DAV server. Sync exchanges task identifiers, titles, descriptions, dates, times, time zones, status, priorities, parent links, tags, checklist items and repeat rules. The app has no access to your Obsidian vault but can read synced note bodies on the server. HTTPS protects transmission. Anyone with read access to the calendar or folder can read the task data.

Optional saved credentials are encrypted with AES-GCM using an Android Keystore key. **Forget login** clears saved credentials and keeps the list binding and tasks. Device reminders use local time and inexact alarms. All-day reminders default to 09:00. Power management can delay notifications. The boot receiver restores reminders without syncing. The browser demo stores edits in the current browser, with sync and notifications unavailable.

### Building and reporting issues

Use the [build commands](#构建与测试) in PowerShell 7 on Windows with JDK 17 or 21, Android SDK Platform 36, Build Tools 36.0.0 and Node.js 22. Set `JAVA_HOME` and `ANDROID_HOME`. The script generates `build/KotaraCal-0.2.1-debug.apk` with a local debug signature. Keep the signing key private and manage release signing separately. The APK builds independently. Cross-client tests and source packaging use the full repository.

The project’s own code uses the [MIT license](LICENSE). Report rights concerns to [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues), [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) or the publishing platform. Include the version and location of the affected content. Keep private documents and credentials out of public discussions. The maintainer will review reports and promptly correct or remove confirmed infringements.
