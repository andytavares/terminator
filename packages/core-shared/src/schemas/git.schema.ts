/** Uncommitted change volume for one working tree, staged and unstaged. */
export interface ChangeStats {
  added: number
  removed: number
  files: number
}

/** Why setting up a worktree did not finish. 'leftover' is a folder git does not know as a
 * worktree; 'path-exists' is a registered worktree already at the path. */
export type WorktreeFailure =
  | 'timeout'
  | 'cancelled'
  | 'leftover'
  | 'path-exists'
  | 'checked-out'
  | 'other'
