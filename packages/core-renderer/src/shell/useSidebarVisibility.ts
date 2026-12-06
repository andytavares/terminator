import { useCallback, useState } from 'react'
import { useExtensionRegistry } from '../extensions/registry'
import { useSettingsStore } from '../stores/settings.store'

const HOME_TAB_ID = 'core.home'

type Tabs = ReturnType<typeof useExtensionRegistry.getState>['globalTabs']

/** Home hides the tree under `ui.hideSidebarOnHome`, and a tab with its own navigation column
 * always does; other tabs leave it to the operator. */
function tabHidesTree(tabId: string | null, tabs: Tabs, hideOnHome: boolean): boolean {
  if (tabId === null) return false
  if (tabId === HOME_TAB_ID) return hideOnHome
  return tabs.get(tabId)?.ownNavigation === true
}

/** The operator's own sidebar toggle, except on a global tab that hides the tree: there ⌘B
 * reveals it for that visit only. */
export function useSidebarVisibility(): { sidebarVisible: boolean; toggleSidebar: () => void } {
  const [userVisible, setUserVisible] = useState(true)
  const [revealedThisVisit, setRevealedThisVisit] = useState(false)
  const hideOnHome = useSettingsStore((s) => s.globalSettings?.ui?.hideSidebarOnHome ?? true)
  const hidingTabId = useExtensionRegistry((s) =>
    tabHidesTree(s.activeGlobalTabId, s.globalTabs, hideOnHome) ? s.activeGlobalTabId : null
  )
  const hiddenByTab = hidingTabId !== null

  // Leaving the tab ends the visit, so the reveal does not carry into the next one.
  const [visitedTabId, setVisitedTabId] = useState(hidingTabId)
  if (visitedTabId !== hidingTabId) {
    setVisitedTabId(hidingTabId)
    setRevealedThisVisit(false)
  }

  const toggleSidebar = useCallback(() => {
    if (hiddenByTab) setRevealedThisVisit((revealed) => !revealed)
    else setUserVisible((visible) => !visible)
  }, [hiddenByTab])

  return { sidebarVisible: hiddenByTab ? revealedThisVisit : userVisible, toggleSidebar }
}
