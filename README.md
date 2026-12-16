<img src="logo.svg" width="76" alt="">

# KotaraCal

English · [简体中文](README.zh-CN.md) · [Privacy](PRIVACY.md) · [Disclaimer](DISCLAIMER.md) · [Rights reports](DISCLAIMER.md#rights-reports-and-takedowns) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Plan tasks in an Obsidian calendar. Click to edit details or double-click to open a linked Markdown note. Use the calendar offline without an account.

**User guide** — Open **Settings → KotaraCal → User guide** or find **KotaraCal: Open user guide** in the command palette. Try the example in **Notes & tasks** to compare note body and property sync. The example never reads your notes or changes sync settings.

A fresh install starts with **local lists**. For cross-device sync, connect a **CalDAV** or **WebDAV** list. KotaraCal for Android can sync tasks manually through the same dedicated WebDAV folder.

![KotaraCal month view with sample tasks](preview/english.png)

**Try it offline.** Open the standalone `preview.html` in a browser. Find it in the release files or build it with `npm run preview`. The bilingual demo uses sample data and resets on refresh. It has no access to your vault or connected services.

## Install or upgrade

1. Use Obsidian **1.11.4 or later**. Extract the installable `dida-calendar-0.8.1.zip` into your vault’s `.obsidian/plugins/` directory. Substitute your own configuration directory if you use one.
2. Check that `main.js`, `manifest.json`, and `styles.css` are directly inside `.obsidian/plugins/dida-calendar/`.
3. Restart Obsidian. Enable **KotaraCal** in **Settings → Community plugins**. Open the calendar from the ribbon or search for **KotaraCal** in the command palette.

**Upgrading from an earlier version?** The plugin ID is still `dida-calendar`. Back up the vault, disable the plugin, replace only the three files above, and enable it again. Keep `data.json` and the existing folder name to preserve your settings and sync history.

**Changes in 0.8.0.** The default plugin disables the previous Dida365 connection. The original account’s lists and tasks stay out of the calendar and are never forwarded to DAV. The vault and secret storage retain the original data, credentials and sync history. Open existing notes directly from the file explorer. Ordinary offline drafts from vaults with no prior account connection or sync history appear in **Local inbox**. Keep the existing `dida-` properties and checkbox markers for compatibility. The source retains the original integration. See the [disclaimer](DISCLAIMER.md).

**Language.** KotaraCal follows Obsidian by default. Chinese locales use Simplified Chinese and all other locales use English. To override this, choose **Interface language** in KotaraCal settings, select **Save settings**, then reload the plugin or restart Obsidian. Switching languages leaves your tasks, list names, and existing note paths intact. Previously saved sync messages may keep their original language until the next sync.

## Connect your lists

To work offline, use **Local inbox** or create a local list. To sync tasks, choose **WebDAV** or **CalDAV** in **Settings → KotaraCal → Two-way sync method**. This selector changes the settings panel only. You can keep several lists connected. Choose the intended list when creating a task.

**Check the destination before you sync.** Set **Default list** for new calendar tasks and **List for new checkbox tasks** for new imports. Connecting a DAV list or changing the default leaves local tasks in place. Existing tasks cannot move from a local list to DAV or between DAV lists. Tasks created offline in a DAV list upload on the next successful sync. New task notes in DAV lists default to body mode. The whole Markdown body, including links and checkboxes, can become visible to other list members. For private writing, set **Description source for new notes → Sync dida-content only** and review existing notes individually under **Note sync**.

Read the [privacy notice](PRIVACY.md). For a first test, save **Automatic sync → Manual only** before connecting, then sync a fictional task to a private list. Automatic sync defaults to every five minutes and also runs on startup and after edits. Connection tests and confirmed deletions of synced DAV tasks contact the relevant service immediately, even in manual mode.

### CalDAV or WebDAV

Each connection maps one existing calendar collection or dedicated folder to one list.

| Method | Server URL | Scope |
| --- | --- | --- |
| CalDAV | Full URL of a calendar supporting `VTODO`, such as `https://example.org/calendars/me/tasks/` | Tasks only. Calendar events (`VEVENT`) are excluded. A resource containing several tasks, a recurrence override or an unsupported time zone stops sync for that list. |
| WebDAV | Full URL of a dedicated folder you created, such as `https://example.org/dav/kotaracal/` | One `kotaracal-<UUID>.json` file per task. Other files and the rest of the vault stay outside this sync. |

1. Select **Connect list** or **Manage lists → Add list**. Enter a list name, the direct HTTPS URL, your username and an app password for HTTP Basic authentication. Use HTTP only for loopback tests on your own machine, such as `localhost`. Omit credentials, query parameters and fragments from the URL.
2. Select **Test read access** to list resources without writing. Check the host and task count. This test cannot verify write access. Review the task and note body disclosure, tick the consent box and select **Save and enable**. Changes on the server can also update your notes. In manual mode, click **Sync**.
3. In **Manage lists**, check the last sync and any errors, or pause and resume one list. **Disconnect** clears its saved credentials and keeps local tasks, notes and server data. Use **Reconnect** with the same URL and username to restore the link.

The server must provide strong ETags and honor conditional writes. KotaraCal checks the resource version before replacing or deleting it. If a version changes, sync again and review the result. Treat task files on shared servers as plaintext. CalDAV links subtasks using `RELATED-TO`. Other clients may ignore KotaraCal’s custom checklist field.

### Sync with KotaraCal for Android

1. Create an empty WebDAV folder for one list, separate from your vault. Connect it to the plugin as described above.
2. In KotaraCal for Android, configure the corresponding list with the same HTTPS folder URL and an account with read and write access. The folder determines which tasks sync. List names are labels.
3. Add a fictional task to the WebDAV list in Obsidian. Sync the plugin, then sync manually on Android. Edit the title on Android, sync the phone, then sync in Obsidian to check the result.

The clients exchange tasks through the server. Keep `data.json` and your vault out of the shared folder. With body sync enabled, a task description includes the whole Markdown body. Use a private folder for your first test. Avoid concurrent writes to the same plugin cache.

## Use the calendar

| Action | How |
| --- | --- |
| Create a task | Double-click a blank area in **Month** or **Week**, click a date’s **+**, or choose **New task**. A single click on blank space closes the details. |
| Navigate | Click the month heading to jump to a date. Use the arrows to page through **Month**, **Week**, **Day**, or **Agenda**. The **Today** button between the arrows returns to the current date. |
| Scroll across months or weeks | Toggle **Continuous scroll** at the bottom right, shown as ↕ on narrow screens. Use a wheel, trackpad, touchscreen, or drag a blank area vertically. A light outline marks the current month or week. Toggle again to return to pages. |
| See everything on a date | Click the date number or `+N`. On narrow screens, open the day to edit or check off tasks. |
| Review your workload | The **Today** tab separates overdue tasks from today’s tasks. **No date** collects unscheduled tasks. **Agenda** groups the current month by day. |
| Find a task | Filter by list, search titles, descriptions, or `#tags`, and enable **Show completed** to include closed tasks. |
| Reschedule | On desktop, drag an open task to another date to keep its time and duration. The pencil opens the full editor. |
| Edit in place | Click a task, then its title, date, list, priority, or tags. **Today**, **Tomorrow**, and **Next Monday** preserve the time and duration. You can also set an all-day or timed range. |
| Browse with the keyboard | Focus a task title. Press **Space** to toggle details, **↑ / ↓** to browse, and **Tab** to enter the details. **Esc** cancels the active edit, then closes the details. |
| Open a note | Double-click the title, press **Enter** on a focused title, or choose **Open note** in the details. Checkbox tasks take you to the original line. |
| Finish or delete | Check the box to complete a task. Enable **Show completed** and uncheck it to reopen the task. Use **Delete** in the details or the trash icon beside a subtask. Review the [deletion rules](#delete-tasks-and-handle-linked-notes) first. |

### Hotkeys and appearance

In [Settings → Hotkeys](https://help.obsidian.md/hotkeys), search for **KotaraCal**. Assign individual shortcuts to the calendar, month, week, today’s tasks, and lists. These commands reuse an open calendar tab. The plugin assigns no default shortcuts.

Under **Views and hotkeys**, choose **Match Obsidian**, **Silver**, **Lagoon**, **Wisteria**, **Warm sand**, or **Midnight**. Silver keeps a light gray grid and cool blue accents even in a dark workspace. Choose a PNG, JPG, WebP, GIF, AVIF, or SVG from the vault and adjust **Background opacity**. Clear the path to restore the theme background. KotaraCal saves the vault-relative path and keeps the image local.

## Lists, subtasks, and checklists

Create a local list with **New list** beside the filter or in the command palette. Choose a color and optionally make the list the default for new tasks in this vault. Select a list you created and click the pencil to rename or recolor it. Canceling a task draft leaves a newly created list in place. To use a remote collection, connect a DAV list in settings.

To move a task between local lists, click the list name in task details. For a hierarchy, check the root task and descendants before confirming.

- **Subtasks** have separate IDs, dates, priorities, and notes. Use **Add subtask** at any level or choose a **Parent task** from the same list. Select **None · Top-level task** to detach a subtask. KotaraCal prevents cycles. DAV sync processes parents before children. For missing parents or invalid relationships, check **Review**.
- **Visible task levels** applies to every view. Choose 1–5 levels or **Expand all**. The default is two levels, counting the root as one. Use the arrow beside a task to expand or collapse it. If a day cell is full, the last arrow opens that day.
- **Dates** determine where subtasks appear. An unscheduled child appears under its nearest scheduled ancestor and stays in **No date**. It adds no extra overdue count. Drag it to a date to give it its own schedule. A child with its own date appears on that date even if the parent is absent.
- **Checklist** items belong to one task. Expand **Checklist** in the editor to add, remove, edit, or check items. KotaraCal merges changes by item ID and creates no separate notes for these items.

## Link tasks and notes

Double-click an ordinary task to create its note on first use. **Note folder** defaults to `KotaraCal/` for new installations and upgrades from the old default folder. Existing files stay in place and custom folder settings carry over. Duplicate filenames get a number. Syncing an unrelated standalone task creates no note.

To use an existing note, open it and run **Link this note to an existing task**. Select an unlinked task. KotaraCal preserves the note’s contents and adds task properties. A note with linked checkbox tasks cannot also represent a whole task.

**Create notes for parents and subtasks** is on by default. Opening or linking a note creates any missing notes for the immediate parent and direct children. Open one of those notes to continue to the next level. Turn the setting off to maintain links only between existing notes. These links live in note properties and stay out of task descriptions.

You can move or rename notes. KotaraCal tracks them by `dida-id` and updates links as names and relationships change. Changing a task title leaves the filename alone. Avoid `#`, `^`, `|`, `[`, and `]` in linked paths. Never edit an ID by hand or duplicate a note’s task properties.

### Choose what goes into the description

| Mode | What syncs |
| --- | --- |
| **Sync note body** | The full Markdown body outside the properties, including link and checkbox text. Linked attachments stay local. Clearing the body clears the task description. For DAV lists, confirm the upload scope before using this mode. |
| **Sync dida-content only** | The `dida-content` property holds the description. Use it for a short summary while keeping the body private. Older notes and manually linked notes start in this mode. |

Changing the default affects future notes only. For one linked note, choose **Note sync** in task details or run **Choose how this note syncs with its task description**. Compare the two versions and choose which one to use. KotaraCal backs up a nonempty body in the same folder before replacing it with a different task description. Switching to property sync preserves the body locally. It cannot retract earlier uploads.

### Markdown properties

| Property | Meaning |
| --- | --- |
| `dida-title` | Required task title. |
| `dida-parent`, `dida-children` | Generated links to the direct parent and children. Change the parent in the task editor. |
| `dida-description-mode`, `dida-content` | Description source and property text. Use **Note sync** to switch modes. |
| `dida-status` | 0 open, 2 completed, −1 abandoned. Change 0 to 2 to complete a task. |
| `dida-priority` | 0 none, 1 low, 3 medium, 5 high. |
| `dida-start`, `dida-due` | Use `2026-12-12` for all-day dates or `2026-12-12T09:30` for timed tasks. Use matching formats at both ends. Clear a value with `""`. |
| `dida-tags` | A YAML list such as `["work", "review"]`. Use `[]` to clear tags. |
| `dida-id`, `dida-project`, `dida-repeat`, `dida-timezone` | Managed by KotaraCal. Change editable fields through the task editor. |

Timed tasks display in device-local time to the minute. All-day tasks follow the task’s time zone. **The end date in a note is exclusive for all-day ranges.** A start of December 12 and an end of December 14 display on December 12 and 13. In the editor, select December 13 as the inclusive end. A single all-day task needs only a start date.

## Sync Markdown checkboxes

This feature is **off by default**. Connect a private DAV list first. Under **Native Markdown checkboxes**, select one Markdown file or a folder including subfolders and choose that DAV list as the destination. **Count tasks** previews the scope locally. Review the path, task counts and estimated new uploads before enabling **Two-way sync with the selected list**. Confirm again if you change the scope, destination list or excluded task notes folder. New checkboxes added later in the approved scope are included. Automatic sync can start on save. In manual mode, click **Sync** to upload.

```markdown
- [ ] Plan a trip 📅 2026-12-20
  - [ ] Pick a train
    - [x] Check the timetable
```

- All standard checkboxes with titles in scope are included, even `[x]` and `[X]`. The scanner skips frontmatter, code blocks, the task notes folder, and notes linked by `dida-id`. Surrounding paragraphs stay local. The chosen list applies only to newly imported checkboxes.
- The title, completion state, and `📅 YYYY-MM-DD` date sync both ways. KotaraCal updates the matching line, preserving indentation, trailing tags, and block IDs. Extra fields such as priority and description stay in the calendar and the selected service.
- Indentation creates parent and child tasks. DAV sync processes parents first. Changing indentation updates the parent. Reparenting on the server updates the calendar and leaves the original paragraphs in place.
- Each imported line gets a hidden `<!-- dida-task:… -->` marker. Keep it when moving a task and remove it from a copy meant to become a new task. Use **Rescan Markdown checkboxes** and **Review** to investigate missing or duplicate markers.
- Unchecking a task updates its status on the next DAV sync. If the two versions differ, sync and check **Review**.
- Disabling the feature or narrowing its scope pauses excluded links. Removing a line leaves its remote task intact. Deleting the cloud task leaves the line intact. Use **Review** to unlink a missing task after checking it.

## Delete tasks and handle linked notes

**Confirming deletion removes a synced task from its remote list immediately, even in manual mode.** Check the title, linked notes, and descendants. Move any subtasks you want to keep out of the hierarchy first. KotaraCal requires confirmation for loaded descendants, deletes the deepest ones first, and stops on failure. Completed deletions cannot be rolled back automatically. If the server has additional subtasks, sync and review the full group first. Deleting a recurring task can affect future occurrences.

Under **Linked notes when deleting tasks**, choose **Ask each time** (default), keep the file, move it into an `Archived` subfolder beside the original, or move it to Obsidian trash. You can override the action in the confirmation dialog. For synced tasks, KotaraCal waits for cloud deletion to succeed before acting on the file. A checkbox task keeps its line and note and stops syncing.

If a task disappears from its remote list, check the remote folder and its permissions. Confirm what happened in **Review** before acting on the note. Deleting a local file leaves the cloud task in place. Open the task again to recreate its note. Run **Review orphaned task notes** to inspect older unmatched files individually.

### Local recovery copies

Before batch changes and deletions, KotaraCal can save task data and complete affected Markdown files, including private paragraphs, under `.obsidian/plugins/dida-calendar/backups/`. Keep a separate backup of the vault. See [storage and recovery](PRIVACY.md) for retention and safe recovery. Restoring local text cannot undo a remote deletion.

## Sync scope and troubleshooting

Every sync checks the complete resource listing for each enabled DAV list, including completed tasks. No date cutoff applies. Completed tasks appear on their scheduled dates. For undated ones, enable **Show completed** in **No date**. The plugin uses polling. A change becomes visible on another device after both have synced.

| Situation | What to do |
| --- | --- |
| Conflicting edits | KotaraCal merges changes to separate fields using the last synced values. Start, end, time zone, and recurrence form one group. If both sides change the same group, use **Review** in the footer to choose a version. |
| Interrupted sync | Reconnect and sync again. Check the task title, description and status before creating another copy. Use **Review** to compare versions if the same identifier has different content. |
| Note sync paused | Check for duplicate IDs, invalid properties, or a second edit during sync. Fix the issue and sync again. To relink a retained note, back it up before removing any obsolete `dida-` properties. |
| Long description or HTTP 413 | The plugin limits each DAV task resource to 4 MiB, including formatting and all fields. The server or another client can have lower limits. Use property sync for a short summary. |
| Collection too large | DAV listings are limited to 16 MiB and 10,000 response entries. The folder itself and unrelated files can count toward this limit. Use a separate folder per list. |
| HTTP 401 or 403 | Check the DAV username, app password and permissions. |
| HTTP 409 or 412 | The remote resource may have changed. Sync and compare before submitting again. |

The plugin can store repeat rules but does not generate future occurrences in the calendar. Keep independent backups of important notes and protect the whole vault, including the plugin’s `data.json` and `backups/` directory.

## Development

Use Node.js 22 and npm from the project root.

```sh
npm ci
npm run check
npm run preview
npm run release
```

`npm run check` type-checks the project, builds the plugin and preview, and runs automated tests with simulated APIs and in-memory vaults. Use `npm run dev` for watch mode or `npm run preview` to rebuild only the standalone demo. See the [Release guide](RELEASING.md) for packaging and publication on GitHub and Gitee.

Test with fictional data in a private collection using the Android steps above. For a conflict test, use manual mode, give one task two different titles on the two devices, sync the phone first and the plugin second, and check that **Review** offers a choice.

## License

[MIT](LICENSE) covers the project’s own code. See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled components and external services.

To report potential infringement, see [Rights reports and takedowns](DISCLAIMER.md#rights-reports-and-takedowns). The maintainer will review reports and promptly correct, replace, remove or withdraw affected material when confirmed. Keep identity documents, authorization letters and private data out of public issues.

## Support KotaraCal

If KotaraCal helps you plan your day, you can [buy me a coffee](https://buymeacoffee.com/little_by) or visit [my page on 面包多](https://mbd.pub/o/author-bW6UlW5qaA==). Support is optional. All features are free to use.

<a href="https://buymeacoffee.com/little_by"><img src="branding/buy-me-a-coffee.png" width="180" height="180" alt="Scan to visit little_by on Buy Me a Coffee"></a>
