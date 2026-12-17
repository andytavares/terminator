import { useState } from 'react'
import { useSidebarMode } from './sidebar-mode'

export type DeckGrouping = 'state' | 'repo' | 'task'

/** How the deck groups work: the operator's pick, else what the Tree or Inbox setting implies. */
export function useDeckGrouping(): {
  grouping: DeckGrouping
  setGrouping: (grouping: DeckGrouping) => void
} {
  const mode = useSidebarMode()
  const [picked, setGrouping] = useState<DeckGrouping | null>(null)
  return { grouping: picked ?? (mode === 'inbox' ? 'state' : 'repo'), setGrouping }
}
