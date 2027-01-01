# KotaraCal · Android 0.4.0 测试版 · Test build

[English](#english) · [连接滴答清单](#连接滴答清单) · [连接 DAV](#连接-caldav-或-webdav) · [隐私与权限](#隐私与权限) · [构建与测试](#构建与测试) · [MIT](LICENSE)

**KotaraCal 的 Android 应用和 Obsidian 插件都能独立离线使用。** 在手机上打开应用就能创建清单和任务，无需安装 Obsidian、注册 KotaraCal 账号或配置服务器。

需要同步时，每个手机清单可连接一个已有的滴答清单、CalDAV 任务日历或 WebDAV 专用目录。每次由你选择清单并确认双向同步。

**下载 [Android 0.4.0 测试包](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/KotaraCal-0.4.0-debug.apk)** · [浏览器离线演示](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/KotaraCal-android-preview-0.4.0.html) · [SHA-256 校验值](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/Android-0.4.0-SHA256SUMS.txt)

[Android 源码包](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/KotaraCal-android-source-0.4.0.zip) · [构建与测试](#构建与测试)

APK 使用调试签名，随插件 0.12.0 发布在 [GitHub](https://github.com/little-by/obsidian-kotaracal/releases/tag/0.12.0) 和 [Gitee](https://gitee.com/kotar/obsidian-kotaracal/releases/0.12.0)。尚未完成真机及真实滴答账号验证。请先备份数据，使用专用清单试用。

KotaraCal 独立开发，与 Obsidian 和滴答清单官方均无隶属或合作关系。

欢迎在 [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues) 或 [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) 提问、报告问题或分享建议。贴图前请遮住账号、口令和私人任务。

![使用虚构数据展示的日程、连续月历和任务编辑器](preview.png)

上图来自旧版浏览器演示页，使用虚构数据。0.4.0 的月历操作见下文。手机应用首次打开时，清单中没有示例任务。

## 从一条任务开始

1. 在 Android 8.0 或更高版本的设备上安装 APK，建议保持 Android 系统 WebView 更新。如需自行生成 APK，请参阅[构建与测试](#构建与测试)。
2. 打开「日程」，点右下角的加号，输入「周五读书会」。选择日期、时间和清单，按需填写优先级、标签、说明及检查项。全天任务如果跨越多日，截止日期选择最后一个要显示的日期。
3. 点任务行编辑，点左侧方框切换完成状态，点右侧箭头新增子任务。试着把「选一本书」添加到读书会下，在「清单」中查看父子关系。
4. 打开「日历」。在 0.4.0 中，选择「月历」可查看整月任务，选择「周历」可左右滑动切换周次，点日期后在下方查看当天清单。

### 浏览月历

在「月历」中用「连续滚动」切换浏览方式。同一个月的两种模式按相同的周数和可用高度分配行高。应用会记住本机的浏览偏好，旧版选中的「连续月历」会保留为开启状态。

- **关闭连续滚动**　左右滑动，每次翻一个月。日期格根据可用高度显示任务条，`+N` 表示还有 N 条任务。
- **开启连续滚动**　上下滑动，跨月浏览每一天的任务条。
- **查看和编辑**　两种方式都可以点任务条直接编辑。点日期、格内空白处或 `+N`，在底部打开当天清单，查看全部任务、勾选或添加任务。

「显示已完成」默认开启，关闭后会同时过滤月历、周历和当天清单。两个开关都支持点按和左右滑动，设置只保存在本机。

如需在手机上查看已关注的 CCF 截稿日期，请在插件中关注具体轮次并同步到云端 CCF 清单，再在手机上连接并手动同步同一份清单。刊会目录和改期检查由 Obsidian 插件管理。

### 本机设置

点顶部的搜索按钮查找任务和说明。「设置 → 界面」提供跟随系统、浅色、深色和银灰四种外观。语言和外观仅在本机自动保存。选择「设置 → 清单与同步 → 管理清单」只会打开清单列表。

手机端读取的是任务数据，不需要设置笔记前缀、任务笔记目录或复选框扫描范围。未排期的待办在「日程 → 无日期」中。Obsidian 插件的自动同步间隔只对插件生效。

删除父任务会一起移除子任务。同步前可在「设置 → 回收站」逐项还原，建议先还原父任务。

## 与电脑交换任务

先备份重要数据。**首次同步会上传所选手机清单中的现有任务。** 建议在手机「清单」中新建一个空清单，再点「连接」。两端的清单显示名称可以不同，关键是连接同一个远端清单或目录。更换服务、目标或账号时请另建手机清单，应用不会把任务从一种服务转发到另一种服务。

### 连接滴答清单

1. 在[中国版滴答清单网页版](https://dida365.com/webapp/)选择「头像 → 设置 → 账户与安全 → API 口令」，创建个人口令。只在自己的设备上使用，切勿分享。先在已有的个人清单里新建一条示例任务「周五读书会」。
2. 在手机的原生连接窗口选择「滴答清单」，填写「个人 API 口令」，点「读取清单」。在「选择滴答清单」中选中示例任务所在的清单或收集箱。目标不能已绑定到另一份手机清单。读取时不会上传任务。
3. 核对目标清单、本机任务和待删除项，按需勾选「在本机加密记住连接信息」，点「确认同步」。修改手机上「周五读书会」的标题，在这份清单旁点「同步」并确认。回到滴答核对标题，在滴答改日期，再次同步手机以检查两个方向。
4. 若也使用 Obsidian 插件，请连接同一个滴答账号。**手机每次只同步所选清单。** 插件首次连接滴答时默认全选。在插件「连接与同步 → 清单管理」里，确认手机绑定的清单右侧显示「同步」，左侧勾选只用于合并。核对笔记正文和复选框的同步范围，再点「立即同步」。手机应用仍需单独手动同步。

**同步范围。** 手机导入所选清单的未完成任务和最近 90 天的完成记录。为核对已关联任务或补齐父子关系，应用还可能单独查询该清单中更早的任务。历史接口可能临时返回同一账号其他清单的完成记录，应用在内存中过滤，不把这些记录保存为手机任务。

**账号核对。** 绑定后，可通过「只读测试」核对连接。应用使用收集箱标识和清单标识核对绑定，必要时会读取收集箱数据。若接口未提供明确的收集箱标识，应用会用口令摘要识别连接，此时换口令需另建空清单。

**任务操作。** 普通任务支持新建、编辑、完成、重新打开和删除，可保留多级子任务与检查项。重复任务请在滴答中修改完成状态，再同步到手机。手机端的设备提醒不随任务同步。

**删除前先核对层级。** 删除父任务可能连带删除子任务。若服务端未返回子任务标识，手机可能看不到 90 天前完成、从未同步过的子任务。请先在滴答中展开父任务核对，尤其是共享清单。

| 遇到的情况 | 建议操作 |
| --- | --- |
| 两端都有修改 | 在「清单」中比较本机和服务器的版本，选定保留的版本后再次同步。 |
| 手机离线时删除任务 | 下次确认同步会向滴答提交删除。若误删，请在同步前从「设置 → 回收站」还原。 |
| 滴答端找不到任务 | 先核对任务是否已删除或移走。若任务已移走，「仅移除本机记录」保留已移动的任务，「保留本机」会在下次同步时于原清单新建副本。 |
| 创建结果未知 | 先到滴答核对，再勾选「我已在滴答清单核对过」。已创建时选「放弃本机草稿」再同步，确认尚未创建才选「允许重试」，以免重复。 |

### 连接 CalDAV 或 WebDAV

两种 DAV 协议都需要 HTTPS 直链、HTTP Basic 认证、强 ETag 和条件写入。请勿使用登录页、网盘根目录或整个笔记库。

| 同步方式 | 服务器上准备什么 | 任务与子任务 |
| --- | --- | --- |
| CalDAV | 支持 `VTODO` 的任务日历，例如 `https://example.org/calendars/me/tasks/` | 每个资源一条任务，通过 `RELATED-TO` 关联父任务。跳过日历事件（`VEVENT`）。 |
| WebDAV | 专用目录，例如 `https://example.org/dav/book-club/` | 每个任务一个 `kotaracal-<UUID>.json` 文件，使用 `kotaracal.task.v1` 格式和 `parentUid` 关联。 |

1. 在 Obsidian 的「设置 → KotaraCal → 双向同步方式」选择协议，连接上表中的任务日历或目录。在已连接的清单中新建一条示例任务并同步。电脑上的本地清单保持独立。
2. 在手机的「清单」中新建空清单，点「连接」。在原生窗口选择与电脑相同的协议，输入同一 HTTPS 直链、用户名和应用专用密码。
3. 点「只读测试」核对服务器任务数。CalDAV 会读取并校验任务内容和层级，WebDAV 只读取资源列表。测试不会上传任务、绑定清单或验证写入权限。
4. 核对本机任务数和待删除数，点「确认同步」。在手机上修改示例任务的标题，点「同步」并确认，再同步电脑，核对标题。反向修改一个检查项，确认手机也能读回。
5. 如有冲突，在「清单」中比较两份内容，选择保留的版本并再次同步。确认同步会提交待删除项。服务器删除后，手机可能移除未改动的本地副本，电脑插件会保留缺失的任务并提示核对。

已绑定的 DAV 清单沿用原连接。单个 DAV 任务资源上限为 4 MiB。手机会保留已有重复规则，不会自动生成后续任务。若 CalDAV 资源包含多条任务、单独修改过的重复实例或无法识别的时区，应用会停止该清单本次同步。遇到缺失或循环的父子关系时，请先核对服务器上的任务。其他客户端可能不识别 KotaraCal 的自定义检查项。

## 隐私与权限

- **本地数据。** 应用把任务保存在私有目录。卸载应用、清除存储或丢失设备可能导致数据丢失。请保留独立备份。没有开发者运营的中转服务器、广告或使用分析。
- **网络。** 只读查询和同步都使用 HTTPS。应用把个人 API 口令直接发送给中国版滴答清单 Open API（`api.dida365.com`），或将 DAV 登录信息直接发送给你指定的服务器。选择清单不会缩小滴答口令本身的服务端权限。同步内容包括任务标识、标题、描述、日期、时间、时区、状态、优先级、层级、标签、检查项及重复规则。应用不读取 Obsidian 笔记库，但能读到插件同步的笔记正文。共享成员可能看到任务描述。
- **凭据。** 滴答 API 口令和 DAV 登录信息由 Android 原生窗口处理。选择记住时，应用使用 Android Keystore 中的密钥与 AES-GCM 加密后存储。「忘记凭据」只移除该清单保存的登录信息，保留任务和绑定关系。若凭据泄露，请在服务端撤销。
- **通知。** 设置设备提醒后，应用会在需要时请求通知权限。提醒按设备本地时间计算，未指定时间的全天任务在当天 09:00 提醒。应用使用非精确闹钟，系统省电策略可能延迟通知。开机广播用于重建设备提醒，不会启动网络同步。
- **浏览器演示。** `build/preview.html` 使用虚构任务，修改保存在当前浏览器中，可从「设置」重置。演示页无法读取手机应用数据、连接服务器或发送提醒。

## 许可与权利反馈

界面由系统 WebView 加载打包在应用内的页面，图标和插图随本项目提供。存储、提醒、凭据处理和同步通信由 Java 实现。项目自有代码按 [MIT 许可证](LICENSE) 提供。SDK、JDK 和测试依赖按各自条款使用。使用外部服务时，请遵守服务商条款及开放平台协议。

如发现疑似侵权，请通过 [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues)、[Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) 或发布平台反馈版本和具体位置，附上可公开的原作链接。请勿公开证件、凭据或笔记。维护者会核实并及时更正、替换、删除或下架侵权内容。

## 构建与测试

在 Windows 上使用 PowerShell 7、JDK 17 或 21、Android SDK Platform 36 和 Build Tools 36.0.0。配置 `JAVA_HOME` 和 `ANDROID_HOME` 后，在本目录运行以下命令。浏览器演示页构建使用 Node.js 22。

```powershell
./build.ps1
node preview.mjs
./tests/dav.ps1 -DownloadTestJar -Loopback
```

- 构建脚本使用本地工具，无需 Gradle 或父工程。它生成使用本机调试签名的 `build/KotaraCal-0.4.0-debug.apk`。在干净的构建目录中，可用 `-DebugKeyPath` 指定已有的 KotaraCal 测试签名文件。保管好 `build/` 下的签名文件，不要提交或对外分发私钥。正式发行时请使用单独管理的发行签名。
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

For two-way sync, connect each phone list to an existing Dida365 list, a CalDAV task calendar or a dedicated WebDAV folder. You start and confirm each sync.

**[Download the Android 0.4.0 test APK](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/KotaraCal-0.4.0-debug.apk)** · [Offline browser demo](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/KotaraCal-android-preview-0.4.0.html) · [SHA-256 checksums](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/Android-0.4.0-SHA256SUMS.txt)

[Android source archive](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/KotaraCal-android-source-0.4.0.zip) · [Build and test](#building-and-reporting-issues)

The debug-signed APK accompanies plugin release 0.12.0 on [GitHub](https://github.com/little-by/obsidian-kotaracal/releases/tag/0.12.0) and [Gitee](https://gitee.com/kotar/obsidian-kotaracal/releases/0.12.0). Physical device and live Dida365 account tests are still pending. Back up your data and try a dedicated test list first.

KotaraCal is independent and unaffiliated with Obsidian or Dida365.

Questions, bugs or suggestions? Let us know on [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues) or [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues). Please hide account details, passwords and private tasks in screenshots.

### Plan a day

Use Android 8.0 or newer with an up-to-date Android System WebView. The app starts with an empty list. The screenshot shows fictional tasks from an earlier browser demo. The 0.4.0 calendar controls are described below.

Open **Agenda** and tap **+** to add a task. Choose a list and date, then add notes, tags, a priority, a checklist or a device reminder. For an all-day range, choose the last day you want to see on the calendar.

Tap a task to edit it, the box to complete or reopen it, or the arrow to add a subtask. **Lists** shows nested tasks. Deleting a parent includes its descendants. Restore pending local deletions in **Settings → Trash** before syncing, starting with the parent.

The **Show completed** switch starts on and filters the month, week and day lists together. Tap or swipe either switch. Your selection is saved on this device.

To see followed CCF deadlines, follow a round in the Obsidian plugin, sync the CCF list to the cloud, then connect and manually sync that same list on Android. The plugin manages the directory and schedule updates.

Open **Calendar** and choose **Month** or **Week**. In **Week**, swipe left or right to change weeks and tap a date to see the day’s tasks below.

### Browse the month

In **Month**, switch **Continuous scroll** on or off. Both layouts use the same week height for a given month and screen size. Your choice stays on this device. If you previously used **Scroll**, the switch is already on.

- **Continuous scroll off.** Swipe left or right one month at a time. Each date shows as many task bars as the available height allows. `+N` indicates N more tasks.
- **Continuous scroll on.** Swipe up or down to browse task bars across months.
- **View and edit.** In either mode, tap a task bar to edit it. Tap a date, an empty part of a cell or `+N` to open the day’s list at the bottom of the screen. You can review all tasks for that day, check them off or add a new one.

### Device settings

**Settings → Interface** offers System, Light, Dark and Silver. Language and appearance save automatically on this device. **Settings → Lists and sync → Manage lists** opens the list picker without starting a sync.

The phone works with tasks directly. Note prefixes, note folders, checkbox scanning and automatic sync intervals belong to the Obsidian plugin. Find unscheduled open tasks in **Agenda → Undated**.

### Connect to Obsidian

Back up important data first. **The first sync uploads tasks already in your selected phone list.** In **Lists**, create an empty list and tap **Connect**. Use the same remote list or folder on both devices. The display names can differ. Create a new phone list to change services, destinations or accounts. The app keeps tasks on their original service.

#### Connect Dida365

1. In the [Dida365 web app for China](https://dida365.com/webapp/), create a personal API token under **Profile → Settings → Account & security**. Keep it private. Create a sample task called “Friday book club” in an existing personal list.
2. Choose **Dida365** in the native Android dialog, enter your **Personal API token** and tap **Load lists**. Under **Choose a Dida365 list**, select the list or Inbox that contains your sample. Each destination can be linked to only one phone list. Loading the options uploads no tasks.
3. Review the destination, local tasks and pending deletions. Optionally select **Remember encrypted login on this device**, then tap **Sync now**. Rename “Friday book club” on your phone, tap **Sync** for that list and confirm. Check the title in Dida365, edit the date there and sync the phone again.
4. If you also use the Obsidian plugin, connect the same Dida365 account. **The phone syncs one selected list at a time.** The plugin selects all lists on first connection by default. Under **Connections and sync → Manage lists** in the plugin, set the list linked on your phone to **Sync** on the right. The checkboxes on the left only select lists for merging. Review note body and checkbox settings, then choose **Sync now**. Sync the Android app manually as a separate step.

**Sync scope.** Android imports open tasks and the past 90 days of completions for the selected list. It may look up older tasks in that list to verify existing links or find a missing parent. The history response may temporarily include completed tasks from other lists on the account. Android filters those records out in memory before storing tasks.

**Account checks.** After connecting, use **Test read** to check the binding. The app uses your Dida365 Inbox ID and selected list ID for verification and may read Inbox data to identify the account. If the service supplies no distinct Inbox ID, the app uses a token hash to recognize the connection. Changing the token then requires a new empty phone list.

**Task support.** Create, edit, complete, reopen and delete ordinary tasks. Nested subtasks and checklists are preserved. Change the completion status of recurring tasks in Dida365, then sync the phone. Device reminders stay on the phone.

**Check the family before deleting a parent.** Deletion may include its subtasks. If the server omits child IDs, the phone can miss subtasks completed more than 90 days ago that it has never synced. Check the parent in Dida365 first, especially on shared lists.

| Situation | What to do |
| --- | --- |
| Both copies changed | Compare them in **Lists**, choose the version to keep and sync again. |
| You deleted a task offline | The next confirmed sync sends that deletion to Dida365. To undo it, restore the task in **Settings → Trash** before syncing. |
| Remote task missing | Check whether the task was deleted or moved. For a moved task, **Remove local copy** leaves the moved task in place. **Keep device** creates a copy in the original list on the next sync. |
| Creation unconfirmed | Look in Dida365 first, then select **I checked Dida365**. If the task exists, choose **Discard draft** and sync again. Only select **Allow retry** if the task was never created. |

#### Connect CalDAV or WebDAV

Both DAV protocols need a direct HTTPS URL, HTTP Basic authentication, strong ETags and conditional writes. Avoid login pages, the root of a cloud drive and your vault.

| Method | Server location | Tasks and subtasks |
| --- | --- | --- |
| CalDAV | A task calendar with `VTODO` support, such as `https://example.org/calendars/me/tasks/` | One task per resource, with `RELATED-TO` for parent links. Calendar events (`VEVENT`) are skipped. |
| WebDAV | A dedicated folder, such as `https://example.org/dav/book-club/` | Each `kotaracal-<UUID>.json` file holds one `kotaracal.task.v1` task. Subtasks use `parentUid`. |

1. In Obsidian, choose the protocol under **Settings → KotaraCal → Two-way sync method** and connect the calendar or folder. Create a sample task in the connected list and sync. Local lists in the plugin stay separate.
2. On Android, open **Lists**, create an empty list and tap **Connect**. In the native dialog, choose the same protocol and enter the same HTTPS URL, your username and an app password.
3. Tap **Test read** to check the server task count. CalDAV downloads and validates task data and parent links. WebDAV reads the resource list only. Neither test uploads tasks, binds the list or verifies write access.
4. Review local task and pending deletion counts, then tap **Sync now**. Change the title on your phone, tap **Sync** and confirm. Sync Obsidian and check the title. Edit a checklist item on the computer and sync both devices to check the other direction.
5. For conflicts, compare both copies in **Lists**, pick the version to keep and sync again. Sync sends pending deletions to the server. A remote deletion can remove an unchanged phone copy, while the plugin flags a missing task for review.

Existing DAV lists keep their connections. Each DAV task resource is limited to 4 MiB. Android preserves repeat rules without generating future occurrences. A CalDAV resource with multiple tasks, a recurrence override or an unsupported time zone stops that sync for the list. Check the server for missing parent tasks or cycles if the hierarchy fails to load. Other clients may ignore KotaraCal’s custom checklist field.

### Privacy and permissions

Tasks stay in private app storage unless you choose to sync. Uninstalling the app or clearing storage can erase local data. Keep an independent backup. The developer operates no relay or analytics service.

Read tests and sync send your personal token directly to `api.dida365.com` or your DAV credentials directly to your server, over HTTPS. Selecting a Dida365 list does not narrow the token’s permissions on the service. Sync exchanges task identifiers, titles, descriptions, dates, times, time zones, status, priorities, parent links, tags, checklist items and repeat rules. The app has no access to your Obsidian vault but can read synced note bodies on the server. People sharing a list may see task descriptions.

The native Android dialog handles both Dida365 tokens and DAV credentials. Optional saved credentials are encrypted with AES-GCM using an Android Keystore key. **Forget login** clears the saved credentials for that list and keeps the binding and tasks. If you expose a token or password, revoke it with the provider.

Device reminders use local time and inexact alarms. All-day reminders default to 09:00. Power management can delay notifications. The boot receiver restores reminders without syncing. The browser demo stores edits in the current browser, with sync and notifications unavailable.

### Building and reporting issues

Use the [build commands](#构建与测试) in PowerShell 7 on Windows with JDK 17 or 21, Android SDK Platform 36, Build Tools 36.0.0 and Node.js 22. Set `JAVA_HOME` and `ANDROID_HOME`. The script generates `build/KotaraCal-0.4.0-debug.apk` with a local debug signature. For a clean checkout, pass an existing KotaraCal test keystore with `-DebugKeyPath`. Keep the signing key private and manage release signing separately. The APK builds independently. Cross-client tests and source packaging use the full repository.

The project’s own code uses the [MIT license](LICENSE). Report rights concerns to [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues), [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues) or the publishing platform. Include the version and location of the affected content. Keep private documents and credentials out of public discussions. The maintainer will review reports and promptly correct or remove confirmed infringements.
