/** The calendar's month rows and status dots, shared by the drawer and the week strip. */

export type DayData = { date: string; status: string; count: number }

export type DayMap = Map<string, DayData[]>

const STATUS_DOT_CLASS: Record<string, string> = {
  open: 'cal-dot--open',
  'in-progress': 'cal-dot--progress',
  'in-review': 'cal-dot--review',
  blocked: 'cal-dot--blocked',
  done: 'cal-dot--done',
  migrated: 'cal-dot--migrated',
  cancelled: 'cal-dot--cancelled',
}

/** @internal */
export function statusDotClass(status: string): string {
  return `cal-dot ${STATUS_DOT_CLASS[status] ?? 'cal-dot--open'}`
}

/** The month's day rows, grouped by date; null when the month could not be read. */
export async function fetchMonth(year: number, month: number): Promise<DayMap | null> {
  try {
    const result = await window.electronAPI.extensionBridge.invoke(
      'task-vault:vault:get-calendar-month',
      { year, month }
    )
    if (!result || typeof result !== 'object' || !('days' in result)) return null
    const map: DayMap = new Map()
    for (const row of (result as { days: DayData[] }).days) {
      map.set(row.date, [...(map.get(row.date) ?? []), row])
    }
    return map
  } catch {
    return null
  }
}
