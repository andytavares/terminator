import type React from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Bell, Command, PanelLeft, Settings } from 'lucide-react'
import { IconButton } from '@terminator/extension-ui'
import { useNotificationStore } from '../../stores/notification.store'
import './Deck.css'

/** The deck's first row: the button that hides it, as ⌘B does. */
export function DeckHead({ onHide }: { onHide: () => void }): React.JSX.Element {
  return (
    <div className="deck-head">
      <IconButton size="sm" icon={PanelLeft} label="Hide deck (⌘B)" onClick={onHide} />
    </div>
  )
}

interface DeckFooterProps {
  onOpenQuickActions: () => void
  onOpenSettings: () => void
  /** The system meter, while the metrics setting is on. */
  children?: React.ReactNode
}

/** Quick Actions, the notifications and Settings, with the system meter at the end. */
export function DeckFooter({
  onOpenQuickActions,
  onOpenSettings,
  children,
}: DeckFooterProps): React.JSX.Element {
  const { unreadCount, togglePanel } = useNotificationStore(
    useShallow((s) => ({ unreadCount: s.unreadCount, togglePanel: s.togglePanel }))
  )
  return (
    <div className="deck-footer">
      <IconButton
        size="sm"
        icon={Command}
        label="Quick actions (⌘P)"
        onClick={onOpenQuickActions}
      />
      <span className="deck-footer__bell">
        <IconButton
          size="sm"
          icon={Bell}
          label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
          onClick={togglePanel}
        />
        {unreadCount > 0 && <span className="deck-footer__dot" aria-hidden="true" />}
      </span>
      <IconButton size="sm" icon={Settings} label="Settings (⌘,)" onClick={onOpenSettings} />
      {children}
    </div>
  )
}
