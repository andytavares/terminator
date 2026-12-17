import React, { useEffect, useState } from 'react'
import { plural } from '@terminator/extension-sdk/plain'
import { useWeekMeasures, type WeekMeasures } from './useWeekMeasures'

/** Minutes agents sat waiting on the operator since midnight; null until the main process answers. */
function useWaitedOnYouToday(now: number): number | null {
  const [minutes, setMinutes] = useState<number | null>(null)
  useEffect(() => {
    const midnight = new Date(now).setHours(0, 0, 0, 0)
    void window.electronAPI?.attention
      ?.measures({ window: { from: midnight, to: now } })
      .then((result) => setMinutes(result.data.waitedOnYouToday))
      .catch(() => setMinutes(null))
  }, [now])
  return minutes
}

/** Today's wait, set against this week's median once the week has waits. */
function todayWaitSentence(todayMinutes: number, week: WeekMeasures | null): string {
  const today = `Agents waited on you ${todayMinutes} ${plural(todayMinutes, 'minute')} today`
  if (!week || week.waits === 0) return `${today}.`
  return `${today}, against a ${Math.round(week.waitMedianMinutes)} minute median this week.`
}

/** One quiet line on the day's wait, or nothing until it is known and above zero. */
export function WaitedOnYou({ now }: { now: number }): React.JSX.Element | null {
  const minutes = useWaitedOnYouToday(now)
  const week = useWeekMeasures()
  if (minutes === null || Math.round(minutes) === 0) return null
  return <p className="today-wait">{todayWaitSentence(Math.round(minutes), week)}</p>
}
