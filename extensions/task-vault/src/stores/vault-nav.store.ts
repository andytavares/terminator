import { create } from 'zustand'

import type { ArchiveTab, IndexedTask, VaultPlace, VaultView } from '../vault/types'

export type { VaultView }

/** The task in the detail panel, and the view it was opened in. */
interface SelectedTask {
  task: IndexedTask
  view: VaultView
}

interface VaultNavStore {
  activeView: VaultView
  selectedAreaName: string | null
  selectedProjectName: string | null
  archiveTab: ArchiveTab
  selected: SelectedTask | null
  /** Counts the navigations, so a view already open starts over at the new place. */
  arrivals: number
  viewingDate: string | null
  showCaptureModal: boolean
  skipNextVisibilityReset: boolean
  setView: (view: VaultView) => void
  setShowCaptureModal: (show: boolean) => void
  setViewingDate: (date: string | null) => void
  navToArea: (name: string) => void
  navToProject: (name: string) => void
  navigateTo: (place: VaultPlace) => void
  selectTask: (task: IndexedTask | null) => void
  setSkipNextVisibilityReset: (v: boolean) => void
}

/** What the vault shows at a place; what the place leaves out is cleared. */
function shownAt({ view, date, area, project, archiveTab, task }: VaultPlace) {
  return {
    activeView: view,
    viewingDate: date ?? null,
    selectedAreaName: area ?? null,
    selectedProjectName: project ?? null,
    archiveTab: archiveTab ?? ('tasks' as const),
    selected: task ? { task, view } : null,
  }
}

export const useVaultNavStore = create<VaultNavStore>((set) => ({
  activeView: 'daily',
  selectedAreaName: null,
  selectedProjectName: null,
  archiveTab: 'tasks',
  selected: null,
  arrivals: 0,
  viewingDate: null,
  showCaptureModal: false,
  skipNextVisibilityReset: false,

  setView: (view: VaultView) => set({ activeView: view }),

  setShowCaptureModal: (show: boolean) => set({ showCaptureModal: show }),

  setViewingDate: (date: string | null) => set({ viewingDate: date }),

  navToArea: (name: string) =>
    set({ activeView: 'areas', selectedAreaName: name, selectedProjectName: null }),

  navToProject: (name: string) =>
    set({ activeView: 'projects', selectedProjectName: name, selectedAreaName: null }),

  navigateTo: (place: VaultPlace) => set((s) => ({ ...shownAt(place), arrivals: s.arrivals + 1 })),

  selectTask: (task: IndexedTask | null) =>
    set((s) => ({ selected: task && { task, view: s.activeView } })),

  setSkipNextVisibilityReset: (v: boolean) => set({ skipNextVisibilityReset: v }),
}))
