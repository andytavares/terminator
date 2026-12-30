// The backend's clock (ADR 108). Backend only: the view has no Temporal.

// Node 24's Temporal, which the specs run on, has no Temporal.Now.timeZoneId().
function systemTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/** An instant, given in epoch milliseconds, on the wall clock of the machine's time zone. */
export function zonedAt(epochMilliseconds: number): Temporal.ZonedDateTime {
  const instant = Temporal.Instant.fromEpochMilliseconds(epochMilliseconds)
  return instant.toZonedDateTimeISO(systemTimeZone())
}

/** Now, on the wall clock of the machine's time zone. */
export function zonedNow(): Temporal.ZonedDateTime {
  // Date.now(), not Temporal.Now: vitest 4.1's fake timers replace Date only.
  return zonedAt(Date.now())
}

/** Today's local date as YYYY-MM-DD: how a daily log is named and every date is stored. */
export function today(): string {
  return zonedNow().toPlainDate().toString()
}

/** Midnight, in the machine's time zone, at the start of a YYYY-MM-DD date. */
export function startOfLocalDay(date: string): Temporal.ZonedDateTime {
  return Temporal.PlainDate.from(date).toZonedDateTime(systemTimeZone())
}

/** An instant as created_at and updated_at hold it: what Date.toISOString() writes. */
export function storedInstant(at: Temporal.ZonedDateTime): string {
  return at.toInstant().toString({ fractionalSecondDigits: 3 })
}
