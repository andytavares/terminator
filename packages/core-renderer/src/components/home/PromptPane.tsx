import React from 'react'
import { Button } from '@terminator/extension-ui'
import type { WhenValue } from './WhenChoices'
import { scheduledRunCount, useSavedRuns } from './scheduled-runs'
import { useStartWorkStore } from './start-work'
import { useHomeView } from './home-view'
import { useExtensionRegistry } from '../../extensions/registry'

function manageOnHome(): void {
  useStartWorkStore.getState().closeLauncher()
  useHomeView.getState().show('scheduled')
  useExtensionRegistry.getState().setActiveGlobalTab('core.home')
}

/** "2 scheduled runs · Manage on Home", shown under the When choices of a run that will be saved;
 * nothing for Now, for an edit, or when none is saved. */
export function SavedRunsLine({ when }: { when: WhenValue }): React.JSX.Element | null {
  const editing = useStartWorkStore((s) => s.editing !== null)
  const count = useSavedRuns().runs?.length ?? 0
  if (when.when === 'now' || editing || count === 0) return null
  return (
    <p className="start-work__note start-work__saved">
      {scheduledRunCount(count)} ·
      <Button variant="ghost" size="sm" onClick={manageOnHome}>
        Manage on Home
      </Button>
    </p>
  )
}
