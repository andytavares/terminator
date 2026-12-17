import React from 'react'
import { PanelLeft } from 'lucide-react'
import { IconButton, TopBar } from '@terminator/extension-ui'
import { useExtensionRegistry } from '../extensions/registry'
import { useWorkspaceStore } from '../stores/workspace.store'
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
function usePlaceTitle(): string {
  const placeTitle = useExtensionRegistry((s) => {
    const globalTab = s.activeGlobalTabId ? s.globalTabs.get(s.activeGlobalTabId) : undefined
    const workspaceTab = s.activeWorkspaceTabId
      ? s.workspaceTabs.get(s.activeWorkspaceTabId)
      : undefined
    return (globalTab ?? workspaceTab)?.label ?? null
  })
  const branchTitle = useWorkspaceStore((s) => {
    if (s.scratchActive) return 'Scratch'
    for (const projects of s.projectsByWorkspaceId.values()) {
      const project = projects.find((p) => p.id === s.activeProjectId)
      if (project) return project.gitBranch ?? project.name
    }
    return ''
  })
  return placeTitle ?? branchTitle
}
