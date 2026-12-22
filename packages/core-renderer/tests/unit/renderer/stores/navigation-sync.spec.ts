import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { useNavigationStore } from '../../../../src/stores/navigation.store'
import { trackNavigation, goBack, goForward } from '../../../../src/stores/navigation-sync'
import { useExtensionRegistry } from '../../../../src/extensions/registry'
import { useWorkspaceStore } from '../../../../src/stores/workspace.store'
import { useDeskSelection } from '../../../../src/components/home/desk-selection'
import { useHomeView } from '../../../../src/components/home/home-view'
import { chooseHomeView, showHomeToday } from '../../../../src/components/home/home-navigation'
import { resetStore } from '../../../../../test-support/src/renderer-stores'

let stopTracking: () => void

beforeEach(() => {
  resetStore(useNavigationStore)
  resetStore(useExtensionRegistry)
  resetStore(useWorkspaceStore, { activeProjectId: 'p1' })
  resetStore(useDeskSelection)
  resetStore(useHomeView)
  stopTracking = trackNavigation()
})
afterEach(() => stopTracking())

describe('trackNavigation — the shown place', () => {
  it('records a change of the shown tab, and restores it on back without recording', () => {
    useExtensionRegistry.getState().setActiveGlobalTab('core.home')
    useExtensionRegistry.getState().setActiveGlobalTab('core.overview')
    const recorded = useNavigationStore.getState().entries.length

    goBack()
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.home')
    expect(useNavigationStore.getState().entries).toHaveLength(recorded)

    goForward()
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.overview')
    expect(useNavigationStore.getState().entries).toHaveLength(recorded)
  })

  it('restores the active project', () => {
    useWorkspaceStore.getState().setActiveProject('p2')
    goBack()
    expect(useWorkspaceStore.getState().activeProjectId).toBe('p1')
  })
})

describe("trackNavigation — Home's task page and view", () => {
  it('records opening a task page, closes it on back and reopens it on forward', () => {
    useDeskSelection.getState().openThread('task-1')
    expect(useNavigationStore.getState().entries).toHaveLength(2)

    goBack()
    expect(useDeskSelection.getState().openThreadKey).toBeNull()

    goForward()
    expect(useDeskSelection.getState().openThreadKey).toBe('task-1')
  })

  it('keeps the selected row when back closes the task page', () => {
    useDeskSelection.getState().openThread('task-1')
    goBack()
    expect(useDeskSelection.getState().selectedThreadKey).toBe('task-1')
  })

  it('records a switch from Today to Insights, and goes back to Today without recording', () => {
    useHomeView.getState().show('insights')
    const recorded = useNavigationStore.getState().entries.length
    expect(recorded).toBe(2)

    goBack()
    expect(useHomeView.getState().view).toBe('desk')
    expect(useNavigationStore.getState().entries).toHaveLength(recorded)
  })

  it('records nothing when only the selected row changes', () => {
    useDeskSelection.getState().select('task-1')
    expect(useNavigationStore.getState().entries).toHaveLength(1)
  })
})

describe('trackNavigation — one Back step per move', () => {
  beforeEach(() => {
    useExtensionRegistry.getState().setActiveGlobalTab('core.home')
    useHomeView.getState().show('insights')
    useDeskSelection.getState().openThread('task-1')
    useExtensionRegistry.getState().setActiveGlobalTab('core.overview')
  })

  it('records going Home as one entry, and one Back returns to the place before it', () => {
    const recorded = useNavigationStore.getState().entries.length
    showHomeToday()
    expect(useNavigationStore.getState().entries).toHaveLength(recorded + 1)

    goBack()
    expect(useExtensionRegistry.getState().activeGlobalTabId).toBe('core.overview')
    expect(useDeskSelection.getState().openThreadKey).toBe('task-1')
    expect(useHomeView.getState().view).toBe('insights')
  })

  it('records choosing Today from a task page as one entry', () => {
    useExtensionRegistry.getState().setActiveGlobalTab('core.home')
    const recorded = useNavigationStore.getState().entries.length
    chooseHomeView('desk')
    expect(useNavigationStore.getState().entries).toHaveLength(recorded + 1)
    expect(useDeskSelection.getState().openThreadKey).toBeNull()
  })
})
