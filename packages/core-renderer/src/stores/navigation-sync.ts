import { useDeskSelection } from '../components/home/desk-selection'
import { useHomeView } from '../components/home/home-view'
import { useExtensionRegistry } from '../extensions/registry'
import { useNavigationStore, type NavigationEntry } from './navigation.store'
import { useSessionStore } from './session.store'
import { useWorkspaceStore } from './workspace.store'

/** True while back, forward or a one-step move writes the stores, so those writes are not recorded one by one. */
let holding = false

function currentEntry(): NavigationEntry {
  const registry = useExtensionRegistry.getState()
  const projectId = useWorkspaceStore.getState().activeProjectId
  return {
    globalTabId: registry.activeGlobalTabId,
    workspaceTabId: registry.activeWorkspaceTabId,
    projectTabId: registry.activeProjectTabId,
    projectId,
    sessionId: projectId ? useSessionStore.getState().getActiveSessionForProject(projectId) : null,
    homeTaskKey: useDeskSelection.getState().openThreadKey,
    homeView: useHomeView.getState().view,
  }
}

function recordCurrent(): void {
  if (!holding) useNavigationStore.getState().record(currentEntry())
}

/** Records every change of what the main area shows. Returns the function that stops it. */
export function trackNavigation(): () => void {
  recordCurrent()
  const stops = [
    useExtensionRegistry.subscribe(recordCurrent),
    useWorkspaceStore.subscribe(recordCurrent),
    useSessionStore.subscribe(recordCurrent),
    useDeskSelection.subscribe(recordCurrent),
    useHomeView.subscribe(recordCurrent),
  ]
  return () => stops.forEach((stop) => stop())
}

/** Runs a move that writes several stores, and records only where it ends, so Back undoes it in one step. */
export function inOneStep(change: () => void): void {
  const wasHolding = holding
  holding = true
  try {
    change()
  } finally {
    holding = wasHolding
  }
  recordCurrent()
}

function restore(entry: NavigationEntry): void {
  holding = true
  try {
    useExtensionRegistry.setState({
      activeGlobalTabId: entry.globalTabId,
      activeWorkspaceTabId: entry.workspaceTabId,
      activeProjectTabId: entry.projectTabId,
    })
    useWorkspaceStore.getState().setActiveProject(entry.projectId)
    const sessions = useSessionStore.getState()
    if (entry.projectId && entry.sessionId && sessions.sessions.has(entry.sessionId)) {
      sessions.setActiveSessionForProject(entry.projectId, entry.sessionId)
    }
    useDeskSelection.setState({ openThreadKey: entry.homeTaskKey })
    useHomeView.setState({ view: entry.homeView })
  } finally {
    holding = false
  }
}

function move(delta: -1 | 1): void {
  const entry = useNavigationStore.getState().step(delta)
  if (entry) restore(entry)
}

export const goBack = (): void => move(-1)
export const goForward = (): void => move(1)
