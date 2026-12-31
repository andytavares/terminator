/**
 * What a calendar day is carrying.
 *
 * Pure, and kept out of the component so it can be tested without a DOM — the
 * cell used to say only its own date, which the grid already shows, so a month
 * of dots could not be read without clicking into every day.
 */

import { localDate } from '../utils/local-date'

/** Statuses that still want something from you. */
const UNFINISHED = new Set(['open', 'in-progress', 'in-review', 'blocked'])

function taskCount(rows: { count: number }[]): number {
  return rows.reduce((total, row) => total + row.count, 0)
}

/**
 * What a day is carrying, for the cell's accessible name and tooltip.
 *
 * The cell used to say only its own date, which a calendar grid already shows —
 * so a month of dots could not be read without clicking into every day.
 */
export function dayLoadLabel(dateStr: string, rows: { status: string; count: number }[]): string {
  if (rows.length === 0) return `${dateStr} · nothing`
  const open = taskCount(rows.filter((r) => UNFINISHED.has(r.status)))
  if (open === 0) return `${dateStr} · ${taskCount(rows)} done`
  return `${dateStr} · ${open} of ${taskCount(rows)} still open`
}

/** A past day still holding unfinished work. */
export function isOverdue(dateStr: string, rows: { status: string }[], todayStr: string): boolean {
  return dateStr < todayStr && rows.some((r) => UNFINISHED.has(r.status))
}

/** The seven days of the week containing `dateStr`, Sunday first. */
export function weekOf(dateStr: string): string[] {
  const [y, m, d] = dateStr.split('-').map(Number)
  const anchor = new Date(y, m - 1, d)
  const start = new Date(anchor)
  start.setDate(anchor.getDate() - anchor.getDay())
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(start)
    day.setDate(start.getDate() + i)
    return localDate(day)
  })
}

/**
 * "Sat 5" — enough to recognise the row without repeating the year.
 *
 * Composed rather than asking Intl for both fields at once: en-US orders that
 * combination as "5 Sat", which reads as a quantity before it reads as a date.
 */
export function shortDay(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const weekday = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short' })
  return `${weekday} ${d}`
}

/** What a day in the week list carries: its open tasks, else what it finished. */
export function weekDaySummary(rows: { status: string; count: number }[]): string {
  if (rows.length === 0) return 'Nothing due'
  const open = taskCount(rows.filter((r) => UNFINISHED.has(r.status)))
  return open > 0 ? `${open} open` : `${taskCount(rows)} done`
}
