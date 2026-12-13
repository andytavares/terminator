import React from 'react'
import { Bell, Command, Puzzle } from 'lucide-react'
import type { GlobalTabRegistration } from '../../extensions/registry'
import './AppBand.css'

export interface AppBandProps {
  globalTabs: GlobalTabRegistration[]
  activeId: string | null
  onSelect: (id: string) => void
  /** The notification bell, which is app-level like everything else here. */
  unreadNotifications?: number
  onBellClick?: () => void
  onOpenQuickActions?: () => void
}

/**
 * The app-level surfaces, each an icon with its label written under it (ADR 161):
 * core's tabs, a separator, then the extensions', split by sortOrder (Principle II).
 */
export function AppBand({
  globalTabs,
  activeId,
  onSelect,
  unreadNotifications = 0,
  onBellClick,
  onOpenQuickActions,
}: AppBandProps): React.JSX.Element | null {
  const tabs = globalTabs.filter((t) => !t.hidden)
  if (tabs.length === 0 && onBellClick === undefined && onOpenQuickActions === undefined)
    return null
  const coreTabs = tabs.filter((t) => !sortsAfterCore(t))
  const extensionTabs = tabs.filter(sortsAfterCore)
  const tabEntry = (tab: GlobalTabRegistration) => (
    <TabEntry key={tab.id} tab={tab} active={activeId === tab.id} onSelect={onSelect} />
  )

  return (
    <div className="app-band">
      {coreTabs.map(tabEntry)}
      {coreTabs.length > 0 && extensionTabs.length > 0 && (
        <span className="app-band__separator" role="separator" />
      )}
      {extensionTabs.map(tabEntry)}
      <AppEntries {...{ unreadNotifications, onBellClick, onOpenQuickActions }} />
    </div>
  )
}

/** The registry gives an extension's tab sortOrder 1 and core's 0, so the band names no extension. */
const sortsAfterCore = (tab: GlobalTabRegistration): boolean => (tab.sortOrder ?? 0) >= 1

function TabEntry({
  tab,
  active,
  onSelect,
}: {
  tab: GlobalTabRegistration
  active: boolean
  onSelect: (id: string) => void
}): React.JSX.Element {
  return (
    <Entry
      label={entryLabel(tab)}
      caption={tab.caption ?? tab.label}
      icon={tab.icon}
      active={active}
      badge={tab.badge}
      onClick={() => onSelect(tab.id)}
    />
  )
}

/** Quick Actions and the bell, set apart at the end of the row. */
function AppEntries({
  unreadNotifications = 0,
  onBellClick,
  onOpenQuickActions,
}: Pick<AppBandProps, 'unreadNotifications' | 'onBellClick' | 'onOpenQuickActions'>) {
  return (
    <>
      {(onOpenQuickActions || onBellClick) && <span className="app-band__spacer" />}
      {onOpenQuickActions && (
        <Entry
          label="Quick actions (⌘P)"
          caption="Actions"
          icon={<Command />}
          onClick={onOpenQuickActions}
        />
      )}
      {onBellClick && <BellEntry unread={unreadNotifications} onClick={onBellClick} />}
    </>
  )
}

/** A tab's name, and while it is badged what the badge counts. */
function entryLabel(tab: GlobalTabRegistration): string {
  return (tab.badge ?? 0) > 0 && tab.badgeLabel ? `${tab.label}, ${tab.badgeLabel}` : tab.label
}

function BellEntry({
  unread,
  onClick,
}: {
  unread: number
  onClick: () => void
}): React.JSX.Element {
  return (
    <Entry
      label={`Notifications${unread > 0 ? ` (${unread} unread)` : ''}`}
      caption="Alerts"
      icon={<Bell />}
      badge={unread}
      onClick={onClick}
    />
  )
}

interface EntryProps {
  label: string
  /** The short name written under the icon; `label` stays the full accessible name. */
  caption: string
  icon?: React.ReactNode
  active?: boolean
  badge?: number
  onClick: () => void
}

function Entry({
  label,
  caption,
  icon,
  active,
  badge = 0,
  onClick,
}: EntryProps): React.JSX.Element {
  return (
    <button
      className={`app-band__entry${active ? ' app-band__entry--active' : ''}`}
      onClick={onClick}
      aria-label={label}
      title={label}
      {...(active ? { 'aria-current': 'page' as const } : {})}
    >
      {/* Puzzle is the last resort for a tab that names no icon: it at least reads
          as "an extension", which a bare square did not. */}
      <span className="app-band__icon" aria-hidden="true">
        {icon ?? <Puzzle />}
      </span>
      <span className="app-band__label">{caption}</span>
      {badge > 0 && <span className="count-badge app-band__badge">{badge > 9 ? '9+' : badge}</span>}
    </button>
  )
}
