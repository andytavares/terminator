import { OPEN_ACTION_ID } from '@terminator/extension-ui'
import type { AlertDestination } from '../../../core-shared/src/schemas/alert-destination.schema'

/** Asks main to open what a notification is about: where that is lives there, because a function
 * cannot cross IPC. Main refuses one dismissed since, and then there is nothing to do. */
export function openNotification(id: string): void {
  void window.electronAPI.notifications.triggerAction(id, OPEN_ACTION_ID)
}

/**
 * Single entry point for core-renderer-originated notifications. Delivery
 * mechanism (system/center/toast) is never decided here — it's resolved by
 * notificationManager.create() in main from user settings, keyed per
 * individual notification kind (`key`, e.g. 'terminalBell') so each one is
 * independently configurable in Settings → Notifications. This just forwards
 * the request over IPC; the existing notifications:push listener (App.tsx)
 * is what turns the resolved notification into local UI state.
 */
export function dispatchNotification(opts: {
  type: 'info' | 'success' | 'warning' | 'error'
  title: string
  message?: string
  key: string
  /** What clicking this notification opens. */
  destination: AlertDestination
}): void {
  void window.electronAPI.notifications.create(opts)
}
