import { describe, it, expect, beforeEach } from 'vitest'
import { useVaultNavStore } from '../../src/stores/vault-nav.store'
import { task } from '../components/helpers/bridge'

function resetStore() {
  useVaultNavStore.setState({
    activeView: 'daily',
    selectedAreaName: null,
    selectedProjectName: null,
    selected: null,
    viewingDate: null,
    showCaptureModal: false,
    skipNextVisibilityReset: false,
  })
}

describe('useVaultNavStore', useVaultNavStoreTests)

function useVaultNavStoreTests() {
  beforeEach(resetStore)

  describe('views and dates', useVaultNavStoreViewsDatesTests)
  describe('navigation', useVaultNavStoreNavigationTests)
  describe('visibility reset', useVaultNavStoreVisibilityResetTests)
}

function useVaultNavStoreViewsDatesTests() {
  it('setView updates activeView', () => {
    useVaultNavStore.getState().setView('inbox')
    expect(useVaultNavStore.getState().activeView).toBe('inbox')
  })

  it('setShowCaptureModal toggles showCaptureModal', () => {
    useVaultNavStore.getState().setShowCaptureModal(true)
    expect(useVaultNavStore.getState().showCaptureModal).toBe(true)
    useVaultNavStore.getState().setShowCaptureModal(false)
    expect(useVaultNavStore.getState().showCaptureModal).toBe(false)
  })

  it('setViewingDate sets viewingDate and clears it with null', () => {
    useVaultNavStore.getState().setViewingDate('2026-06-01')
    expect(useVaultNavStore.getState().viewingDate).toBe('2026-06-01')
    useVaultNavStore.getState().setViewingDate(null)
    expect(useVaultNavStore.getState().viewingDate).toBeNull()
  })
}

function useVaultNavStoreNavigationTests() {
  describe('areas and projects', useVaultNavStoreNavigationAreasAndProjectsTests)
  describe('tasks', useVaultNavStoreNavigationTasksTests)
}

function useVaultNavStoreNavigationAreasAndProjectsTests() {
  it('navToArea sets view to areas and stores area name', () => {
    useVaultNavStore.getState().navToArea('work')
    const state = useVaultNavStore.getState()
    expect(state.activeView).toBe('areas')
    expect(state.selectedAreaName).toBe('work')
    expect(state.selectedProjectName).toBeNull()
  })

  it('navToProject sets view to projects and stores project name', () => {
    useVaultNavStore.getState().navToProject('my-project')
    const state = useVaultNavStore.getState()
    expect(state.activeView).toBe('projects')
    expect(state.selectedProjectName).toBe('my-project')
    expect(state.selectedAreaName).toBeNull()
  })
}

function useVaultNavStoreNavigationTasksTests() {
  it('navigateTo opens the view and place, with the task selected there', () => {
    const write = task('t1', 'Write')
    useVaultNavStore.getState().navigateTo({ view: 'areas', area: 'Work', task: write })
    expect(useVaultNavStore.getState()).toMatchObject({
      activeView: 'areas',
      selectedAreaName: 'Work',
      selected: { task: write, view: 'areas' },
    })
  })

  it('navigateTo drops the day, place and task of the navigation before it', () => {
    const { navigateTo } = useVaultNavStore.getState()
    navigateTo({ view: 'daily', date: '2026-06-01', task: task('t1', 'Write') })
    navigateTo({ view: 'daily' })
    expect(useVaultNavStore.getState()).toMatchObject({ viewingDate: null, selected: null })
  })
}

function useVaultNavStoreVisibilityResetTests() {
  it('setSkipNextVisibilityReset sets the flag and sets it back to false', () => {
    useVaultNavStore.getState().setSkipNextVisibilityReset(true)
    expect(useVaultNavStore.getState().skipNextVisibilityReset).toBe(true)
    useVaultNavStore.getState().setSkipNextVisibilityReset(false)
    expect(useVaultNavStore.getState().skipNextVisibilityReset).toBe(false)
  })
}
