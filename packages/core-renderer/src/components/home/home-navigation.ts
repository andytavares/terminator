import { useExtensionRegistry } from '../../extensions/registry'
import { inOneStep } from '../../stores/navigation-sync'
import { useDeskSelection } from './desk-selection'
import { useHomeView, type HomeViewName } from './home-view'

function switchToView(view: HomeViewName): void {
  if (view === 'desk') useDeskSelection.getState().closeThread()
  useHomeView.getState().show(view)
}

/** Shows one of Home's views; Today also closes the task page. One Back step undoes it. */
export const chooseHomeView = (view: HomeViewName): void => inOneStep(() => switchToView(view))

/** Home's list of scheduled runs, as one Back step. */
export function showScheduledRuns(): void {
  inOneStep(() => {
    useExtensionRegistry.getState().setActiveGlobalTab('core.home')
    useDeskSelection.getState().closeThread()
    switchToView('scheduled')
  })
}

/** Every "go Home": Today, with no task page open (ADR 184), as one Back step. */
export function showHomeToday(): void {
  inOneStep(() => {
    useExtensionRegistry.getState().setActiveGlobalTab('core.home')
    switchToView('desk')
  })
}
