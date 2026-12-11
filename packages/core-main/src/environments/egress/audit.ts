import { z } from 'zod'
import type { EgressEvent } from '../../../../core-shared/src/schemas/environment.schema.js'

/** The fields of an iron-proxy request line that the log keeps. */
const AuditLineSchema = z.object({
  time: z.string(),
  msg: z.literal('request'),
  audit: z.object({
    host: z.string(),
    method: z.string(),
    path: z.string(),
    action: z.enum(['allow', 'reject']),
    status_code: z.number().int().nullable().default(null),
  }),
  rejected_by: z.string().nullable().default(null),
})

/** One stderr line as an event, or null for any line that is not a request decision. */
export function parseAuditLine(line: string): EgressEvent | null {
  let json: unknown
  try {
    json = JSON.parse(line)
  } catch {
    return null
  }
  const parsed = AuditLineSchema.safeParse(json)
  if (!parsed.success) return null
  const { time, audit, rejected_by } = parsed.data
  return {
    at: time,
    host: audit.host.replace(/:443$/, ''),
    method: audit.method,
    path: audit.path,
    action: audit.action === 'reject' ? 'block' : 'allow',
    status: audit.status_code,
    rejectedBy: rejected_by,
  }
}

export interface AuditLog {
  push(event: EgressEvent): void
  /** The newest events, newest last. */
  list(options: { blockedOnly: boolean; limit: number }): EgressEvent[]
}

export function createAuditLog(cap = 500): AuditLog {
  const events: EgressEvent[] = []
  return {
    push(event) {
      events.push(event)
      if (events.length > cap) events.shift()
    },
    list({ blockedOnly, limit }) {
      const kept = blockedOnly ? events.filter((event) => event.action === 'block') : events
      return kept.slice(-limit)
    },
  }
}
