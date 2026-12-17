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

export interface TodayHeadlineProps {
  now: number
  /** Every open ask, before the search narrows the sheets. */
  asks: number
  /** Tasks marked done since midnight. */
  doneToday: number
}

/** The date, then Today's status in one line: who needs you, and the tasks done today. */
export function TodayHeadline({ now, asks, doneToday }: TodayHeadlineProps): React.JSX.Element {
  return (
    <header className="today-head">
      <div className="today-head__date">{deskDate(now)}</div>
      <h1 className="today-head__title">
        {askLine(asks)}
        {doneToday > 0 && (
          <>
            {' '}
            <span className="today-head__muted">{`${doneToday} ${plural(doneToday, 'task')} done today.`}</span>
          </>
        )}
      </h1>
    </header>
  )
}
