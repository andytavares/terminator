# ADR 181: A quiet settled task with no sessions archives itself

**Status**: Accepted

**Date**: 2026-12-18

**Amends**: [ADR 157](157-settle-is-the-one-word.md)

## Context

A stored task never goes away, and Settle deletes nothing (ADR 157). A task with no sessions settles after 24 hours of quiet and then stays in the Inbox's settled group and in Home's **Settled (N)** for good. A task created 42 days ago with no sessions, not done and not archived, is still listed there.

## Decision

- A stored task archives itself when all of these hold: it has a stored task (`taskId` is set), it has no sessions (open or closed), it is not archived or done, it is not pinned, it is settled (`isSettled`), and 30 days have passed since the later of its last activity and its last Restore (`quietTaskIds` in `src/home/settle.ts`).
- `useWorkThreads` archives each task `quietTaskIds` names, with the same call as the **Archive** button.
- Archive never deletes. The task shows under **Archived tasks** on Home, and **Restore** there brings it back. A Restore restarts the 30 days, as it restarts the 24 hours.
- A pinned task never archives on its own.

## Alternatives considered

- **Do nothing and rely on Mark done and Archive in the Inbox menu.** It adds no rule. But settled tasks nobody tends pile up in the settled group without limit.
- **Delete the task.** It empties the list for good. But it loses the title, lanes and ticket link with no way back, which ADR 157 chose against.
- **Archive after 30 days (chosen).** Nothing is lost, the settled group stays short, and Restore undoes it. The cost is that a timer now changes a task's state, which the user guide used to rule out.

## Consequences

- A settled task with no sessions leaves the Inbox and **Settled (N)** after 30 quiet days and appears in **Archived tasks**. The maintainer chose this on 2026-12-18.
- A task with a session, open or closed, is never archived this way, even if it has been quiet for longer.
- Every screen that reads `useWorkThreads` runs the check, so two open screens can ask to archive the same task. The archive call is idempotent.
- The user guide no longer says that no timer changes a task's state.
