import React from 'react'
import { plural } from '@terminator/extension-sdk/plain'
import { QuietHeadline } from './QuietDesk'

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

/** "Three" up to nine, then the digits: a headline reads as a sentence. */
function countWord(count: number): string {
  return NUMBER_WORDS[count] ?? String(count)
}

/** "Saturday 18 October". */
function deskDate(now: number): string {
  const day = new Date(now)
  const formatPart = (options: Intl.DateTimeFormatOptions): string =>
    day.toLocaleDateString('en-GB', options)
  return `${formatPart({ weekday: 'long' })} ${formatPart({ day: 'numeric' })} ${formatPart({ month: 'long' })}`
}

function askLine(asks: number): React.ReactNode {
  if (asks === 0) return <QuietHeadline />
  return `${countWord(asks)} ${plural(asks, 'agent')} ${asks === 1 ? 'needs' : 'need'} you.`
}

function workingLine(working: number): string {
  if (working === 0) return 'Nothing is working.'
  return `${countWord(working)} ${working === 1 ? 'is' : 'are'} working.`
}

export interface TodayHeadlineProps {
  now: number
  /** Every open ask, before the search narrows the sheets. */
  asks: number
  /** Sessions working right now. */
  working: number
  /** Drawn at the date line's end: the search field. */
  children?: React.ReactNode
}

/** The date, then Today's status as two lines: who needs you, and who is working. */
export function TodayHeadline({
  now,
  asks,
  working,
  children,
}: TodayHeadlineProps): React.JSX.Element {
  return (
    <header className="today-head">
      <div className="today-head__date">
        <span>{deskDate(now)}</span>
        {children}
      </div>
      <h1 className="today-head__title">
        <span>{askLine(asks)}</span>{' '}
        <span className="today-head__muted">{workingLine(working)}</span>
      </h1>
    </header>
  )
}
