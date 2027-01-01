<img src="logo.svg" width="76" alt="">

# KotaraCal

English · [简体中文](README.zh-CN.md) · [Privacy](PRIVACY.md) · [Disclaimer](DISCLAIMER.md) · [Rights reports](DISCLAIMER.md#rights-reports-and-takedowns) · [Third-party notices](THIRD_PARTY_NOTICES.md)

**Plan tasks on a calendar and open the notes behind them in Obsidian.** The plugin and the separate Android app each work offline. You can use either one without an account or a server.

Add “Friday book club” to your [local inbox](#create-your-first-task). Click the task to add a subtask, then double-click the task to write discussion questions in a Markdown note. By default, KotaraCal creates any missing notes and links the parent and subtask notes to each other.

**Two-way sync is optional.** The KotaraCal plugin connects directly to your [Dida365 account](#connect-dida365) (滴答清单, China) or [CalDAV or WebDAV server](#connect-caldav-or-webdav). Local lists stay in your vault by default. New task notes use the full note body as the task description by default. [Choose what to share](#choose-a-description-source) before syncing.

To [sync with Android](#sync-with-android), connect both devices to the same Dida365 list, CalDAV task calendar or dedicated WebDAV folder. The Android test app syncs one list at a time, on request. KotaraCal is independent and unaffiliated with Obsidian and Dida365.

Questions, bugs or ideas? Let us know on [GitHub Issues](https://github.com/little-by/obsidian-kotaracal/issues) or [Gitee Issues](https://gitee.com/kotar/obsidian-kotaracal/issues). Please use fictional examples and leave out credentials and private notes.

![KotaraCal month view with sample tasks and subtasks](preview/english.png)

[Install](#install) · [Calendar controls](#calendar-controls) · [CCF submissions](#ccf-submissions) · [Task notes](#task-notes) · [Connect a server](#connect-a-server) · [Sync with Android](#sync-with-android) · [Markdown checkboxes](#markdown-checkboxes) · [Troubleshooting](#troubleshooting)

## Install

### Obsidian plugin

Download [`kotaracal-0.12.0.zip`](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/kotaracal-0.12.0.zip). The release pages on [GitHub](https://github.com/little-by/obsidian-kotaracal/releases/tag/0.12.0) and [Gitee](https://gitee.com/kotar/obsidian-kotaracal/releases/0.12.0) also include source archives and SHA-256 checksums.

**Upgrading from 0.10.0?** Back up your vault and plugin data, disable the plugin and replace only `main.js`, `manifest.json` and `styles.css`. Keep `data.json`, then enable the plugin again. Existing task properties still work, and converting them to `k-` is optional.

**First install**

1. Use Obsidian 1.11.4 or later. Extract your chosen plugin archive into your vault’s `.obsidian/plugins/` folder.
2. Check that `main.js`, `manifest.json`, and `styles.css` sit directly inside `.obsidian/plugins/kotaracal/`. If your vault uses a custom configuration folder, substitute its name for `.obsidian`.
3. Restart Obsidian and enable KotaraCal in **Settings → Community plugins**. Click the KotaraCal icon in the ribbon, or search for KotaraCal in the command palette and choose **Open calendar**.

**Want to try it first?** Download the [0.12.0 offline demo](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/preview.html) or build `preview.html` from source. Open the file in your browser. Edit the fictional tasks, then refresh or switch languages to reset the demo. The preview has no access to your vault or accounts.

### Android app

Download [`KotaraCal-0.4.0-debug.apk`](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/KotaraCal-0.4.0-debug.apk) for Android 8.0 or later. Keep Android System WebView up to date. Open **Agenda** and tap the plus button at the bottom right to add a task.

**This APK is a debug-signed test build.** Physical device and live Dida365 account tests are still pending. Back up your data and try a dedicated test list first.

In **Settings → Interface**, choose the Silver theme or change the language. Your preferences save automatically on this device. **Calendar** offers **Month** and **Week**. The former **Scroll** tab is now a **Continuous scroll** switch in **Month**.

With **Continuous scroll** off, swipe left or right to move one month at a time. Turn it on to scroll vertically across months. In either mode, tap a task bar to edit it. Tap a date, an empty part of a cell or `+N` to see the full day, check off tasks or add a task.

[Try the Android layout offline](https://github.com/little-by/obsidian-kotaracal/releases/download/0.12.0/KotaraCal-android-preview-0.4.0.html) · [Android guide on GitHub](https://github.com/little-by/obsidian-kotaracal/blob/0.12.0/android/README.md#english) · [Gitee mirror](https://gitee.com/kotar/obsidian-kotaracal/blob/0.12.0/android/README.md#english)

## Create your first task

1. Double-click an empty spot on a Friday in **Month**. Enter “Friday book club”, choose **Local inbox** and save.
2. Click the task, choose **Add subtask** and enter “Pick a book”. Give the subtask an earlier date if you want to set aside time for it.
3. Double-click “Friday book club” and write a discussion outline in the note body. With the default settings, the outline appears in the task description when you return to the calendar. This exercise in a local list uploads nothing.

For an interactive example, go to **Settings → KotaraCal → User guide** or search the command palette for **Open user guide**. The **Notes & tasks** section lets you compare description sources using fictional content without changing your settings.

## Calendar controls

| Action | How |
| --- | --- |
| Add a task | Double-click empty space in **Month** or **Week**, click a day’s **+**, or select **New task**. A single click on empty space closes the details. |
| Edit a task | Click a task, then click its title, date, list, priority or tags. The pencil opens the full editor. |
| Reschedule | On desktop, drag an open task to a different day, or pick **Today**, **Tomorrow** or **Next Monday** in the details. The time and duration stay the same. |
| Navigate | Click the month heading to jump to a date. **Today** returns to the current date. Page through **Month**, **Week**, **Day** and **Agenda**. Click a date number or `+N` to see the full day. |
| Scroll across months or weeks | Turn on **Continuous scroll** at the bottom right (↕ on narrow screens). Use a wheel, trackpad or touchscreen, or drag empty space vertically. A light outline marks the current month or week. |
| Review your workload | The **Today** tab separates overdue tasks from tasks due today. **No date** collects unscheduled tasks. **Agenda** groups the month by day. |
| Find a task | Filter by list or search titles, descriptions and `#tags`. The plugin shows all lists by default and lets you select several at once. Enable **Show completed** to include closed tasks. |
| Open a note | Double-click a title or choose **Open note** in the details. A checkbox task takes you to its line in the source note. |
| Use the keyboard | Focus a title. **Space** toggles details, **↑ / ↓** browse tasks, **Tab** enters details and **Enter** opens the note. **Esc** cancels the active edit, then closes details. |
| Complete or reopen | Check the box to finish. Enable **Show completed** and uncheck a local or DAV task to reopen it. If a Dida365 task cannot be unchecked, reopen it in Dida365 and sync. |

### Lists, subtasks and checklists

**Where do new tasks go when I double-click the calendar?** **New in** shows the destination and sync status. Filtering to one list makes it the destination. Otherwise, new tasks use the default for the current sync method. Change it under **Settings → KotaraCal → General → Default list**. If the destination is marked **Hidden**, adjust the filter to see the new task. You can switch lists before saving. Changing the default leaves existing tasks in place.

- **Create a list.** Click the **+** beside the list filter or run **New list**. Once connected to Dida365, choose **Local** or **Dida365** under **Save to**. Select a list you created and click the pencil to rename it or change its color. Saving updates a Dida365 list immediately.
- **New list preferences.** Under **General → Sync for new lists**, choose **Ask each time** (default), **Follow service** or **Local only**. **Follow service** preselects Dida365 when selected and connected. Otherwise it preselects Local. You can change the choice before saving. This setting applies only to new lists. Connect each DAV collection separately.
- **Move a task.** Click the list name in task details to move it between local lists or between Dida365 lists. Check the whole group before moving a task with parents or children.
- **Subtasks.** Use **Add subtask** for work that needs its own date, priority or note. Subtasks can have children of their own. Choose a parent in the same list, or select **None · Top-level task** to detach a subtask.
- **Checklists.** For small steps that belong to one task, expand **Checklist** in the editor to add, remove or check off items. Checklist items have no separate notes.

**Visible task levels** applies to every view. Top-level tasks count as level 1. The default is 2 levels. Choose 1–5 levels or **Expand all**. Click the arrow beside a task to expand or collapse it. Searches expand matching results.

In **Month**, **Week**, **Day**, **Agenda** and **Today**, an undated subtask appears under its nearest scheduled ancestor. It remains in **No date** and adds no extra overdue count. Drag it to another day to give it a separate date.

### Language, hotkeys and appearance

- Settings save individually. An error appears beside the affected control, so you can still change other settings. Connecting an account or expanding sync requires confirmation.
- In Obsidian Canvas on mobile, tap the calendar icon on the right toolbar to open KotaraCal. On short screens, look beside the top of the toolbar. The **Open calendar** command is also available.
- KotaraCal follows Obsidian’s language by default. To choose Simplified Chinese or English, change **Settings → KotaraCal → Interface language**, then reload the plugin or restart Obsidian.
- **Alt+K** opens the calendar or returns to its existing tab by default. Custom shortcuts take priority. Search for **KotaraCal** in **Settings → Hotkeys** to change or remove this shortcut, or assign shortcuts for month, week, today's tasks and lists.
- Under **Views and hotkeys**, choose **Match Obsidian**, **Lagoon**, **Wisteria**, **Warm sand**, **Midnight** or **Silver**. Pick a PNG, JPG, WebP, GIF, AVIF or SVG from your vault and adjust **Background opacity**. The image stays local. Clear the path to restore the theme background.

## CCF submissions

**The submission calendar is optional and starts off.** Enable **Settings → KotaraCal → Views and hotkeys → CCF A/B/C submission calendar** to browse offline. The directory covers 386 conferences and 291 distinct journals across ten fields in the [seventh CCF directory, corrected April 9, 2026](https://www.ccf.org.cn/Academic_Evaluation/By_category/2026-03-31/870181.shtml). Cross-listed journals appear once. **Selecting venues only controls calendar visibility.** Following a specific round and confirming creates one ordinary task for that round.

**Show or hide deadlines.** Click the switch beside **CCF**, or slide left to hide and right to show. The calendar remembers this choice. Hiding the overlay keeps followed tasks in their list and leaves weekly refresh unchanged. Turning off CCF in settings removes the controls and pauses refresh and deadline tracking. Selections and notes stay saved. Existing tasks still sync according to their list settings.

1. **Choose venues.** Click **CCF** on the calendar or **Venues & updates** in settings. The calendar starts with A and B venues. Add C venues as needed. Select multiple options in each group, or leave it empty to match all. For example, select A and C, choose **Conferences**, and select **Artificial intelligence** and **Computer networks** to find A and C conferences in either field. Narrow the results further by date or calendar selection.
   - Filtering and **Clear filters** affect only the directory. **Select results** adds every match to the calendar. **Deselect results** removes the matches. Both keep other selections and include results beyond the current batch.
   - To keep just the matches, choose **Select only results** and confirm. This clears other selections and turns off **Show newly listed venues**. Your venue notes are kept.
2. **Check dates.** Click a deadline for its round, source time zone, device time when available and the call for papers. All 386 conference entries have at least one dated call. **Past** shows the most recent verified record, which may predate the last edition. Dates stay in their original year. Uncheck **Show historical dates** to hide them. Conference review intervals run from the submission deadline to the decision. Selecting either or both APWeb and WAIM shows each joint round once.
3. **Browse journals.** Dated rounds and special issues appear on the calendar. Check each call for invitation or conference extension requirements. First decisions can include desk screening. Decisions after review are labeled separately. Filter by **Journals** and **Undated**, then expand an entry for review information, author guidance or a venue note. Confirmed rolling submissions and closed titles have separate labels.
4. **Take notes.** Double-click a deadline to create or open a Markdown note in the `CCF/` subfolder of your task notes folder. Rounds for one venue and year share a note with the rank, fields, dates, review details and sources. Write under **My notes**. Reopening from the submission calendar refreshes only the generated section and preserves it if you edited it yourself.

### Follow a deadline

Open a round in the calendar details or venue directory, click **Follow deadline**, then check the date and destination before confirming. The new task uses only public call details. Following a deadline does not upload venue notes. The destination is a dedicated **CCF** list for the active sync method. Switching services leaves existing tasks in their original lists.

- **Local use** creates or reuses a CCF list on this device.
- **Dida365** reuses a CCF list with sync enabled. If the list is missing, the first confirmation creates it online, even in **Manual only** mode.
- **CalDAV or WebDAV** requires a connection named CCF. Connect an existing dedicated VTODO calendar for CalDAV or a dedicated folder for WebDAV. Use the same address on your phone.

When the data changes, the plugin updates the original task for the same edition and round. It keeps the current date if you edited it manually, a conflict exists or the round is unclear. Tasks and date changes follow the list’s sync settings. In **Manual only** mode, choose **Sync now**. If you need an alarm, set one separately and check your phone’s notification settings.

Open **CCF → Following** to review tasks and date warnings. **Stop following** ends deadline tracking and keeps the task and any cloud copy. To delete it, use the task’s own list.

### Update submission data

When you first follow a conference, you can enable weekly checks. You can also choose **CCF → Data & updates → Refresh conferences** to download [CCFDDL’s public conference data](https://github.com/ccfddl/ccf-deadlines/blob/main/worker/mcp/README.md) at any time. Journal data ships with the plugin. To update it separately, choose **Import journal data** and select a complete local [`ccf-journals.json`](src/ccf-journals.json) at least as recent as your current data. It replaces all journal deadlines and review information. **Use bundled data** resets both datasets and turns off weekly updates. See the [privacy notice](PRIVACY.md).

[Supplementary calls and archives](src/ccf-official.json) ship with the plugin. A refresh keeps these records if a date is pending and replaces an entire edition when new dates arrive. Some times and time zones may be source defaults. **Check the organizer’s or publisher’s latest call before submitting.**

## Task notes

Local tasks and lists are stored in the plugin’s data file, usually `.obsidian/plugins/kotaracal/data.json` in your vault. Tasks can exist without Markdown files. Back up both the plugin data and your linked notes to preserve your local calendar.

When you first open a task note, KotaraCal creates it in `KotaraCal/` if needed. Duplicate filenames get a number. Change **Task notes folder** to create notes elsewhere. Existing notes stay in place. Syncing a standalone task by itself creates no file.

To use an existing note, open it and run **Link this note to an existing task**. Select an unlinked task. KotaraCal adds properties and keeps the note body intact. A note that contains linked checkboxes cannot also represent a whole task.

**Links between task notes.** With **Create notes for parents and subtasks** on (the default), opening or linking a task note creates missing notes for the immediate parent and direct children. Open one of those notes to continue to the next level. Turn the setting off to maintain links only between existing notes. These links live in note properties and stay out of task descriptions.

You can rename or move a note. KotaraCal finds it by task ID. Changing a task’s title leaves its filename alone. Avoid `#`, `^`, `|`, `[` and `]` in linked paths.

### Choose a description source

| Source | What appears in the task description |
| --- | --- |
| Note body, the default for notes created by the plugin | All Markdown outside the properties, including links and checkbox text. Linked attachments stay local. Clearing the body clears the description. |
| Property, the default for manually linked notes | Only the `k-content` property supplies the description. Put a short summary there to keep personal writing in the note body. |

Both modes sync task fields such as titles and dates. **Syncing a list sends the description to Dida365 or the corresponding DAV server. Other list members may see it.** Changes on the server can also update your notes.

**Description source for new notes** affects future notes only. For a single note, select **Note sync** in task details, compare the two texts and choose which one to keep. Before replacing a nonempty body with a different task description, KotaraCal saves a copy in the same folder. Switching to property sync keeps the body locally and cannot retract earlier uploads.

### Note properties

KotaraCal fills in the YAML properties at the top of the note. New and newly linked notes default to `k-`. To use a different prefix, go to **Settings → KotaraCal → Note property prefix**. Enter `todo-` and press Enter or leave the field. New notes will use `todo-id`, `todo-title` and related keys. Existing notes keep their own prefixes. Property names do not affect the sync format on Dida365, CalDAV or WebDAV.

When KotaraCal can identify a direct upgrade from 0.10.0 and finds eligible `kotaracal-` notes, it offers a one-time conversion. Keeping existing names also preserves sync. To check later, run **Review older task note prefixes**. If you confirm, KotaraCal backs up the notes and renames the old task properties to `k-`. It skips conflicts and unsaved edits. Update any queries and templates that rely on old names.

| Property | Use |
| --- | --- |
| `k-title` | Required task title. |
| `k-status` | 0 open, 2 completed, -1 abandoned. Change 0 to 2 to complete the task. |
| `k-priority` | 0 none, 1 low, 3 medium, 5 high. |
| `k-start`, `k-due` | Use `2027-03-12` for all-day tasks or `2027-03-12T09:30` for timed tasks. Match both formats. Clear a value with `""`. |
| `k-tags` | A YAML list such as `["work", "review"]`. Use `[]` to clear. |
| `k-description-mode`, `k-content` | Description source and property text. Use **Note sync** to switch modes. |
| `k-parent`, `k-children` | Generated links to the direct parent and children. Change the hierarchy in the task editor. |
| `k-id`, `k-project`, `k-repeat`, `k-timezone` | KotaraCal manages identifiers, lists, repeat rules and time zones. Avoid editing IDs by hand or copying task properties into another note. |

Timed tasks display in device-local time to the minute. All-day tasks use the task’s time zone. **The YAML end date for a multi-day all-day task is exclusive.** To display a task on March 12 and 13, choose March 13 as the last day in the editor. The note will show an end date of March 14. A single all-day task can have just a start date.

## Connect a server

**Connections and sync → Two-way sync method** defaults to **Local use** before you connect a service. No account is required. Switching back to **Local use** stops both automatic and manual task sync. Before connecting, read the [privacy notice](PRIVACY.md). For a first test, use a private list and fictional tasks. Select **Connections and sync → Automatic sync interval → Manual only** to control when sync begins.

**Only one service syncs at a time.** If several were active before upgrading, you start in **Local use**. Your connections are kept. Choose Dida365, CalDAV or WebDAV. Automatic sync and **Sync now** cover only lists set to **Sync** on that service, including lists hidden by a calendar filter. Local lists stay on this device unless you transfer them.

If several services were active before the upgrade, KotaraCal starts in **Local use** and asks you to choose one to resume. For example, while WebDAV is selected, edits to Dida365 tasks stay in your vault until you switch back to Dida365 and sync.

When a single calendar filter would override the restored default, switching methods resets the filter to **All lists**. You can still select a single list afterward to create tasks there.

When you switch methods, KotaraCal shows the default for new calendar tasks and the sync status of [Markdown checkboxes](#markdown-checkboxes). Your connections and per-list settings stay the same. No tasks move or get deleted. Switching back to a service restores its sync scope and follows your automatic or manual settings. Paused lists stay paused. To pause just one list, choose **Pause sync** for it in **Manage lists**.

Automatic sync defaults to every five minutes and also runs at startup, when you save a connection and after edits. Automatic mode also checks enabled lists on the selected service when the network returns or Obsidian comes back to the foreground. Complete any pending consent review first. In **Manual only** mode, choose **Sync now**. Token verification, connection tests, creation or editing of Dida365 lists, confirmed transfers or merges into Dida365 and confirmed deletions of synced tasks still contact the relevant service immediately.

### Connect Dida365

1. Sign in to the [Dida365 web app](https://dida365.com/webapp/). In **Profile → Settings → Account & security → API token**, [create and copy a personal token](https://help.dida365.com/articles/7464976698707017728). Keep it private and use the same Dida365 account for this vault.
2. Choose **Dida365** under **Settings → KotaraCal → Connections and sync → Two-way sync method**. Paste the token into **API token** and click **Verify and connect**. If a previous connection is available, you can choose **Reconnect with saved token** instead. The plugin verifies the token with a read-only check of your lists and Inbox through the Dida365 Open API.
3. If prompted, check the number of notes using body sync, the checkbox scope and the destination list before confirming. To send summaries only, cancel and choose **Sync k-content only** for new notes. Review **Note sync** separately for existing notes.
4. Create a task in the Dida365 **Inbox** or another enabled Dida365 list. Save it and sync. In manual mode, choose **Sync now**. Change its date in Dida365, then sync the calendar to check the result.

**First connection.** The plugin starts with **All, including new lists** and lets you change the selection. Choose **Match local lists next** to review destinations for existing local lists. Skip this step to leave local tasks in place.

### Manage lists

**Each method remembers its own default list.** **Local use** starts with **Local inbox**. Dida365, CalDAV and WebDAV each ask once when a list first becomes available to sync. Pick a synced list or keep new tasks local by default. To change your choice later, go to **General → Default list** while that method is selected.

KotaraCal recommends the Dida365 **Inbox** if it syncs. When you first enable Dida365, you can also hide an empty local inbox.

When you switch back, KotaraCal restores your previous choice if the list still exists. If it’s paused or disconnected, you’ll see that it isn’t syncing. If the list is gone, KotaraCal won’t automatically choose another cloud list. Check the destination under **General → Default list**.

Open **Settings → KotaraCal → Connections and sync → Manage lists**. Local, Dida365 and DAV lists appear in one table. **Use the dropdown on the right to control sync. Use the checkboxes on the left to select lists for a merge.** If a list’s dropdown is disabled, select its service under **Two-way sync method** first. **Sync now** leaves local tasks in place.

**Choose Pause sync for a temporary break.** Previously paused lists stay paused. **Local only (delete cloud tasks)** deletes tasks from Dida365 after a separate confirmation. The deletion also affects other devices.

| Goal | Steps |
| --- | --- |
| Pause or resume a Dida365 or DAV list | Choose **Pause sync** to keep tasks on both sides and stop exchanging changes. Switch back to **Sync** to include pending changes the next time you sync that service. DAV lists offer these two options only. |
| Keep Dida365 tasks locally and delete cloud copies | Choose **Local only (delete cloud tasks)** on the Dida365 row. Review the list and affected tasks before confirming. See the steps below. |
| Send a local list to Dida365 | Select and connect Dida365 and choose **Sync** in that row. Choose whether to create a matching list or merge into an existing one, then choose **Confirm and sync**. If a list has the same name, check the destination or use **Merge** in the table header to pick one explicitly. |
| See new tasks in the Dida365 mobile app | Choose **Dida365** under **Two-way sync method**, set its **Inbox** to **Sync** and choose it under **General → Default list**. Select **All lists** in the calendar. Check **New in** and the sync status before saving. |

Local lists display **Local only** by default. Keeping this setting does not delete cloud data. If you chose individual lists at setup, set new lists created in other Dida365 clients to **Sync** as needed. Dida365 lists created in the plugin are enabled automatically.

**Local only (delete cloud tasks)**

Sync and review your tasks first. Follow any prompts to resolve conflicts, pending edits or Markdown checkbox tasks. Choosing **Local only (delete cloud tasks)** requires a separate confirmation.

- **Kept on this device.** The plugin makes a local backup first. Your tasks stay in a local list, and you can still open their original notes. Future edits no longer sync to Dida365.
- **Deleted from Dida365.** The plugin checks tasks individually. The plugin requires a matching local copy of each supported field. It stops deletion if it detects details it cannot keep, such as reminders, attachments, comments or checklist dates. The API can omit details. Review and back up important information in Dida365 first. To stop syncing temporarily, choose **Pause sync**.
- **Kept in Dida365.** The list and any history you haven’t downloaded stay in place. If a subtask cannot be verified, its parent also stays in Dida365.

Deletions affect other devices and members of shared lists. A conflict or interruption stops deletion. The plugin does not undo completed deletions or retry automatically on reconnect. Check Dida365 for remaining tasks.

**Import again.** Reconnecting your account doesn’t automatically import this list. To sync remaining or newly added Dida365 tasks, find the row marked **Dida365 · No longer syncing**, choose **Import again…** and confirm. In manual mode, then choose **Sync now**. Your local copy stays in place, so tasks may appear twice.

**Merge lists**

1. Check one or more lists on the left. The **Merge** button beside the select-all checkbox in the table header shows how many lists you selected. Click it to open the confirmation dialog.
2. Choose a destination. The first eligible Dida365 list is the default when available. If the destination is also checked, it stays in place and receives tasks from the other lists. Tasks with matching titles remain separate.
3. Check the sources, task counts and destination and choose **Confirm merge** or **Merge and sync**. Only the Dida365 lists involved in a merge sync immediately, even in **Manual only** mode. Other Dida365 lists follow their usual sync settings. Back up your data and check sharing permissions first. Shared list members may see descriptions, including full note bodies in body mode.

Local lists can merge into another local list or a Dida365 list. Local-to-local merges stay in the vault. The plugin updates note links, keeps the files and removes empty custom local source lists after a successful transfer. The built-in **Local inbox** is emptied or hidden. If a local source was your default list, the destination becomes your new default.

An enabled Dida365 list can only merge into another enabled Dida365 list. Only tasks synced to this device and reviewed for the merge move. The original cloud list and any history outside your cache stay in Dida365. If new tasks appear there, sync and review again before merging. You can pause or resume individual DAV lists. DAV lists are excluded from merging. For interrupted transfers or conflicts, check **Review** at the bottom of the calendar.

**Task history.** Open tasks have no date cutoff. **Completed task history** defaults to 90 days, with options from 7 days to 2 years. The plugin checks the full range on first sync, after range changes, once a day and on manual sync. The plugin also checks the full range when it detects a reconnection. Other automatic checks cover the past 7 days.

**Disconnect or reconnect.** Click **Disconnect Dida365** in the Dida365 settings panel to clear the saved token. Local tasks, notes and remote data stay intact. The plugin keeps your default list. Edits to disconnected Dida365 tasks stay local until you reconnect the same account and set those rows to **Sync**. If the plugin cannot verify the original account, check it yourself before confirming. Use a separate vault for another account.

### Connect CalDAV or WebDAV

| Method | Prepare on the server | What syncs |
| --- | --- | --- |
| WebDAV | A dedicated folder such as `https://example.org/dav/kotaracal/` | Each task uses a `kotaracal-<UUID>.json` file. The Android app uses the same format. |
| CalDAV | A calendar collection that supports `VTODO`, such as `https://example.org/calendars/me/tasks/` | Tasks only. Calendar events (`VEVENT`) are excluded. Parent links use `RELATED-TO`. |

1. Choose **CalDAV** or **WebDAV** in **Settings → KotaraCal → Connections and sync → Two-way sync method**. Select **Connect list** or **Manage lists → Add list**. Each connection maps a collection or folder to one list. You can sync multiple lists on the same service.
2. Enter a list name, the direct HTTPS URL, your username and an app password. Omit credentials, query parameters and fragments from the URL. The plugin allows HTTP only for loopback tests on your own device.
3. Select **Test read access** and check the host and task count. The test reads the resource list and cannot verify write access. Review the scope and note body information, check the consent box and select **Save and enable**.
4. Choose this DAV list when creating a task. In manual mode, click **Sync** at the bottom of the calendar. **Manage lists** shows errors and lets you pause or resume each list. **Disconnect** forgets its credentials and keeps local tasks, notes and server data. Reconnect with the same URL and username.

Tasks added offline to a DAV list upload the next time that list syncs successfully. Each sync checks all task resources in enabled collections on the selected service, including completed tasks, without a date cutoff.

The server must support HTTP Basic authentication, strong ETags and conditional writes. Task files are readable on the server. CalDAV pauses sync for a list if a resource contains several tasks, a recurrence override or an unsupported time zone. Other clients may ignore KotaraCal’s custom checklist field. The plugin preserves repeat rules without generating future occurrences.

### Sync with Android

Back up important data. In Obsidian, create a sample task such as “Test book club” in a connected list and sync it. In the Android app, open **Lists**, create an **empty list** and tap **Connect**. The first sync uploads tasks already in that phone list.

| Method | Match the destination on Android |
| --- | --- |
| Dida365 | Enter a personal API token for the same Chinese Dida365 account in the native dialog. Tap **Load lists** and select the existing list or Inbox that contains the sample task. |
| CalDAV | Enter the same HTTPS task calendar URL, username and app password. **Test read** checks task data and parent links. |
| WebDAV | Enter the same dedicated HTTPS folder URL, username and app password. **Test read** reads the resource list. |

Review the destination, task counts and pending deletions, then tap **Sync now**. Rename the sample task on your phone, tap **Sync** and confirm. Sync Obsidian again and check the title.

**The two clients have different sync scopes.** A sync on Android covers only the selected list. For Dida365 the phone imports open tasks and the past 90 days of completions. The history response may include completed tasks from other lists, which the app filters out locally. In the plugin, select the same service as the list on your phone and set that list to **Sync** under **Connections and sync → Manage lists**. [Review Android data handling](PRIVACY.md#android-app).

On Android, create a new list to change services, destinations or accounts. Existing lists stay bound to their original source. List names, device reminders and login details stay on each device. Change the completion status of recurring Dida365 tasks in Dida365. If task creation is unconfirmed, check Dida365 before retrying to avoid duplicates.

The clients exchange tasks without sharing the vault or the plugin’s `data.json`. Avoid concurrent writes to a single plugin cache from multiple devices.

## Markdown checkboxes

**Native Markdown checkboxes** is off by default. The plugin remembers the on/off setting, destination list and approved scope separately for Dida365, CalDAV and WebDAV. **The first time you enable checkbox sync on each service, choose and confirm a destination.** The default for calendar tasks doesn’t apply here.

Connect the service and select one Markdown file or a folder including subfolders. Set **List for new checkbox tasks** and use **Count tasks** to preview the selection locally. Check the path, task count and estimated uploads before enabling **Two-way sync with the selected list**.

All services share the **Checkbox scan scope** and **Task notes folder** settings. Use separate folders when possible. For example, scan `Journal/` and save new task notes in `KotaraCal/`. You cannot scan the task notes folder itself or a location inside it. Scanning a parent folder skips the task notes subfolder.

```markdown
- [ ] Plan a trip 📅 2027-03-12
  - [ ] Pick a train
    - [x] Check the timetable
```

- **Scope.** All standard checkboxes with titles are included, even `[x]`, `[X]` and tasks added later. The scanner skips frontmatter, code blocks, the task notes folder and linked task notes, including notes with older and custom prefixes. Surrounding paragraphs stay out of task descriptions.
- **Two-way edits.** Titles, completion state and `📅 YYYY-MM-DD` dates sync both ways. Double-click a task to open its line. KotaraCal preserves indentation, trailing tags and block IDs. Extra fields such as priority and description stay in the calendar and the target list.
- **Hierarchy and markers.** Indentation defines parent links. Reparenting on the server leaves the original paragraphs in place. Each linked line gets a hidden `<!-- kotaracal-task:… -->` marker. Keep it when moving a task and remove it from copies meant to become new tasks.
- **Switch services.** **Local use** pauses scanning and checkbox sync. Switching back resumes checkbox sync if it was on and the approval is still valid. Only newly imported checkboxes go to the current destination. Existing tasks stay linked to their original lists, so switching services won’t upload them again.
- **Review changes.** If the scan scope, task notes folder or destination changes, or the destination is no longer available, review the scope and destination before enabling sync again. KotaraCal won’t automatically send tasks to another list.
- **Pause or delete.** Disabling the feature or narrowing the scope pauses the affected links. Removing a line leaves its server task intact. Deleting the remote task leaves the line intact. Check **Review** before unlinking a missing task.

## Deletion and backups

Select **Delete** in the details or the trash icon beside a subtask. Before deleting a parent, review its descendants and move any subtasks you want to keep out of the group. KotaraCal deletes children first. Sync first if some subtasks have not loaded. A partial failure cannot undo completed deletions.

Under **Linked notes when deleting tasks**, choose **Ask each time** (default), keep the file, move it into the **Archived** subfolder or use the vault trash. For synced Dida365 and DAV tasks, KotaraCal verifies deletion on the server before handling linked notes. Deleting a local note leaves the remote task intact. Deleting a checkbox task keeps the original note and line.

**Review sync issues.** If the server cannot find a task, first check whether the list was closed or your access changed. Choose **Remove local record and keep note** to keep the file. If you choose **Delete note and record (not recommended)**, check the displayed path before confirming. KotaraCal backs up the record and note locally, moves the entire note to the vault trash and removes that local record. Cloud tasks and subtasks are left intact. This action requires a linked note and is unavailable for checkbox tasks.

**Review unmatched notes** lists notes with a task ID that has no match in the current calendar. Tasks in **No date** are already in the calendar and have no schedule yet. If a task may still be waiting to sync, sync first and scan again. The scan never imports notes or changes cloud tasks.

Select one or more notes, choose an action and confirm. Filtering clears the selection on any notes that become hidden.

- **Skip this time** leaves the file in place. It will appear in the next scan if still unmatched.
- **Move to the Archived subfolder** keeps the note and its properties in the original folder’s archive. Future scans skip this folder.
- **Move to Obsidian trash** moves the file to the vault trash. You can restore it manually before emptying the trash.

Recovery copies made before batch changes or deletions live in `.obsidian/plugins/kotaracal/backups/` and may contain entire notes. Keep that folder and `data.json` private. Back up the vault separately. Local copies cannot undo server deletions. See the [privacy notice](PRIVACY.md) for retention and recovery instructions.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| Conflicting edits | The plugin can merge edits to different fields. Start, end, time zone and repeat rules form a group. For competing changes to the same group, compare versions in **Review** at the bottom of the calendar. On Android, sync again after choosing a version. |
| A new task is missing in the Dida365 mobile app | Check that **Two-way sync method** is set to **Dida365**. Check the task’s list. Switching your default won’t upload an existing local task. To transfer a local list, choose **Sync** in **Manage lists** and confirm a destination. For Dida365 tasks, make sure the row is set to **Sync** and use **Sync now** in manual mode. |
| Interrupted sync or missing task | Sync again and verify the list, permissions and task status. When a task disappears from the server, the plugin keeps its local content. Check **Review** before taking action. |
| Note or checkbox sync paused | For checkboxes, check that sync is on for the selected service and the scope and destination are still valid. Check for duplicate IDs, invalid properties, missing line markers or edits during sync. Run **Rescan Markdown checkboxes** or select **Check notes** in settings. |
| Long description or HTTP 413 | If Dida365 rejects the request or KotaraCal detects possible truncation, compare versions in **Review**. Each DAV task file is limited to 4 MiB. The server may have a lower limit. Use property sync to send a summary. |
| Collection too large | The plugin accepts DAV listings up to 16 MiB and 10,000 responses. The folder itself and unrelated files may count toward the limit. Split the collection into dedicated folders. |
| HTTP 401 or 403 | Check the Dida365 API token or DAV username and app password. Verify read and write access to the list. |
| HTTP 409 or 412 | The server version may have changed. Sync and compare before submitting again. |

## Build from source

Get the project from [GitHub](https://github.com/little-by/obsidian-kotaracal) or [Gitee](https://gitee.com/kotar/obsidian-kotaracal). Use Node.js 22 and npm from the project root.

```sh
npm ci
npm run release
```

`npm run release` type-checks the project, builds the plugin and demo, runs the tests and writes the installation archive, sources, offline preview and checksums into `dist/`. Use `npm run dev` to watch changes, `npm run check` to run the checks or `npm run preview` to generate just the demo. The Android app builds separately. See the [release guide](RELEASING.md).

## License and feedback

[MIT](LICENSE) covers the project’s own code. See [third-party notices](THIRD_PARTY_NOTICES.md) for components and services. To report a rights concern, follow the [rights reporting process](DISCLAIMER.md#rights-reports-and-takedowns). Keep identity documents, authorization letters, credentials and private notes out of public issues.

## Support KotaraCal

If KotaraCal helps you plan your day, you can buy me a coffee. Donations are optional. All KotaraCal features are free. Any fees for external accounts or hosting depend on your provider.

| WeChat Appreciation | [Buy Me a Coffee](https://buymeacoffee.com/little_by) |
| :---: | :---: |
| <img src="branding/wechat-appreciation.jpg" width="164" alt="Scan with WeChat to support the author"> | <a href="https://buymeacoffee.com/little_by"><img src="branding/buy-me-a-coffee.png" width="164" alt="Scan to visit little_by on Buy Me a Coffee"></a> |
