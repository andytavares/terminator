# ADR 173: Worktree removal always finishes

**Status**: Accepted

**Date**: 2026-12-16

## Context

Remove selected on the Worktrees tab often left the worktree in place. `removeLocalItems` ran `git worktree remove` without `--force`, so a worktree with modified or untracked files failed with "contains modified or untracked files". A locked worktree failed even with `--force` ("cannot remove a locked working tree"). Then it ran `git branch -d` for a merged row. That failed with "not fully merged" when the branch's upstream lacked a commit, and with "branch not found" when the row was stale and the branch had already gone.

## Decision

- **Removal reads git again first.** Each item checks that its path is still a registered worktree and that its branch still exists. A folder or branch that is already gone counts as removed.
- **Removal forces.** A locked worktree is unlocked, then `git worktree remove --force` runs. When git still refuses, the folder is deleted and `git worktree prune` drops its record. The branch goes with `git branch -D`.
- **The confirm dialog names what is lost.** It lists the forced commands it will run and marks each branch that isn't merged.
- **The refusals stay.** The main worktree, the current branch and a worktree an open terminal runs in are never removed.
- **Rule cleanup still keeps protected work.** `planCleanup` keeps every row the keep setting protects, and every locked worktree, since a running Foundry lane holds its lock. A rule removes a branch only when the default branch holds its commits. Otherwise it removes the folder and keeps the branch.

## Alternatives

- **Keep the plain commands and show git's error.** That's what we had: the user saw an error and the worktree stayed, with no way to finish from the tab.
- **Ask a second time before forcing.** The confirm dialog already lists every command, so a second prompt adds a click and no information.

## Consequences

- Uncommitted files in a selected worktree are deleted, and so are unmerged commits on its branch.
- A locked worktree loses its lock when the user selects it for removal.
- A stale row no longer fails: removing it just clears it from the tab.
