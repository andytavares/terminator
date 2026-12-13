import { create } from 'zustand'
import type { Handoff } from '../../../core-shared/src/schemas/handoff.schema'
import { useExtensionRegistry } from '../extensions/registry'

// The handoffs main keeps: steps agents need the operator to do outside their terminal.

interface HandoffsState {
  handoffs: Handoff[]
  /** The handoff the screen opens on, if any. */
  focusedId: string | null
  load: () => Promise<void>
  subscribe: () => () => void
  focus: (id: string | null) => void
  complete: (id: string) => Promise<void>
  reopen: (id: string) => Promise<void>
  tick: (id: string, step: number, ticked: boolean) => Promise<void>
}

function api(): Partial<Window['electronAPI']['handoffs']> {
  return window.electronAPI?.handoffs ?? {}
}

/** The operator's changes to a handoff; main answers each with the full list on handoffs:changed. */
const handoffChanges: Pick<HandoffsState, 'complete' | 'reopen' | 'tick'> = {
  complete: async (id) => {
    await api().complete?.({ id })
  },
  reopen: async (id) => {
    await api().reopen?.({ id })
  },
  tick: async (id, step, ticked) => {
    await api().tick?.({ id, step, ticked })
  },
}

export const useHandoffsStore = create<HandoffsState>((set, get) => ({
  handoffs: [],
  focusedId: null,
  load: async () => {
    try {
      const result = await api().list?.()
      if (result !== undefined && 'data' in result) set({ handoffs: result.data })
    } catch {
      // Keep the last known list rather than blanking the screen.
    }
  },
  subscribe: () => {
    const { onChanged, onOpen } = api()
    const unsubscribeChanged = onChanged?.((handoffs) => set({ handoffs }))
    const unsubscribeOpen = onOpen?.((id) => {
      get().focus(id)
      useExtensionRegistry.getState().setActiveGlobalTab('core.handoffs')
    })
    return () => {
      unsubscribeChanged?.()
      unsubscribeOpen?.()
    }
  },
  focus: (id) => set({ focusedId: id }),
  ...handoffChanges,
}))

/** How many handoffs wait on the operator. */
export function openHandoffCount(handoffs: Handoff[]): number {
  return handoffs.filter((h) => h.status === 'open').length
}
