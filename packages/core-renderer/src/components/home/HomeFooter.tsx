import React from 'react'
import { HOME_MEASURES } from '@terminator/extension-sdk/plain'
import { useHomeFeedStore } from '../../stores/home-feed.store'
import { useWorkThreads } from './useWorkThreads'
import { isKeptAside } from '../../home/settle'
import { useWeekMeasures, type WeekMeasures } from './useWeekMeasures'
import { ArchivedTasks } from './ArchivedTasks'
import { SettledTasks } from './SettledTasks'

/** "This week: 4 shipped · agents waited a median of 5 min on you"; null when neither is known. */
function weekSentence(shipped: number | null, week: WeekMeasures | null): string | null {
  const parts = [
    ...(shipped === null ? [] : [`${shipped} shipped`]),
    ...(week && week.waits > 0
      ? [`agents waited a median of ${Math.round(week.waitMedianMinutes)} min on you`]
      : []),
  ]
  return parts.length === 0 ? null : `This week: ${parts.join(' · ')}`
}

/** The week in one line, and the settled and archived tasks; nothing while all three are empty. */
export function HomeFooter(): React.JSX.Element | null {
  const shipped = useHomeFeedStore((s) => s.measures.find((m) => m.id === HOME_MEASURES.shipped))
  const week = useWeekMeasures()
  const { threads, settledThreads } = useWorkThreads()
  const sentence = weekSentence(shipped?.value ?? null, week)
  if (!sentence && settledThreads.length === 0 && !threads.some(isKeptAside)) return null
  return (
    <footer className="home-foot">
      {sentence && <span>{sentence}</span>}
      <span className="home-foot__spacer" />
      <SettledTasks />
      <ArchivedTasks />
    </footer>
  )
}
