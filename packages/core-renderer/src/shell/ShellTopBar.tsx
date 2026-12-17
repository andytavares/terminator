import React from 'react'
import { PanelLeft } from 'lucide-react'
import { IconButton, TopBar } from '@terminator/extension-ui'
import { useExtensionRegistry } from '../extensions/registry'
import { useWorkspaceStore } from '../stores/workspace.store'
import { branchLabel } from '../sidebar/branch-display'
import { useNavigationStore } from '../stores/navigation.store'
import { goBack, goForward } from '../stores/navigation-sync'
import { useTopBarSlotRefs } from './top-bar-slots'
import './ShellTopBar.css'

interface ShellTopBarProps {
  onOpenQuickActions: () => void
  /** Set while the deck is hidden, so a pointer can bring it back as ⌘B does. */
  onShowDeck?: () => void
}

/** The stage's top bar: the place shown, the slots its page fills, and the command field. */
export function ShellTopBar({
  onOpenQuickActions,
  onShowDeck,
}: ShellTopBarProps): React.JSX.Element {
  const slotRefs = useTopBarSlotRefs()
  const canGoBack = useNavigationStore((s) => s.cursor > 0)
  const canGoForward = useNavigationStore((s) => s.cursor < s.entries.length - 1)
  return (
    <TopBar
      title={usePlaceTitle()}
      onBack={goBack}
      onForward={goForward}
      canGoBack={canGoBack}
      canGoForward={canGoForward}
      onOpenCommand={onOpenQuickActions}
      leading={
        onShowDeck && (
          <IconButton size="sm" icon={PanelLeft} label="Show deck (⌘B)" onClick={onShowDeck} />
        )
      }
      tabs={<div ref={slotRefs?.tabs} className="shell-top-bar__slot" />}
      actions={<div ref={slotRefs?.actions} className="shell-top-bar__slot" />}
    />
  )
}

/** The app-level place, else the repo tab, else the branch whose terminal is showing. */
function usePlaceTitle(): React.ReactNode {
  const placeTitle = useExtensionRegistry((s) => {
    const globalTab = s.activeGlobalTabId ? s.globalTabs.get(s.activeGlobalTabId) : undefined
    const workspaceTab = s.activeWorkspaceTabId
      ? s.workspaceTabs.get(s.activeWorkspaceTabId)
      : undefined
    return (globalTab ?? workspaceTab)?.label ?? null
  })
  const branchTitle = useBranchTitle()
  return placeTitle ?? branchTitle
}

/** "repo / branch" for the branch whose terminal is showing; the tab row under it no longer
 * names the branch, so this is the one place that does. */
function useBranchTitle(): React.ReactNode {
  const scratchActive = useWorkspaceStore((s) => s.scratchActive)
  const branch = useWorkspaceStore((s) =>
    [...s.projectsByWorkspaceId.values()].flat().find((p) => p.id === s.activeProjectId)
  )
  const repoName = useWorkspaceStore(
    (s) => s.workspaces.find((w) => w.id === branch?.workspaceId)?.name
  )
  if (scratchActive) return 'Scratch'
  if (!branch) return ''
  if (!repoName) return branchLabel(branch)
  return (
    <>
      <span className="shell-top-bar__repo">{repoName}</span>
      <span className="shell-top-bar__separator">/</span>
      {branchLabel(branch)}
    </>
  )
}
