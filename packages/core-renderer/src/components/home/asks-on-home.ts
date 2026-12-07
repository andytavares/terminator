import { useEffect } from 'react'
import { create } from 'zustand'
import type { DeskAsk } from '../../home/core-asks'

/** The asks Home lists right now, with their answers; the Inbox hands those off to Home. */
export const useAsksOnHome = create<{ ids: ReadonlySet<string>; show: (ids: string[]) => void }>(
  (set) => ({
    ids: new Set(),
    show: (ids) => set({ ids: new Set(ids) }),
  })
)

/** Publishes the asks a Home section lists, and clears them when it stops listing them. */
export function useListedOnHome(asks: readonly DeskAsk[]): void {
  const key = asks.map((ask) => ask.id).join('\n')
  useEffect(() => {
    useAsksOnHome.getState().show(key === '' ? [] : key.split('\n'))
    return () => useAsksOnHome.getState().show([])
  }, [key])
}
