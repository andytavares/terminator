// Checks for what the Desk keeps in localStorage. Hand-written: the renderer ships without zod.

type Fields = Record<string, unknown>

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Parked keys with when each was parked; the first version stored the keys alone, read as `now`. */
export function storedParkedOf(value: unknown, now: number): Record<string, number> | null {
  if (Array.isArray(value)) {
    if (!value.every((key) => typeof key === 'string')) return null
    return Object.fromEntries(value.map((key: string) => [key, now]))
  }
  if (!isObject(value) || !Object.values(value).every((at) => typeof at === 'number')) return null
  return value as Record<string, number>
}

/** Dismissed keys with the thread activity each was dismissed at. */
export function storedDismissedOf(value: unknown): Record<string, number> | null {
  if (!isObject(value) || !Object.values(value).every((at) => typeof at === 'number')) return null
  return value as Record<string, number>
}
