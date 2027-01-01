import type { AlertDestination } from '../../../core-shared/src/schemas/alert-destination.schema'
import { useDeskSelection } from '../components/home/desk-selection'
import { showHomeToday } from '../components/home/home-navigation'
import { useExtensionRegistry } from '../extensions/registry'
import { useEnvironmentsStore } from '../stores/environments.store'
import { inOneStep } from '../stores/navigation-sync'
import { useSessionStore } from '../stores/session.store'
import { useSettingsPanel } from '../stores/settings-panel.store'
import { revealSession } from '../terminal/navigate-to-session'
import { showSurface, surfacesIn } from './panels'

/** Shows an open session; a closed one is on Home, in the task where it can be resumed. */
function openSession(sessionId: string): void {
  if (useSessionStore.getState().sessions.has(sessionId)) return revealSession(sessionId)
  showHomeToday()
  useDeskSelection.getState().requestSession(sessionId)
}

function openEnvironment(worktree: string): void {
  useExtensionRegistry.getState().setActiveGlobalTab('core.environments')
  useEnvironmentsStore.getState().openPanel(worktree)
}

/** Shows the extension's tab, else its panel; one with neither is only in Settings. */
function openExtension(extensionId: string): void {
  const registry = useExtensionRegistry.getState()
  const surface = surfacesIn(registry).find((s) => s.extensionId === extensionId)
  if (surface === undefined) return useSettingsPanel.getState().open('extensions')
  inOneStep(() => {
    // A panel sits beside the terminal, so any tab over the terminal hides it.
    registry.dismissSurfaces()
    showSurface(surface)
  })
}

/** Takes the operator to what an alert is about. */
export function openDestination(destination: AlertDestination): void {
  if (destination.kind === 'settings') {
    return useSettingsPanel.getState().open(destination.section)
  }
  // Settings covers the stage, and stays when the place to show is already under it.
  useSettingsPanel.getState().close()
  switch (destination.kind) {
    case 'session':
      return openSession(destination.sessionId)
    case 'environment':
      return openEnvironment(destination.worktree)
    case 'extension':
      return openExtension(destination.extensionId)
    case 'home':
      return showHomeToday()
  }
}
