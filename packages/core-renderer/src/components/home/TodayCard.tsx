import React from 'react'
import { HOME_MEASURES, plural } from '@terminator/extension-sdk/plain'
import { useHomeFeedStore } from '../../stores/home-feed.store'

function Metric({ value, label }: { value: number; label: string }): React.JSX.Element {
  return (
    <div className="today-card__metric">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  )
}

/** Today in numbers: asks handled, and work shipped once an extension measures it. */
export function TodayCard({ doneToday }: { doneToday: number }): React.JSX.Element {
  const shipped = useHomeFeedStore((s) => s.measures.find((m) => m.id === HOME_MEASURES.shipped))
  return (
    <section className="today-card" aria-label="Today">
      <h2 className="today-card__head">Today</h2>
      <div className="today-card__metrics">
        <Metric value={doneToday} label={`${plural(doneToday, 'ask')} handled`} />
        {shipped && <Metric value={shipped.value} label="shipped this week" />}
      </div>
    </section>
  )
}
