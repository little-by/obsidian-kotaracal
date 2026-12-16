# KotaraCal privacy notice

English · [简体中文](PRIVACY.zh-CN.md) · [User guide](README.md) · [Disclaimer](DISCLAIMER.md)

Applies to the default KotaraCal 0.8.1 Obsidian plugin and its offline demo. **You can use the calendar offline.** The standalone demo runs in your browser with sample tasks. It cannot access your vault or connected services. A background image selected in the demo stays on the page. Reloading or switching languages resets the demo.

## Where data goes

The plugin has no developer-operated relay, analytics or advertising service. The maintainers receive no credentials, notes, tasks or usage reports through the plugin. A public issue, screenshot or recording can still disclose whatever you include in it. Use fictional data and omit tokens, DAV URLs, usernames, passwords, headers, names, paths, notes and cache files.

**Local lists** stay in this vault. Connecting a DAV list or changing the default list does not move existing local tasks.

**Upgrading from a previous version.** The default plugin disables the Dida365 connection. It does not read the old token or send sync requests to that service. Keep the prior account’s cache, linked notes and stored credentials private. This update does not revoke tokens, erase data on the service or forward that account’s tasks to DAV. The source still contains the earlier integration.

**CalDAV and WebDAV** are optional. Each DAV task goes to its own list. The configured DAV server receives your username and app password through HTTP Basic authentication, including during **Test read access**. Use a trusted HTTPS server. HTTP is allowed only for loopback tests. The plugin writes plaintext task data on the server. Administrators and anyone with read access to the collection may see descriptions and synced note bodies.

| When | What the plugin does |
| --- | --- |
| Testing a DAV list | Requests resource names and version tags (ETags) for the selected collection. The test writes no tasks. A folder listing can include unrelated filenames. |
| Syncing a DAV list | Reads task resources and sends changes. CalDAV uses `VTODO` tasks and excludes events. WebDAV uses only `kotaracal-<UUID>.json` files in the selected folder. Neither uploads the whole vault. |
| Syncing tasks | Reads and updates the tasks on a list, including identifiers, titles, descriptions, dates, times, time zones, priorities, tags, repeat rules, completion, parent relationships and checklist items. Members of shared lists may see the synced content. |
| Syncing a linked note | Uses the task properties and your choice of description source. **Body sync sends all Markdown outside the properties**, including link targets, embedded references, private comments and checkbox text. **Property sync** uses only `dida-content` for the description. The plugin does not upload linked attachment files, background images or generated parent and child link properties. |
| Including Markdown checkboxes | Reads the selected file or folder and its subfolders locally. It can create tasks from eligible lines, including completed ones. Titles, dates, completion and nesting become task data. Surrounding paragraphs are excluded from checkbox uploads. |
| Deleting synced DAV tasks | Sends confirmed operations to the relevant service immediately, even with automatic sync disabled. |

A local path, secret or personal detail typed **inside synced text** can travel with that text. Check both the source and the destination list before confirming. An Android client connected to the same WebDAV folder can read its tasks and any synced note bodies. Use a separate dedicated folder for each list.

## Storage and recovery

The plugin uses the vault’s configuration directory, normally `.obsidian/`. It does not add its own encryption to notes, the task cache or backups. If another tool syncs your vault or device, it can copy these files elsewhere.

- **Credentials.** Obsidian SecretStorage holds each DAV list’s full URL, username and app password. Disconnecting clears the selected connection’s stored credentials. Revoke exposed credentials with the relevant provider.
- **DAV metadata.** The plugin’s `data.json` stores list names, host, a hash of the protocol, URL and username, resource filenames, ETags, sync status and cached task data. Local metadata and task files can identify you even without the password.
- **Task data.** `plugins/dida-calendar/data.json` under the configuration directory holds settings, list names, cached tasks, descriptions, sync history, conflicts, pending edits and note or checkbox paths. The cache can retain entries hidden from the calendar. Linked notes contain task properties. Synced checkbox lines get a hidden identifier.
- **Recovery copies.** The plugin can create JSON snapshots in `plugins/dida-calendar/backups/` before bulk changes and deletions. A snapshot can contain task data and **complete Markdown files**, including private text never uploaded. The plugin keeps up to five snapshots per operation type. Replacing a nonempty note body with a task description can also create a separate Markdown copy beside the note. That copy is outside the JSON retention limit.

Keep the `<!-- dida-private-body-backup -->` comment at the top of a Markdown recovery copy. It tells the checkbox scanner to skip the file even if you rename it. Store recovered content outside the approved checkbox scope when it should stay private.

To recover text, disable the plugin and make a separate copy of the affected files. Open the snapshot in a **local** JSON viewer. Check `createdAt` and `reason`, then find the note by its `path` in `files`. Compare its `source` text with the current note. Copy back only what you need. Avoid duplicating task IDs or checkbox markers. Review the remote list separately before resuming sync in manual mode. A local copy cannot undo changes on the service. Keep an independent vault backup.

## Your controls

- Review the task and note body scope before enabling each DAV list. Canceling during setup preserves the previous settings. Canceling during sync pauses automatic retries for this session until you click **Sync** or save settings again. For private writing, use **Sync dida-content only** for new notes. For an existing note, choose **Note sync** in task details. Changing the default leaves existing notes unchanged.
- Checkbox sync starts off. Confirm the scope and estimated imports before enabling it. Confirm again if you change the path, destination list or excluded task notes folder. Later additions within that scope may sync too. Disabling the option pauses sync and leaves existing tasks and notes in place.
- Choose **Manual only** to turn off periodic, startup and edit-triggered sync. The default automatic interval is five minutes. Use **Manage lists** to pause individual DAV lists. Disconnect each service or list to stop new authenticated requests. These changes do not retract previous uploads.
- To remove local records, disconnect first, back up pending work and disable the plugin. You can then remove unneeded snapshots, Markdown copies and, if you intend to reset settings and task history, `data.json`. Removing that cache loses pending edits and sync history. Review linked notes, checkbox markers, trash and other backup systems separately. Manage remote records with the relevant service.
