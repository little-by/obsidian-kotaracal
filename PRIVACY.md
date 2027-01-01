# KotaraCal privacy notice

English · [简体中文](PRIVACY.zh-CN.md) · [User guide](README.md) · [Disclaimer](DISCLAIMER.md)

KotaraCal works offline in Obsidian without an account. **Tasks in local lists stay in your vault by default.** Connecting Dida365, CalDAV or WebDAV or changing your default list does not upload tasks from local lists.

The plugin has no developer-operated relay, analytics or advertising service. The maintainers receive no credentials, notes, tasks or usage reports through the plugin. The standalone plugin demo, `preview.html`, uses fictional tasks and cannot access your vault or connected services. A background image selected in the demo stays on that page. Reloading or switching languages resets the examples.

## Before connecting a service

**The plugin syncs one service at a time.** Under **Connections and sync → Two-way sync method**, the default **Local use** stops both automatic and manual task sync. Choose Dida365, CalDAV or WebDAV to sync only the lists set to **Sync** on that service. Switching keeps your connections and per-list settings without moving or deleting tasks. Switching back restores the previous sync scope and follows your automatic or manual settings. Paused lists stay paused.

### Dida365

If you disconnected your account, reconnect it to resume syncing. When you choose **Verify and connect**, **Verify and replace token** or **Reconnect with saved token**, the plugin sends the token directly to `api.dida365.com` in an HTTPS request header and reads your lists and Inbox to verify the connection. The response may include tasks in your Inbox. Verification uploads no tasks. Use the same personal account for this vault. See the [Dida365 privacy notice](https://dida365.com/privacy?language=zh_cn) for how the service handles data.

**Lists to sync.** The plugin defaults to **All, including new lists** when you connect Dida365. In **Connections and sync → Manage lists**, use the dropdown on the right of each row. Dida365 lists offer **Sync**, **Pause sync** and **Local only (delete cloud tasks)**. DAV lists have **Sync** and **Pause sync**. Local lists can stay **Local only** or switch to **Sync**. The checkboxes on the left only select lists for merging.

With a custom selection, enable new lists created in other clients manually. The plugin automatically enables Dida365 lists you create in KotaraCal, including those created during transfers. Your calendar filter and default destination for new tasks have no effect on the sync scope.

**New tasks.** Each of the four methods remembers its own default list. **Local use** starts with **Local inbox**. Each service asks once when a list first becomes available to sync. You can keep new tasks local by default. Switching methods shows the default destination for new calendar tasks and the checkbox sync status. Existing tasks stay in place. Filtering the calendar to one list gives that list priority.

When you switch back, KotaraCal restores a paused or disconnected list and warns that it isn’t syncing. If the list is gone, KotaraCal won’t automatically choose another cloud list. When you first enable Dida365, you can also hide an empty local inbox.

**New lists.** New lists default to **Ask each time**. **Follow service** preselects Dida365 when selected and connected. Otherwise it preselects Local. You can also choose **Local only**. Check the destination before saving.

**Transfers and merges.** Choose **Match local lists next** when first connecting Dida365. Later, set a local list to **Sync** and confirm whether to create a matching Dida365 list or merge into an existing one. **Sync now** leaves local lists in place. To merge one or more lists, check them in **Manage lists**, choose **Merge** in the table header and review the destination. Local-to-local merges stay in your vault. Confirming a merge into Dida365 in **Manage lists** immediately syncs only the Dida365 lists involved, even in **Manual only** mode. Other Dida365 lists follow their usual settings. **Sync now** covers all enabled lists on the selected service.

An enabled Dida365 list can only merge into another enabled Dida365 list. The merge moves reviewed tasks already synced to this device between lists in Dida365. The original cloud list and history outside the local cache stay in place. If new tasks appear, sync and review again before merging. DAV lists are excluded from merges.

Transfers and merges can include open and completed tasks and their descriptions. In body mode, a description includes the full body of the linked note. **Members of a shared list may see this content.** Before confirming, check list permissions, descriptions and note sync settings. Markdown checkbox sync has a separate scope and confirmation step.

**API responses may contain more tasks than the app saves.** The plugin reads the account’s list directory to display the choices. Both clients may access `/project/inbox/data` to verify the account. This can return Inbox tasks even if the Inbox is unselected. The history endpoint `/task/completed` can return completions from several lists on the account. The plugin filters these responses, excludes tasks outside the selected scope from imports and keeps local edits from being sent to paused lists. [Android](#android-app) syncs a single selected list at a time.

### CalDAV and WebDAV

Each DAV list connects directly to the server you specify. Choose a trusted HTTPS address and a dedicated folder or task calendar for each list. The plugin allows HTTP only for local loopback tests.

**Test read access sends your username and app password** to the server using HTTP Basic authentication. The plugin requests resource names and version tags (ETags) from the selected collection. This can include unrelated filenames. The test uploads no tasks.

HTTPS protects data in transit. The plugin writes readable task files on the server. Administrators and anyone with read access may see descriptions and synced note bodies. An Android client connected to the same task calendar or folder can read them too.

### CCF submission calendar (Obsidian plugin)

The calendar and weekly refresh are both off by default. Enabling the calendar lets you browse, search and select venues offline without an account. Importing `ccf-journals.json` reads a local file and replaces all journal deadlines and review information on your device. Opening external links to calls, directories or journal sources takes your browser to those sites.

Choosing **Refresh conferences** or enabling **Refresh conferences weekly** lets the plugin download the [complete public conference dataset](https://ccfddl.com/conference/allconf.json) via HTTPS GET. Everyone requests the same file. The plugin filters it locally and sends no account details, credentials, tasks, notes, searches or venue selections. As with any web request, CCFDDL may see the IP address, request time and standard request headers. See [CCFDDL’s description of the data source](https://github.com/ccfddl/ccf-deadlines/blob/main/worker/mcp/README.md).

Weekly refresh runs independently of task sync, including with **Local use** or **Manual only** selected. You can enable weekly checks when you first follow a conference. While the plugin is active and online, it may fetch immediately if there is no download yet or the last successful update was at least seven days ago. Failed downloads can retry later. Disable weekly refresh under **CCF → Data & updates** to stop automatic requests. **Use bundled data** discards downloaded conference data and imported journal data and disables weekly refresh.

**Following and task sync.** Selecting venues only controls local calendar visibility. When you choose **Follow deadline** and confirm, the plugin creates one ordinary task from public details such as the venue, round, classification, date and call link. Following does not upload CCF venue notes. Members of a shared list may learn about your research interests from the task. Personal details you later add to the task description also sync with that list.

The task goes into a dedicated CCF list for the active sync method. **Local use** keeps it on the device. With Dida365, confirming may check existing lists online. Creating a new list contacts Dida365 immediately, even in **Manual only** mode. CalDAV and WebDAV use an existing connected calendar or folder named CCF. Switching services does not copy tasks. Tasks and date changes for the same edition and round sync according to their list settings.

The switch beside **CCF** on the calendar only hides the deadline overlay. Turning off CCF in settings pauses refresh and deadline tracking and keeps your preferences, cache and notes. Choosing **Stop following** under **Following** ends tracking for that round. These actions leave existing tasks and their normal sync in place. To delete a task, use its list.

## Where data goes

| Action | What the plugin sends or receives |
| --- | --- |
| Sync Dida365 | The plugin reads lists, open tasks and completed tasks. The default history window is 90 days and can be changed in settings. Creating, renaming or recoloring a Dida365 list updates the service immediately. |
| Sync a DAV list | CalDAV handles `VTODO` tasks and excludes calendar events. WebDAV handles `kotaracal-<UUID>.json` task files in the dedicated folder. Each task syncs only with its own list. |
| Refresh CCF conferences | The plugin downloads public conference data from `ccfddl.com` without sending venue selections or followed rounds to CCFDDL. |
| Follow a deadline | Only confirmed rounds become tasks. A cloud CCF list receives the task and subsequent date changes according to task sync settings. |
| Edit a task | Identifiers, title, description, dates, times, time zone, priority, tags, recurrence rules, completion, parent relationships and checklist items. |
| Sync a note body | New task notes use body sync by default. **All Markdown outside the frontmatter** becomes the description, including link targets, embedded references, comments and checkbox text. |
| Sync the description property | Only the description property (`k-content` by default) becomes the description. The body stays local. Both modes sync task fields such as the title and dates. |
| Include Markdown checkboxes | The plugin scans the selected file or folder and subfolders locally. Eligible lines, including completed tasks, can sync titles, dates, completion and nesting. Checkbox sync excludes surrounding paragraphs. |
| Delete a synced task | When that service is active, the plugin sends confirmed deletions to it immediately, even in **Manual only** mode. |
| Choose **Local only (delete cloud tasks)** for a Dida365 list | The plugin reads Dida365 tasks to verify their contents. After a separate confirmation, it sends deletion requests only for tasks with complete, matching copies on this device. |

Task sync excludes the rest of the vault, linked attachment files, background images and generated parent and child link properties. **Private details typed into synced text travel with it.** Check the description, destination list and folder permissions before confirming.

## Your controls

- **Choose a description source.** In **Settings → KotaraCal**, select **Sync k-content only** for new notes to keep their bodies private. For an existing note, use **Note sync** in task details. Changing the default leaves existing notes unchanged.
- **Checkbox sync.** This is off by default. Dida365, CalDAV and WebDAV each have a separate on/off setting, destination list and approved scope. For each service, choose a checkbox destination, review the scope and estimated uploads, then confirm. The default for calendar tasks doesn’t apply. Only newly imported checkboxes go to the selected list. Switching services won’t move or reupload linked tasks.
- **Pause and resume scanning.** **Local use** pauses scanning and checkbox sync while keeping notes and tasks. Switching back resumes checkbox sync if it was on and the approval is still valid. All services share the scan path and task notes folder. If the scope or destination changes or the destination becomes unavailable, review the settings and enable sync again. KotaraCal won’t automatically send tasks to another list.
- **Choose when to sync.** Automatic sync runs every five minutes by default and can also run at startup, when you save a connection and after edits. In automatic mode, the plugin also checks for changes on the selected service when the network returns or Obsidian comes back to the foreground, unless a review is pending. In **Manual only** mode, choose **Sync now**. Token verification, connection tests, Dida365 list creation or edits, confirmed transfers or merges into Dida365 and confirmed remote deletions still contact the service immediately.
- **Pause individual lists.** In **Manage lists**, choose **Pause sync** to keep tasks on both sides and notes in your vault. Switch back to **Sync** to include pending changes the next time you sync that service. Previously paused lists stay paused. Updating the plugin does not trigger cloud deletion.
- **Local only (delete cloud tasks).** After a separate confirmation, the plugin makes a local backup and keeps your local tasks and notes. Future edits no longer sync to Dida365. The plugin requires a matching local copy of each supported field. It stops deletion if it detects details it cannot keep, such as reminders, attachments, comments or checklist dates. The API can omit details. Review and back up important information in Dida365 first. To stop syncing temporarily, choose **Pause sync**. The Dida365 list, undownloaded history and parents of unverified subtasks stay in place. **Deletion affects other devices and members of shared lists.** A conflict or interruption stops deletion. The plugin does not undo completed deletions or retry automatically. Check Dida365 for remaining tasks.
- **Import again.** Reconnecting your account doesn’t automatically import this list. To sync remaining or new Dida365 tasks, choose **Import again…** on the list’s row and confirm. Your local copy stays in place, so tasks may appear twice.
- **Disconnect Dida365.** This clears the saved token and stops syncing that account. The plugin keeps your default list. New tasks and edits in Dida365 lists stay local until you reconnect and set those lists to **Sync**. Checkbox sync targeting Dida365 turns off. The plugin retains the Inbox ID to check the account when reconnecting. Cached tasks, notes and remote records stay intact. To revoke the token, use your Dida365 account settings.
- **Review or pause.** Check the scope of tasks and descriptions before enabling each DAV list. Canceling a review discards that change. Other preferences save individually. Canceling a sync review pauses automatic retries for the session until you choose **Sync now** or confirm the affected sync change. Use **Manage lists** to pause or disconnect individual lists. These controls cannot retract data already uploaded.

## Storage and recovery

Paths below are relative to the vault configuration directory, usually `.obsidian/`. The plugin adds no encryption to notes, the task cache or recovery copies. Vault sync, cloud storage and device backups can copy these files elsewhere.

| Location | Contents |
| --- | --- |
| Obsidian SecretStorage | Your personal Dida365 API token and each DAV list’s full URL, username and app password. Disconnecting clears the corresponding credentials. Revoke exposed tokens and passwords with the service provider. |
| `plugins/kotaracal/data.json` | Settings, default list for each sync method, checkbox sync settings and approved scope for each service, list names, sync selection, unlinked list IDs, Dida365 Inbox ID, secret references, host, a hash of protocol, URL and username, resource filenames, ETags, cached tasks, descriptions, conflicts, pending edits, sync history and linked file paths. This data can identify you even without a password. |
| Markdown files | Task properties use `k-` by default. A vault can also contain previous and custom prefixes. Synced checkbox lines have hidden identifiers. |
| `plugins/kotaracal/backups/` | JSON snapshots before batch operations and deletions. A snapshot can contain task data and **complete Markdown files**, including private text never uploaded. The plugin keeps up to five snapshots per operation type. |

The plugin stores CCF venue selections, visibility, refresh preferences, updated datasets and links between tasks and followed rounds in `data.json`. When you stop following a round, the task retains its link so you can resume following. Opening a venue note creates a Markdown file under `CCF/` in the task notes folder, with sources, rank, dates, review information and any personal writing you add. Include these files and plugin data in your vault privacy and backup plans.

Replacing a nonempty note body with a task description can create a separate Markdown copy beside the note. These copies fall outside the JSON retention limit. Keep the `<!-- kotaracal-private-body-backup -->` comment at the top so the checkbox scanner can skip the file even if you rename it. Keep recovered private text outside the approved checkbox scope.

To recover text, disable the plugin and make a separate copy of the affected files. Open the snapshot in a local JSON viewer. Check `createdAt` and `reason`, then locate the note by its `path` in `files`. Compare its `source` with the current note. Restore only what you need to avoid duplicating task IDs or checkbox markers. Check the remote list before resuming sync manually. Local recovery copies cannot undo changes on the server. Keep an independent vault backup.

To clear local records, back up pending work, disconnect lists and disable the plugin before removing snapshots or Markdown copies. Removing `data.json` resets settings and discards cached tasks, pending edits and sync history. Review linked notes, checkbox markers, trash and other backups separately. Manage remote records with the relevant provider.

## Android app

The Android 0.4.0 test build supports manual two-way sync with Dida365, CalDAV or WebDAV. The app does not read your vault. It can receive any note text the plugin sends as a task description.

- **Dida365 connection.** The native dialog sends your personal token directly to `api.dida365.com` over HTTPS. To verify the account, the app reads the available lists and may also receive Inbox tasks. Loading the options uploads no tasks. Choosing one list or Inbox does not narrow the token’s permissions on the service.
- **Dida365 data.** The phone syncs only the selected list and imports its open tasks and the past 90 days of completions. It may look up older tasks in that list to check existing links or parent tasks. The app filters account verification and history results in memory and saves only the bound list’s tasks and related sync records. It does not import or write back tasks from other lists even if the responses include them.
- **CalDAV and WebDAV.** **Test read** sends your credentials directly to the chosen server over HTTPS. WebDAV reads the resource list. CalDAV also downloads task content and validates its format and parent links. Neither test uploads tasks or verifies write access.
- **Sync now** exchanges tasks for that list and applies pending deletions. The first sync uploads existing tasks from the phone list. Back up first and connect an empty list to start by downloading tasks. Opening the app or receiving a reminder does not start a sync.
- **Credentials.** Enter the token or DAV login in the native Android dialog. If you choose to remember it, the app encrypts it using AES-GCM and an Android Keystore key on this device. **Forget login** clears the saved credentials for the list and keeps the binding and tasks. Revoke a lost token or password with the provider.
- **Local storage.** The app stores tasks, conflicting copies, list bindings, sync records and calendar preferences in its private directory. For Dida365 it saves the remote list name, list ID and a binding hash based on the list ID and the account’s Inbox ID. If the service returns no distinct Inbox ID, the hash uses a token digest instead. Changing tokens then requires a new list. Credential encryption does not extend to the entire task store. Uninstalling the app or clearing storage can erase unsynced changes.

## Public feedback

Use fictional examples in reports, screenshots and recordings. Omit API tokens, DAV addresses, usernames, passwords, request headers, names, paths, private notes, caches and backups from public issues. For rights or privacy concerns, see [Rights reports and takedowns](DISCLAIMER.md#rights-reports-and-takedowns).
