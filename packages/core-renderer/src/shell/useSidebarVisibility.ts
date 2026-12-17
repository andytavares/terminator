import { useCallback, useState } from 'react'

/** The operator's own deck toggle (⌘B). No place hides the deck: it holds the places, so hiding it
 * on one would leave no way to the others (ADR 175). */
export function useSidebarVisibility(): { sidebarVisible: boolean; toggleSidebar: () => void } {
  const [sidebarVisible, setSidebarVisible] = useState(true)
  const toggleSidebar = useCallback(() => setSidebarVisible((visible) => !visible), [])
  return { sidebarVisible, toggleSidebar }
}
