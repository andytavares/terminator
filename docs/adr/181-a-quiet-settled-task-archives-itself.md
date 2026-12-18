# ADR 181: A quiet settled task with no sessions archives itself

**Status**: Accepted

**Date**: 2026-12-18

**Amends**: [ADR 157](157-settle-is-the-one-word.md)

## Context

A stored task never goes away, and Settle deletes nothing (ADR 157). A task with no sessions settles after 24 hours of quiet and then stays in the Inbox's settled group and in Home's **Settled (N)** for good. A task created 42 days ago with no sessions, not done and not archived, is still listed there.

## Decision

- A stored task is idle while it is settled (`isSettled`), has no sessions, open or closed, and is not pinned, archived or done (`idleTaskIds` in `src/home/settle.ts`).
- The 30 days count from when the task was first seen idle, not from its last activity. A task's last activity falls back to the day it was made once its session records are gone, which **Delete closed sessions after** does after 24 hours by default, or before they have loaded. Counting from it would archive a task worked on yesterday.
- `src/home/idle-tasks.ts` keeps, per task id, when it was first seen idle, in localStorage. A task that stops being idle loses its entry, so its clock starts again from zero. Settling an old task by hand starts its clock then.
- `useWorkThreads` archives each task idle for 30 days, with the same call as the **Archive** button. Many screens read the threads, so a task with an archive call still out is skipped.
- Archive never deletes. The task shows under **Archived tasks** on Home, and **Restore** there brings it back.

## Alternatives considered

- **Do nothing and rely on Mark done and Archive in the Inbox menu.** It adds no rule. But settled tasks nobody tends pile up in the settled group without limit.
- **Delete the task.** It empties the list for good. But it loses the title, lanes and ticket link with no way back, which ADR 157 chose against.
- **Archive 30 days after the last activity.** It needs no new store. But last activity is wrong for a task whose session records are gone or still loading, so recent work would be archived.
- **Archive 30 days after it is first seen idle (chosen).** Nothing is lost, the settled group stays short, and Restore undoes it. The cost is one more localStorage entry per idle task, and a timer now changes a task's state, which the user guide used to rule out.

## Consequences

- A settled task with no sessions leaves the Inbox and **Settled (N)** 30 days after it was first seen so, and appears in **Archived tasks**. The maintainer chose this on 2026-12-18.
- A task that was already idle before this change starts its 30 days on the first run of the new version.
- Only a running app moves the clock forward to an archive. Days with the app closed still count, because the start time is stored.
- A task with a session, open or closed, is never archived this way, even if it has been quiet for longer.
- The user guide no longer says that no timer changes a task's state.
