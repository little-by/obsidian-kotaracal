# KotaraCal privacy notice

English · [简体中文](PRIVACY.zh-CN.md) · [User guide](README.md) · [Disclaimer](DISCLAIMER.md)

KotaraCal works offline in Obsidian without an account. **Tasks in local lists stay in your vault.** Connecting Dida365, CalDAV or WebDAV or changing your default list does not upload tasks from local lists.

The plugin has no developer-operated relay, analytics or advertising service. The maintainers receive no credentials, notes, tasks or usage reports through the plugin. The standalone plugin demo, `preview.html`, uses fictional tasks and cannot access your vault or connected services. A background image selected in the demo stays on that page. Reloading or switching languages resets the examples.

## Before connecting a service

### Dida365

A previously inactive connection stays inactive until you reconnect. When you choose **Verify and connect**, **Verify and replace token** or **Reconnect with saved token**, the plugin sends the token directly to `api.dida365.com` in an HTTPS request header and reads your lists and Inbox to verify the connection. The response may include tasks in your Inbox. Verification uploads no tasks. Use the same personal account for this vault. See the [Dida365 privacy notice](https://dida365.com/privacy?language=zh_cn) for how the service handles data.

**The plugin syncs your Inbox and all active task lists accessible to your account.** Calendar filters only change what you see. The first sync downloads eligible tasks and submits pending Dida365 changes. The plugin asks you to review the scope for note bodies and Markdown checkboxes separately. People sharing a list may see task descriptions.

**API responses may contain more tasks than the app saves.** Both clients may access `/project/inbox/data` to identify the account, which can return Inbox tasks. The history endpoint `/task/completed` can return completions from multiple lists on the account. The plugin imports completions within the scope above. [Android](#android-app) has a narrower scope.

### CalDAV and WebDAV

Each DAV list connects directly to the server you specify. Choose a trusted HTTPS address and a dedicated folder or task calendar for each list. The plugin allows HTTP only for local loopback tests.

**Test read access sends your username and app password** to the server using HTTP Basic authentication. The plugin requests resource names and version tags (ETags) from the selected collection. This can include unrelated filenames. The test uploads no tasks.

HTTPS protects data in transit. The plugin writes readable task files on the server. Administrators and anyone with read access may see descriptions and synced note bodies. An Android client connected to the same task calendar or folder can read them too.

## Where data goes

| Action | What the plugin sends or receives |
| --- | --- |
| Sync Dida365 | The plugin reads lists, open tasks and completed tasks. The default history window is 90 days and can be changed in settings. Creating, renaming or recoloring a Dida365 list updates the service immediately. |
| Sync a DAV list | CalDAV handles `VTODO` tasks and excludes calendar events. WebDAV handles `kotaracal-<UUID>.json` task files in the dedicated folder. Each task syncs only with its own list. |
| Edit a task | Identifiers, title, description, dates, times, time zone, priority, tags, recurrence rules, completion, parent relationships and checklist items. |
| Sync a note body | New task notes use body sync by default. **All Markdown outside the frontmatter** becomes the description, including link targets, embedded references, comments and checkbox text. |
| Sync the description property | Only the description property (`k-content` by default) becomes the description. The body stays local. Both modes sync task fields such as the title and dates. |
| Include Markdown checkboxes | The plugin scans the selected file or folder and subfolders locally. Eligible lines, including completed tasks, can sync titles, dates, completion and nesting. Checkbox sync excludes surrounding paragraphs. |
| Delete a synced task | The plugin sends a confirmed deletion to Dida365 or the corresponding DAV server immediately, even in **Manual only** mode. |

Task sync excludes the rest of the vault, linked attachment files, background images and generated parent and child link properties. **Private details typed into synced text travel with it.** Check the description, destination list and folder permissions before confirming.

## Your controls

- **Choose a description source.** In **Settings → KotaraCal**, select **Sync k-content only** for new notes to keep their bodies private. For an existing note, use **Note sync** in task details. Changing the default leaves existing notes unchanged.
- **Limit checkbox sync.** This option starts off. Review the source, destination list and estimated import count before enabling it. New checkboxes within that scope may sync later. Changes to the path, target list or excluded task notes folder require another confirmation. Disabling the option pauses sync and keeps existing notes and tasks.
- **Choose when to sync.** Automatic sync runs every five minutes by default and can also run at startup, when you save a connection and after edits. To control the first sync, select **Manual only** under **Automatic sync interval** before connecting a list. Token verification, connection tests, Dida365 list creation or edits and confirmed remote deletions still contact the service immediately.
- **Disconnect Dida365.** This clears the saved token and stops syncing that account. If your default list was on Dida365, the plugin switches to the local inbox. Checkbox sync targeting Dida365 turns off. The plugin retains the Inbox ID to check the account when reconnecting. Cached tasks, notes and remote records stay intact. To revoke the token, use your Dida365 account settings.
- **Review or pause.** Check the scope of tasks and descriptions before enabling each DAV list. Canceling a review discards that change. Other preferences save individually. Canceling a sync review pauses automatic retries for the session until you choose **Sync now** or confirm the affected sync change. Use **Manage lists** to pause or disconnect individual lists. These controls cannot retract data already uploaded.

## Storage and recovery

Paths below are relative to the vault configuration directory, usually `.obsidian/`. The plugin adds no encryption to notes, the task cache or recovery copies. Vault sync, cloud storage and device backups can copy these files elsewhere.

| Location | Contents |
| --- | --- |
| Obsidian SecretStorage | Your personal Dida365 API token and each DAV list’s full URL, username and app password. Disconnecting clears the corresponding credentials. Revoke exposed tokens and passwords with the service provider. |
| `plugins/kotaracal/data.json` | Settings, list names, Dida365 Inbox ID, secret references, host, a hash of protocol, URL and username, resource filenames, ETags, cached tasks, descriptions, conflicts, pending edits, sync history and linked file paths. This data can identify you even without a password. |
| Markdown files | Task properties use `k-` by default. A vault can also contain previous and custom prefixes. Synced checkbox lines have hidden identifiers. |
| `plugins/kotaracal/backups/` | JSON snapshots before batch operations and deletions. A snapshot can contain task data and **complete Markdown files**, including private text never uploaded. The plugin keeps up to five snapshots per operation type. |

Replacing a nonempty note body with a task description can create a separate Markdown copy beside the note. These copies fall outside the JSON retention limit. Keep the `<!-- kotaracal-private-body-backup -->` comment at the top so the checkbox scanner can skip the file even if you rename it. Keep recovered private text outside the approved checkbox scope.

To recover text, disable the plugin and make a separate copy of the affected files. Open the snapshot in a local JSON viewer. Check `createdAt` and `reason`, then locate the note by its `path` in `files`. Compare its `source` with the current note. Restore only what you need to avoid duplicating task IDs or checkbox markers. Check the remote list before resuming sync manually. Local recovery copies cannot undo changes on the server. Keep an independent vault backup.

To clear local records, back up pending work, disconnect lists and disable the plugin before removing snapshots or Markdown copies. Removing `data.json` resets settings and discards cached tasks, pending edits and sync history. Review linked notes, checkbox markers, trash and other backups separately. Manage remote records with the relevant provider.

## Android app

The Android 0.3.3 test build supports manual two-way sync with Dida365, CalDAV or WebDAV. The app does not read your vault. It can receive any note text the plugin sends as a task description.

- **Dida365 connection.** The native dialog sends your personal token directly to `api.dida365.com` over HTTPS. To verify the account, the app reads the available lists and may also receive Inbox tasks. Loading the options uploads no tasks. Choosing one list or Inbox does not narrow the token’s permissions on the service.
- **Dida365 data.** The phone syncs only the selected list and imports its open tasks and the past 90 days of completions. It may look up older tasks in that list to check existing links or parent tasks. The app filters account verification and history results in memory and saves only the bound list’s tasks and related sync records. It does not import or write back tasks from other lists even if the responses include them.
- **CalDAV and WebDAV.** **Test read** sends your credentials directly to the chosen server over HTTPS. WebDAV reads the resource list. CalDAV also downloads task content and validates its format and parent links. Neither test uploads tasks or verifies write access.
- **Sync now** exchanges tasks for that list and applies pending deletions. The first sync uploads existing tasks from the phone list. Back up first and connect an empty list to start by downloading tasks. Opening the app or receiving a reminder does not start a sync.
- **Credentials.** Enter the token or DAV login in the native Android dialog. If you choose to remember it, the app encrypts it using AES-GCM and an Android Keystore key on this device. **Forget login** clears the saved credentials for the list and keeps the binding and tasks. Revoke a lost token or password with the provider.
- **Local storage.** The app stores tasks, conflicting copies, list bindings, sync records and calendar preferences in its private directory. For Dida365 it saves the remote list name, list ID and a binding hash based on the list ID and the account’s Inbox ID. If the service returns no distinct Inbox ID, the hash uses a token digest instead. Changing tokens then requires a new list. Credential encryption does not extend to the entire task store. Uninstalling the app or clearing storage can erase unsynced changes.

## Public feedback

Use fictional examples in reports, screenshots and recordings. Omit API tokens, DAV addresses, usernames, passwords, request headers, names, paths, private notes, caches and backups from public issues. For rights or privacy concerns, see [Rights reports and takedowns](DISCLAIMER.md#rights-reports-and-takedowns).
