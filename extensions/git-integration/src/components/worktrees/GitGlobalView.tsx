import React from 'react'
import { ReviewDashboard } from '../pr-review/ReviewDashboard'
import { GitSections } from './WorkspaceGitView'
import { WorktreeManager } from './WorktreeManager'

/** The Git app-band tab: the review dashboard, and the worktrees of every workspace. */
export function GitGlobalView(): React.JSX.Element {
  return <GitSections reviews={<ReviewDashboard />} worktrees={<WorktreeManager allWorkspaces />} />
}
