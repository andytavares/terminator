import React, { useEffect, useState } from 'react'
import { useVaultStore } from '../stores/vault.store'
import { shortDay, weekDaySummary, weekOf } from '../state/calendar-load'
import { fetchMonth, statusDotClass, type DayData, type DayMap } from './calendar-data'

const MOST_SQUARES = 5

interface WeekStripProps {
  /** The day on the page; the strip shows its week. */
  shownDate: string
  onPick: (date: string) => void
}

/** The day rows of a week, which can span two months; reloaded when any task changes. */
function useWeekRows(week: string[]): DayMap {
  const { calendarRefreshKey } = useVaultStore()
  const [rows, setRows] = useState<DayMap>(new Map())
  const months = [...new Set(week.map((date) => date.slice(0, 7)))]
  useEffect(() => {
    let current = true
    void Promise.all(
      months.map((yearMonth) =>
        fetchMonth(Number(yearMonth.slice(0, 4)), Number(yearMonth.slice(5)))
      )
    ).then((maps) => {
      if (current) setRows(new Map(maps.flatMap((map) => [...(map ?? new Map())])))
    })
    return () => {
      current = false
    }
  }, [months.join(), calendarRefreshKey]) // eslint-disable-line react-hooks/exhaustive-deps
  return rows
}

function DaySquares({ rows }: { rows: DayData[] }) {
  const squares = rows.flatMap((row) => Array<string>(row.count).fill(row.status))
  return (
    <span className="week-strip__squares" aria-hidden="true">
      {squares.slice(0, MOST_SQUARES).map((status, index) => (
        <span key={index} className={statusDotClass(status)} />
      ))}
    </span>
  )
}

/** The week of the day on the page, one button a day. */
export function WeekStrip({ shownDate, onPick }: WeekStripProps): React.JSX.Element {
  const week = weekOf(shownDate)
  const rows = useWeekRows(week)
  return (
    <nav className="week-strip" aria-label="This week">
      {week.map((date) => {
        const dayRows = rows.get(date) ?? []
        const summary = weekDaySummary(dayRows)
        return (
          <button
            key={date}
            className="week-strip__day"
            aria-label={`${shortDay(date)} · ${summary}`}
            aria-current={date === shownDate ? 'date' : undefined}
            onClick={() => onPick(date)}
          >
            <span className="week-strip__name">{shortDay(date)}</span>
            <DaySquares rows={dayRows} />
            <span className="week-strip__summary">{summary}</span>
          </button>
        )
      })}
    </nav>
  )
}
