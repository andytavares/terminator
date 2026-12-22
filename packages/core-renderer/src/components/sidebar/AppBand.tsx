import type React from 'react'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Bell, Command, Puzzle, Settings } from 'lucide-react'
import { useExtensionRegistry, type GlobalTabRegistration } from '../../extensions/registry'
import { showHomeToday } from '../home/home-navigation'
import { useSettingsPanel } from '../../stores/settings-panel.store'
import { useNotificationStore } from '../../stores/notification.store'
import './AppBand.css'

const HOME_TAB_ID = 'core.home'

export interface AppBandProps {
  onOpenQuickActions: () => void
  onOpenSettings: () => void
}

/** Core's places first, then the extensions' (the loader gives theirs sortOrder 1), unless a
 * registration asked for a place of its own. */
const placeWeight = (tab: GlobalTabRegistration): number =>
  tab.sortOrder !== undefined ? tab.sortOrder : tab.id.startsWith('core.') ? 0 : 1

/** The app's places down the window's left edge, each with its caption (ADR 178), then Quick
 * actions, the notifications and Settings at its foot. */
export function AppBand({ onOpenQuickActions, onOpenSettings }: AppBandProps): React.JSX.Element {
  return (
    <div className="app-band">
      <AppBandPlaces />
      <AppBandFoot onOpenQuickActions={onOpenQuickActions} onOpenSettings={onOpenSettings} />
    </div>
  )
}

/** The places to list, in their order, with hidden ones left out. */
function usePlaces(): GlobalTabRegistration[] {
  const globalTabs = useExtensionRegistry((s) => s.globalTabs)
  return useMemo(
    () =>
      Array.from(globalTabs.values())
        .filter((tab) => !tab.hidden)
        .sort((a, b) => placeWeight(a) - placeWeight(b)),
    [globalTabs]
  )
}

/** Choosing the place shown leaves it, except Home, which stays on Today; any place leaves Settings. */
function AppBandPlaces(): React.JSX.Element {
  const places = usePlaces()
  const activeGlobalTabId = useExtensionRegistry((s) => s.activeGlobalTabId)
  const settingsOpen = useSettingsPanel((s) => s.section !== null)
  const shownId = settingsOpen ? null : activeGlobalTabId
  const select = (id: string) => {
    useSettingsPanel.getState().close()
    if (id === 'core.home') showHomeToday()
    else useExtensionRegistry.getState().setActiveGlobalTab(id === shownId ? null : id)
  }
  return (
    <nav className="app-band__places" aria-label="Places">
      {places.map((tab) => (
        <Entry
          key={tab.id}
          label={accessibleName(tab)}
          caption={tab.caption ?? tab.label}
          icon={tab.icon}
          current={tab.id === shownId}
          onClick={() => select(tab.id)}
        >
          <PlaceCount tab={tab} />
        </Entry>
      ))}
    </nav>
  )
}

/** The full name for a reader: the label, with what a badge counts. */
function accessibleName(tab: GlobalTabRegistration): string {
  if ((tab.badge ?? 0) > 0 && tab.badgeLabel) return `${tab.label}, ${tab.badgeLabel}`
  return tab.label
}

function PlaceCount({ tab }: { tab: GlobalTabRegistration }): React.JSX.Element | null {
  const badge = tab.badge ?? 0
  if (badge <= 0) return null
  const className = `app-band__count${tab.id === HOME_TAB_ID ? ' app-band__count--ask' : ''}`
  return <span className={className}>{badge > 99 ? '99+' : badge}</span>
}

function AppBandFoot({ onOpenQuickActions, onOpenSettings }: AppBandProps): React.JSX.Element {
  const { unreadCount, togglePanel } = useNotificationStore(
    useShallow((s) => ({ unreadCount: s.unreadCount, togglePanel: s.togglePanel }))
  )
  return (
    <div className="app-band__foot">
      <Entry
        label="Quick actions (⌘P)"
        caption="Actions"
        icon={<Command />}
        onClick={onOpenQuickActions}
      />
      <Entry
        label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        caption="Alerts"
        icon={<Bell />}
        onClick={togglePanel}
      >
        {unreadCount > 0 && <span className="app-band__dot" aria-hidden="true" />}
      </Entry>
      <Entry
        label="Settings (⌘,)"
        caption="Settings"
        icon={<Settings />}
        onClick={onOpenSettings}
      />
    </div>
  )
}

interface EntryProps {
  label: string
  /** The short name written under the icon; `label` stays the full accessible name. */
  caption: string
  icon?: React.ReactNode
  current?: boolean
  onClick: () => void
  /** A count or a dot over the icon's corner. */
  children?: React.ReactNode
}

function Entry({
  label,
  caption,
  icon,
  current,
  onClick,
  children,
}: EntryProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={`app-band__entry${current ? ' app-band__entry--current' : ''}`}
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-current={current ? 'page' : undefined}
    >
      {/* Puzzle reads as "an extension" for a place that names no icon. */}
      <span className="app-band__icon" aria-hidden="true">
        {icon ?? <Puzzle />}
      </span>
      <span className="app-band__label">{caption}</span>
      {children}
    </button>
  )
}
