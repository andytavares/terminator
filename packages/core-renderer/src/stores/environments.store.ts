import { create } from 'zustand'
import type { Environment } from '../../../core-shared/src/schemas/environment.schema'

// The environments main keeps, one per worktree, as the window shows them.

interface EnvironmentsState {
  environments: Environment[]
  /** The worktree whose panel is open, if any. */
  panelWorktree: string | null
  load: () => Promise<void>
  subscribe: () => () => void
  openPanel: (worktree: string) => void
  closePanel: () => void
}

function api(): Partial<Window['electronAPI']['environments']> {
  return window.electronAPI?.environments ?? {}
}

export const useEnvironmentsStore = create<EnvironmentsState>((set) => ({
  environments: [],
  panelWorktree: null,
  load: async () => {
    try {
      const result = await api().list?.()
      if (result !== undefined && 'data' in result) set({ environments: result.data })
    } catch {
      // Keep the last known list rather than blanking the cards.
    }
  },
  subscribe: () => {
    const on = api().onChanged
    if (typeof on !== 'function') return () => {}
    return on((environments) => set({ environments }))
  },
  openPanel: (worktree) => set({ panelWorktree: worktree }),
  closePanel: () => set({ panelWorktree: null }),
}))

/** The environment of one worktree, or null when it has none. */
export function environmentForWorktree(
  environments: Environment[],
  worktree: string | null
): Environment | null {
  return environments.find((e) => e.worktree === worktree) ?? null
}
