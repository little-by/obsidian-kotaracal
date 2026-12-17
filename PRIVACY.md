# KotaraCal privacy notice

English · [简体中文](PRIVACY.zh-CN.md) · [User guide](README.md) · [Disclaimer](DISCLAIMER.md)

KotaraCal 0.9.0 works offline in Obsidian without an account. **Tasks in local lists stay in your vault.** Connecting a CalDAV or WebDAV list or changing your default list does not upload tasks from local lists.

The plugin has no developer-operated relay, analytics or advertising service. The maintainers receive no credentials, notes, tasks or usage reports through the plugin. The standalone plugin demo, `preview.html`, uses fictional tasks and cannot access your vault or connected services. A background image selected in the demo stays on that page. Reloading or switching languages resets the examples.

## Before connecting a service

Each synced list connects directly to the DAV server you specify. Choose a trusted HTTPS address and a dedicated folder or task calendar for each list. The plugin allows HTTP only for local loopback tests.

**Test read access sends your username and app password** to the server using HTTP Basic authentication. The plugin requests resource names and version tags (ETags) from the selected collection. This can include unrelated filenames. The test uploads no tasks.

HTTPS protects data in transit. The plugin writes readable task files on the server. Administrators and anyone with read access may see descriptions and synced note bodies. An Android client connected to the same task calendar or folder can read them too.

## Where data goes

| Action | What the plugin sends or receives |
| --- | --- |
| Sync a list | CalDAV handles `VTODO` tasks and excludes calendar events. WebDAV handles `kotaracal-<UUID>.json` task files in the dedicated folder. Each task syncs only with its own list. |
| Edit a task | Identifiers, title, description, dates, times, time zone, priority, tags, recurrence rules, completion, parent relationships and checklist items. |
| Sync a note body | New task notes use body sync by default. **All Markdown outside the frontmatter** becomes the description, including link targets, embedded references, comments and checkbox text. |
| Sync the description property | Only `kotaracal-content` becomes the description. The body stays local. Both modes sync task fields such as the title and dates. |
| Include Markdown checkboxes | The plugin scans the selected file or folder and subfolders locally. Eligible lines, including completed tasks, can sync titles, dates, completion and nesting. Checkbox sync excludes surrounding paragraphs. |
| Delete a synced DAV task | The plugin sends a confirmed deletion to the server immediately, even in **Manual only** mode. |

Task sync excludes the rest of the vault, linked attachment files, background images and generated parent and child link properties. **Private details typed into synced text travel with it.** Check the description, destination list and folder permissions before confirming.

## Your controls

- **Choose a description source.** In **Settings → KotaraCal**, select **Sync kotaracal-content only** for new notes to keep their bodies private. For an existing note, use **Note sync** in task details. Changing the default leaves existing notes unchanged.
- **Limit checkbox sync.** This option starts off. Review the source, destination list and estimated import count before enabling it. New checkboxes within that scope may sync later. Changes to the path, target list or excluded task notes folder require another confirmation. Disabling the option pauses sync and keeps existing notes and tasks.
- **Choose when to sync.** Automatic sync runs every five minutes by default and can also run at startup and after edits. To decide when to perform the first sync, select **Manual only** under **Automatic sync** and save before connecting a list. Connection tests and confirmed remote deletions still contact the server immediately.
- **Review or pause.** Check the scope of tasks and descriptions before enabling each DAV list. Canceling setup discards unsaved settings. Canceling a sync review pauses automatic retries for the session until you choose **Sync now** or save settings again. Use **Manage lists** to pause or disconnect individual lists. These controls cannot retract data already uploaded.

## Storage and recovery

Paths below are relative to the vault configuration directory, usually `.obsidian/`. The plugin adds no encryption to notes, the task cache or recovery copies. Vault sync, cloud storage and device backups can copy these files elsewhere.

| Location | Contents |
| --- | --- |
| Obsidian SecretStorage | Each DAV list’s full URL, username and app password. Disconnecting clears the saved credentials for that list. Revoke exposed passwords with the service provider. |
| `plugins/kotaracal/data.json` | Settings, list names, host, a hash of protocol, URL and username, resource filenames, ETags, cached tasks, descriptions, conflicts, pending edits, sync history and linked file paths. This data can identify you even without a password. |
| Markdown files | Task notes carry `kotaracal-` properties. Synced checkbox lines have hidden identifiers. |
| `plugins/kotaracal/backups/` | JSON snapshots before batch operations and deletions. A snapshot can contain task data and **complete Markdown files**, including private text never uploaded. The plugin keeps up to five snapshots per operation type. |

Replacing a nonempty note body with a task description can create a separate Markdown copy beside the note. These copies fall outside the JSON retention limit. Keep the `<!-- kotaracal-private-body-backup -->` comment at the top so the checkbox scanner can skip the file even if you rename it. Keep recovered private text outside the approved checkbox scope.

To recover text, disable the plugin and make a separate copy of the affected files. Open the snapshot in a local JSON viewer. Check `createdAt` and `reason`, then locate the note by its `path` in `files`. Compare its `source` with the current note. Restore only what you need to avoid duplicating task IDs or checkbox markers. Check the remote list before resuming sync manually. Local recovery copies cannot undo changes on the server. Keep an independent vault backup.

To clear local records, back up pending work, disconnect lists and disable the plugin before removing snapshots or Markdown copies. Removing `data.json` resets settings and discards cached tasks, pending edits and sync history. Review linked notes, checkbox markers, trash and other backups separately. Manage remote records with the relevant provider.

## Android app

The Android 0.2.1 development build supports manual sync of CalDAV tasks and WebDAV files per list. The published Android 0.1.1 test APK supports WebDAV only. The app does not read your Obsidian vault.

- **Test read** sends your credentials directly to the chosen server over HTTPS. WebDAV reads the resource list. CalDAV also downloads task content and validates its format and parent links. Neither test uploads tasks or verifies write access.
- **Sync now** exchanges tasks in both directions for the selected list and applies pending deletions. The first sync also uploads existing tasks from that phone list. Back up first. To receive tasks only on the first sync, start with an empty list.
- **Local storage** includes tasks, conflicting copies, list bindings, sync metadata and your calendar view preference. If you choose to remember your login, the app encrypts your URL, username and password using an Android Keystore key. **Forget login** keeps list bindings and tasks. Uninstalling the app or clearing its storage can erase unsynced changes.

## Public feedback

Use fictional examples in reports, screenshots and recordings. Omit DAV addresses, usernames, passwords, request headers, names, paths, private notes, caches and backups from public issues. For rights or privacy concerns, see [Rights reports and takedowns](DISCLAIMER.md#rights-reports-and-takedowns).
