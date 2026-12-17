const MINUTE_MS = 60_000

/** Whole minutes since the start, at least one. */
const minutesSince = (startedAt: string, now: number): number =>
  Math.max(1, Math.floor((now - Date.parse(startedAt)) / MINUTE_MS))

const counted = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`

/** "Up 14m", "Up 3h 12m" or "Up 2d 4h" since the environment started; null when that is unknown. */
export function uptimeLabel(startedAt: string | null, now: number): string | null {
  if (startedAt === null) return null
  const minutes = minutesSince(startedAt, now)
  if (minutes < 60) return `Up ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Up ${hours}h ${minutes % 60}m`
  return `Up ${Math.floor(hours / 24)}d ${hours % 24}h`
}

/** "Up for 14 minutes.", "Up for 3 hours." or "Up for 2 days."; null when the start is unknown. */
export function uptimeSentence(startedAt: string | null, now: number): string | null {
  if (startedAt === null) return null
  const minutes = minutesSince(startedAt, now)
  if (minutes < 60) return `Up for ${counted(minutes, 'minute')}.`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Up for ${counted(hours, 'hour')}.`
  return `Up for ${counted(Math.floor(hours / 24), 'day')}.`
}
