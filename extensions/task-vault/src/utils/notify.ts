import { addExtensionToast } from '../stores/extension-toast.store'

export type ToastType = 'success' | 'error' | 'warning' | 'info'

/** Which notification kind this is, and the task a click opens; without one it opens Vault. */
export interface NotifyOptions {
  key: string
  taskId?: string
}

/** The part of a pushed notification that decides whether the vault draws it. */
export interface PushedNotification {
  id: string
  type: ToastType
  title: string
  message?: string
  source?: string
  targets: string[]
}

const SOURCE = 'terminator.task-vault'

/** The reserved action the core runs when a notification itself is clicked. */
const OPEN_ACTION_ID = '__open__'

/**
 * Raises the alert through the backend, because a click handler cannot cross IPC. The system
 * alert and the Alerts panel then lead to the task too. `key` names the notification kind, so the
 * user can choose where each kind shows. The toast, if they ask for one, is drawn by toastPushed.
 */
export function notify(type: ToastType, message: string, options: NotifyOptions): void {
  void window.electronAPI.extensionBridge.invoke('task-vault:notify', { type, message, ...options })
}

/** Draws a pushed task-vault notification the user's settings send to a toast. */
export function toastPushed(n: PushedNotification): void {
  if (n.source !== SOURCE || !n.targets.includes('toast')) return
  const message = n.message ? `${n.title}: ${n.message}` : n.title
  addExtensionToast(n.type, message, {
    onClick: () => void window.electronAPI.notifications.triggerAction(n.id, OPEN_ACTION_ID),
  })
}
