import React, { useEffect, useState } from 'react'
import { ToastRegion, type ToastTone } from './Toast'
import { createToastStore, type ToastQueue } from './toast-store'

/** The reserved action of a notification that opens what it is about. */
export const OPEN_ACTION_ID = '__open__'

/** The part of a notification the dispatcher pushes that decides whether a view draws it. */
export interface PushedNotice {
  id: string
  type: ToastTone
  title: string
  message?: string
  source?: string
  targets: string[]
  /** Whether it has somewhere to go. */
  clickable?: boolean
}

export interface PushedToastsProps {
  /** The extension's id: the dispatcher tags each notification with the one that raised it. */
  source: string
  /** `window.electronAPI.notifications.onPush`, or anything shaped like it. */
  subscribe: (listener: (n: PushedNotice) => void) => () => void
  /** `window.electronAPI.notifications.triggerAction`. */
  triggerAction: (id: string, actionId: string) => unknown
}

/** The queue of this view's toasts, filled by the notifications the dispatcher pushes. */
function usePushedToasts({ source, subscribe, triggerAction }: PushedToastsProps): ToastQueue {
  const [useStore] = useState(createToastStore)
  useEffect(
    () =>
      subscribe((n) => {
        if (n.source !== source || !n.targets.includes('toast')) return
        const message = n.message ? `${n.title}: ${n.message}` : n.title
        const onClick = n.clickable ? () => void triggerAction(n.id, OPEN_ACTION_ID) : undefined
        useStore.getState().addToast({ type: n.type, message, onClick })
      }),
    [source, subscribe, triggerAction, useStore]
  )
  return useStore()
}

/** Draws the extension's own notifications that go to a toast. While its view is on screen the
 * core leaves these to it, since the core's toast would sit under the view. */
export function PushedToasts(props: PushedToastsProps): React.JSX.Element | null {
  const { toasts, removeToast } = usePushedToasts(props)
  return (
    <ToastRegion
      // The store expires each toast itself, so the region keeps no timer of its own.
      toasts={toasts.map(({ id, message, type, onClick }) => ({
        id,
        message,
        tone: type,
        duration: 0,
        onOpen: onClick,
      }))}
      onDismiss={removeToast}
    />
  )
}
