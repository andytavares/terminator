# Task Vault Extension

GTD+BuJo+PARA daily productivity system backed by the shared SQLite database.

## Features

- **Daily Log** — open the Task Vault tab to see today's tasks, events and notes
- **Quick Capture** — an OS-level global hotkey opens a floating overlay from any app
- **Projects Browser** — lists projects with stale detection
- **Inbox Processing** — the GTD clarify flow for inbox items
- **Recurring Tasks** — set daily/weekly/biweekly/monthly recurrence on any task. The engine keeps exactly one future open instance at all times.

## Alerts

Clicking a Vault alert opens what it is about, from a toast, the Alerts panel or macOS. `openInVault` (`src/navigation.ts`) finds where the task is now (`src/vault/locate.ts`) and sends the view that place: Inbox, a day, a project, an area or the Archive. Its detail opens there. A subtask opens its parent, and a deleted task opens today. A view raises its alerts with `notify` (`src/utils/notify.ts`), which goes through `task-vault:notify`, because a click handler cannot leave the view.

## Tools for agents

`src/agent-commands.ts` registers nine commands. Each is also a tool on the Terminator MCP server.

| Tool                  | Command                    |
| --------------------- | -------------------------- |
| `list_vault_tasks`    | `task-vault:list-tasks`    |
| `get_vault_task`      | `task-vault:get-task`      |
| `create_vault_task`   | `task-vault:add-task`      |
| `edit_vault_task`     | `task-vault:edit-task`     |
| `move_vault_task`     | `task-vault:move-task`     |
| `complete_vault_task` | `task-vault:complete-task` |
| `reopen_vault_task`   | `task-vault:reopen-task`   |
| `cancel_vault_task`   | `task-vault:cancel-task`   |
| `delete_vault_task`   | `task-vault:delete-task`   |

Task text is stored as given, so `@names` and `#123` in it are not tags. An edit changes only the fields passed, and null clears one. Listing today counts late tasks as today's and moves none of them. An edit that takes a task out of its only project or area puts it in the inbox. An unknown id fails with `No Vault task has the id "…"`.

## Areas: archive and restore

Archiving an area archives its projects and cancels its unfinished tasks, subtasks included. Each change is recorded with the status it replaced (table `area_archive_changes`). Restoring the area puts back exactly those statuses and nothing else. Tasks you cancelled and projects you parked or archived before stay as they were. Areas archived before this record existed are restored the old way. Their projects reactivate, and tasks cancelled at the archive time (directly in the area or its projects, not subtasks) reopen.

## Stale tasks

An unfinished task left on Today rolls over each day. It keeps its id, status, details and subtasks, and the earlier day keeps a migrated copy. `today_since` records when it first landed there. After it has rolled over for `terminator.task-vault.staleThresholdDays` days (Settings → Task Vault → **Stale Task Threshold (days)**, 7 by default, 1–365), Today marks it stale (`src/stale-threshold.ts`). `task-vault:settings:set-stale-threshold` writes the same setting for a remote client. Earlier versions kept the threshold in the `settings` table as `stale_days_threshold`. Activation moves that value into the setting once and deletes the row. Project staleness is separate: a project is stale when it has no open next action.

## Export and import

Export writes tasks, projects and areas as JSON. Import into another database keeps each project's area, each task's project and area, and each area's status (through ids; the import still reads the older `area`/`project` name fields). Import skips rows whose id already exists.

## Reset

The **Reset (delete all data)** setting deletes every task, project and area, and Task Vault's own rows in the shared `settings` table (those with `extension_id = 'task-vault'`). It does not touch the settings rows of other extensions.

## Task ID format

Task IDs are UUIDs assigned at creation and stored in the shared SQLite database (`app.sqlite`). IDs are stable across restarts. A `{ error: 'STALE_ID' }` response means the task no longer exists (for example, it was deleted or migrated).

See also: [`specs/005-task-vault-extension/quickstart.md`](https://github.com/andytavares/terminator/blob/8e1f355937df5328fc4e8fc52f5d1e794e949a6b/specs/005-task-vault-extension/quickstart.md) for integration scenarios. `specs/` is no longer in the repository; the link opens the last version.
