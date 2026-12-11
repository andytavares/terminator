import { listRecords, setOutputs } from '../sessions/session-record-store.js'
import { readTranscriptUsage } from './transcript-usage.js'

/** Reads what the session's agent made from its transcript onto the session record. Never rejects:
 * a session with no transcript, or one not written yet, records nothing. */
export async function recordAgentOutputs(sessionId: string): Promise<void> {
  const record = listRecords().find((r) => r.sessionId === sessionId)
  const transcriptPath = record?.agent?.transcriptPath
  if (!transcriptPath) return
  try {
    await setOutputs(sessionId, (await readTranscriptUsage(transcriptPath)).outputs)
  } catch {
    // An unreadable transcript, or a failed write, leaves the outputs recorded before.
  }
}
