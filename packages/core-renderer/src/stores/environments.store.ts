import { create } from 'zustand'
import type { Environment } from '../../../core-shared/src/schemas/environment.schema'

// The environments main keeps, one per worktree, as the window shows them.

export type EnvironmentPanelTab = 'network' | 'log' | 'ports'

interface EnvironmentsState {
  environments: Environment[]
  /** The worktree whose panel is open, if any. */
  panelWorktree: string | null
  panelTab: EnvironmentPanelTab
  load: () => Promise<void>
  subscribe: () => () => void
  /** Opens on `tab`, else on Network when the gateway refused something, else on Log. */
  openPanel: (worktree: string, tab?: EnvironmentPanelTab) => void
  closePanel: () => void
}

function api(): Partial<Window['electronAPI']['environments']> {
  return window.electronAPI?.environments ?? {}
}

export const useEnvironmentsStore = create<EnvironmentsState>((set, get) => ({
  environments: [],
  panelWorktree: null,
  panelTab: 'log',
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
  openPanel: (worktree, tab) => {
    const blocked = environmentForWorktree(get().environments, worktree)?.blocked ?? 0
    set({ panelWorktree: worktree, panelTab: tab ?? (blocked > 0 ? 'network' : 'log') })
  },
  closePanel: () => set({ panelWorktree: null }),
}))

/** The environment of one worktree, or null when it has none. */
export function environmentForWorktree(
  environments: Environment[],
  worktree: string | null
): Environment | null {
  return environments.find((e) => e.worktree === worktree) ?? null
}
