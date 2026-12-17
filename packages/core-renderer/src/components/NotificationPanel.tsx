import { useShallow } from 'zustand/react/shallow'
import React, { useEffect } from 'react'
import { Bell, Info, CheckCircle, AlertTriangle, CircleAlert, X, XCircle } from 'lucide-react'
import { Button, RelativeTime } from '@terminator/extension-ui'
import { useCloseOnEscape } from '../hooks/useCloseOnEscape'
import { useNotificationStore, type Notification } from '../stores/notification.store'
import { recordUse } from '../usage/record'
import './NotificationPanel.css'

const TYPE_LABEL: Record<string, string> = {
  success: 'Success',
  warning: 'Warning',
  error: 'Error',
}

/** A row that waits on an answer: the ask or handoff glyph, the one amber mark in the list. */
function NeedsYouIcon(): React.JSX.Element {
  return (
    <CircleAlert
      size={13}
      className="notif-item__type-icon notif-item__type-icon--ask"
      role="img"
      aria-label="Needs you"
    />
  )
}

function TypeIcon({ type }: { type: string }): React.JSX.Element {
  const props = {
    size: 13,
    className: 'notif-item__type-icon',
    role: 'img',
    'aria-label': TYPE_LABEL[type] ?? 'Info',
  }
  switch (type) {
    case 'success':
      return <CheckCircle {...props} />
    case 'warning':
      return <AlertTriangle {...props} />
    case 'error':
      return <XCircle {...props} />
    default:
      return <Info {...props} />
  }
}

/**
 * The reserved action behind "take me to the thing this is about".
 *
 * A notification's author is the only thing that knows where that is, and a
 * function cannot cross IPC — so the destination lives in the main process as
 * a reserved callback and the row asks for it by name.
 */
const OPEN_ACTION_ID = '__open__'

/** What a row does: open what it is about, run one of its actions, or go away. */
function useNotificationActions(notification: Notification, onNavigate: () => void) {
  const { dismiss, markRead, remove } = useNotificationStore(
    useShallow((s) => ({ dismiss: s.dismiss, markRead: s.markRead, remove: s.remove }))
  )
  // Either a local handler (core notifications, which are created in the
  // renderer) or a reserved callback in main (everything an extension raises).
  const canOpen = notification.onClick !== undefined || notification.clickable === true

  function handleClick(): void {
    if (!canOpen) return
    recordUse('core.notifications.click')
    markRead(notification.id)
    onNavigate()
    if (notification.onClick) return notification.onClick()
    void window.electronAPI.notifications.triggerAction(notification.id, OPEN_ACTION_ID)
  }

  function handleDismiss(e: React.MouseEvent): void {
    e.stopPropagation()
    dismiss(notification.id)
  }

  async function handleAction(e: React.MouseEvent, actionId: string): Promise<void> {
    e.stopPropagation()
    recordUse('core.notifications.action')
    // Acting on it settles it: approve a phase and the request to approve that
    // phase should not still be sitting in the list. Dropped whatever main
    // says — either it fired and main forgot the record, or the same decision
    // was already made elsewhere and there is nothing left to answer.
    await window.electronAPI.notifications.triggerAction(notification.id, actionId)
    remove(notification.id)
    onNavigate()
  }
  return { canOpen, handleClick, handleDismiss, handleAction }
}

function NotificationItem({
  notification,
  needsYou,
  onNavigate,
}: {
  notification: Notification
  needsYou: boolean
  onNavigate: () => void
}): React.JSX.Element {
  const { canOpen, handleClick, handleDismiss, handleAction } = useNotificationActions(
    notification,
    onNavigate
  )
  return (
    <li
      className={`notif-item${notification.read ? '' : ' notif-item--unread'}${canOpen ? ' notif-item--clickable' : ''}`}
      onClick={handleClick}
    >
      {needsYou ? <NeedsYouIcon /> : <TypeIcon type={notification.type} />}
      <NotificationBody notification={notification} showSource={needsYou} onAction={handleAction} />
      <DismissButton onDismiss={handleDismiss} />
    </li>
  )
}

/** `showSource` for a row under Needs you; any other row sits under its source's heading. */
function DismissButton({ onDismiss }: { onDismiss: (e: React.MouseEvent) => void }) {
  return (
    <button
      className="notif-item__dismiss"
      onClick={onDismiss}
      title="Dismiss"
      aria-label="Dismiss"
    >
      <X size={13} aria-hidden="true" />
    </button>
  )
}

function NotificationBody({
  notification,
  showSource,
  onAction,
}: {
  notification: Notification
  showSource: boolean
  onAction: (e: React.MouseEvent, actionId: string) => Promise<void>
}): React.JSX.Element {
  return (
    <div className="notif-item__body">
      <div className="notif-item__title">{notification.title}</div>
      {notification.message && <div className="notif-item__message">{notification.message}</div>}
      <div className="notif-item__meta">
        <span className="notif-item__time">
          <RelativeTime value={notification.timestamp} />
        </span>
        {showSource && notification.source && notification.source !== 'core' && (
          <span className="notif-item__source">{notification.source}</span>
        )}
      </div>
      {notification.actions && notification.actions.length > 0 && (
        <NotificationActions actions={notification.actions} onAction={onAction} />
      )}
    </div>
  )
}

