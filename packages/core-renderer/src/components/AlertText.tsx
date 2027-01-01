import React from 'react'
import { ArrowRight } from 'lucide-react'
import { RelativeTime } from '@terminator/extension-ui'

interface AlertTextProps {
  title: string
  message?: string
  at: number | string
  /** The name of the extension that raised it. */
  source?: string
  /** Goes to what the alert is about. Without one the words are not a button. */
  onOpen?: () => void
}

/** What an alert says. As a button its click area is the whole row, under the row's own buttons, so
 * those stay separate controls for the keyboard and a screen reader. */
export function AlertText({
  title,
  message,
  at,
  source,
  onOpen,
}: AlertTextProps): React.JSX.Element {
  const text = (
    <>
      <span className="notif-item__title">{title}</span>
      {message && <span className="notif-item__message">{message}</span>}
      <span className="notif-item__meta">
        <span className="notif-item__time">
          <RelativeTime value={at} />
        </span>
        {source && <span className="notif-item__source">{source}</span>}
      </span>
    </>
  )
  if (onOpen === undefined) return <div className="notif-item__text">{text}</div>
  return (
    <button type="button" className="notif-item__text notif-item__open" onClick={onOpen}>
      {text}
    </button>
  )
}

/** At the end of a row that leads somewhere. */
export function AlertArrow(): React.JSX.Element {
  return <ArrowRight className="notif-item__arrow" aria-hidden="true" />
}
