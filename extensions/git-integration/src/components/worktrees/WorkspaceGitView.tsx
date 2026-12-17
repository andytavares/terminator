import React, { useState } from 'react'
import { Tabs } from '@terminator/extension-ui'
import { PrReviewTab } from '../pr-review/PrReviewTab'
import { WorktreeManager } from './WorktreeManager'

type GitTab = 'reviews' | 'worktrees'

/** The Reviews and Worktrees sections that both Git tabs show. */
export function GitSections(props: {
  reviews: React.ReactNode
  worktrees: React.ReactNode
}): React.JSX.Element {
  const [tab, setTab] = useState<GitTab>('reviews')
  return (
    <Tabs
      label="Git sections"
      selectedId={tab}
      onSelect={(id) => setTab(id as GitTab)}
      tabs={[
        { id: 'reviews', label: 'Reviews', panel: props.reviews },
        { id: 'worktrees', label: 'Worktrees', panel: props.worktrees },
      ]}
    />
  )
}

/** The workspace's Git tab: the review queue, and the local worktrees and branches. */
export function WorkspaceGitView(props: { repoRoot: string | null }): React.JSX.Element {
  return (
    <GitSections
      reviews={<PrReviewTab repoRoot={props.repoRoot} />}
      worktrees={<WorktreeManager repoRoot={props.repoRoot} />}
    />
  )
}