function NotificationActions({
  actions,
  onAction,
}: {
  actions: NonNullable<Notification['actions']>
  onAction: (e: React.MouseEvent, actionId: string) => Promise<void>
}): React.JSX.Element {
  return (
    <div className="notif-item__actions">
      {actions.map((action) => (
        <Button
          key={action.id}
          size="sm"
          variant="secondary"
          onClick={(e) => void onAction(e, action.id)}
        >
          {action.label}
        </Button>
      ))}
    </div>
  )
}

function NotificationPanelInner(): React.JSX.Element {
  const { closePanel, notifications, markAllRead, clearAll } = useNotificationStore(
    useShallow((s) => ({
      closePanel: s.closePanel,
      notifications: s.notifications,
      markAllRead: s.markAllRead,
      clearAll: s.clearAll,
    }))
  )
  useCloseOnEscape(closePanel)
  useEffect(() => recordUse('core.notifications.open'), [])

  return (
    <>
      <div className="notif-backdrop" onClick={closePanel} />
      <div className="notif-panel" role="region" aria-label="Notifications">
        <div className="notif-panel__header">
          <span className="notif-panel__title">Alerts</span>
          {notifications.length > 0 && (
            <ListActions onMarkAllRead={markAllRead} onClearAll={clearAll} />
          )}
          <CloseButton onClose={closePanel} />
        </div>
        <NotificationList notifications={notifications} onNavigate={closePanel} />
      </div>
    </>
  )
}

function CloseButton({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <button className="notif-panel__close" onClick={onClose} title="Close" aria-label="Close">
      <X size={14} aria-hidden="true" />
    </button>
  )
}

function ListActions({
  onMarkAllRead,
  onClearAll,
}: {
  onMarkAllRead: () => void
  onClearAll: () => void
}) {
  return (
    <>
      <Button size="sm" variant="ghost" onClick={onMarkAllRead}>
        Mark all read
      </Button>
      <Button size="sm" variant="ghost" onClick={onClearAll}>
        Clear all
      </Button>
    </>
  )
}

function NotificationList({
  notifications,
  onNavigate,
}: {
  notifications: Notification[]
  onNavigate: () => void
}): React.JSX.Element {
  return (
    <div className="notif-panel__list">
      {notifications.length === 0 ? (
        <div className="notif-panel__empty">
          <Bell size={24} className="notif-panel__empty-icon" />
          <span>No notifications</span>
        </div>
      ) : (
        groupAlerts(notifications).map((group) => (
          <AlertGroup key={group.label} group={group} onNavigate={onNavigate} />
        ))
      )}
    </div>
  )
}

interface AlertGroupData {
  label: string
  needsYou: boolean
  notifications: Notification[]
}

const NEEDS_YOU = 'Needs you'
const CORE_SOURCE = 'Terminator'

/** Needs you first: a notification that carries actions waits on an answer, as an ask or a
 * handoff does. The rest go under where they came from, in the order each source first appears. */
function groupAlerts(notifications: Notification[]): AlertGroupData[] {
  const groups = new Map<string, AlertGroupData>()
  const place = (label: string, needsYou: boolean, notification: Notification): void => {
    const group = groups.get(label) ?? { label, needsYou, notifications: [] }
    group.notifications.push(notification)
    groups.set(label, group)
  }
  for (const n of notifications.filter((n) => (n.actions?.length ?? 0) > 0)) {
    place(NEEDS_YOU, true, n)
  }
  for (const n of notifications.filter((n) => (n.actions?.length ?? 0) === 0)) {
    place(!n.source || n.source === 'core' ? CORE_SOURCE : n.source, false, n)
  }
  return [...groups.values()]
}

function AlertGroup({
  group,
  onNavigate,
}: {
  group: AlertGroupData
  onNavigate: () => void
}): React.JSX.Element {
  const headingClass = `notif-group__label${group.needsYou ? ' notif-group__label--ask' : ''}`
  return (
    <section className="notif-group" role="group" aria-label={group.label}>
      <div className={headingClass}>
        {group.label}
        <span className="notif-group__count">{group.notifications.length}</span>
      </div>
      <ul className="notif-group__list">
        {group.notifications.map((n) => (
          <NotificationItem
            key={n.id}
            notification={n}
            needsYou={group.needsYou}
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </section>
  )
}

export function NotificationPanel(): React.JSX.Element | null {
  const panelOpen = useNotificationStore((s) => s.panelOpen)
  if (!panelOpen) return null
  return <NotificationPanelInner />
}
