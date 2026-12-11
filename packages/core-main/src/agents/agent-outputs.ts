import { listRecords, setOutputs } from '../sessions/session-record-store.js'
import { readTranscriptUsage } from './transcript-usage.js'
import type { AgentOutput } from '../../../core-shared/src/types/index.js'

/** A new conversation in the same terminal starts a new transcript, so what an earlier one made is kept. */
function withKept(kept: AgentOutput[], read: AgentOutput[]): AgentOutput[] {
  const known = new Set(kept.map((output) => output.url))
  return [...kept, ...read.filter((output) => !known.has(output.url))]
}

/** Reads what the session's agent made from its transcript onto the session record. Never rejects:
 * a session with no transcript, or one not written yet, records nothing. */
export async function recordAgentOutputs(sessionId: string): Promise<void> {
  const record = listRecords().find((r) => r.sessionId === sessionId)
  const transcriptPath = record?.agent?.transcriptPath
  if (!transcriptPath) return
  try {
    const { outputs } = await readTranscriptUsage(transcriptPath)
    await setOutputs(sessionId, withKept(record.outputs ?? [], outputs))
  } catch {
    // An unreadable transcript, or a failed write, leaves the outputs recorded before.
  }
}
