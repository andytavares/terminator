import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentUpdate } from '@terminator/extension-sdk'

export interface TimedUpdate {
  at: number
  update: AgentUpdate
}

export interface AgentLog {
  append(sessionId: string, update: AgentUpdate, at: number): void
  /** The updates of a session in the order they arrived; empty when it has none. */
  readHistory(sessionId: string): AgentUpdate[]
  /** The updates of a session with the time each arrived, in the order they arrived. */
  readTimedHistory(sessionId: string): TimedUpdate[]
  /** Deletes every log nothing was written to within `maxAgeMs`. */
  prune(maxAgeMs: number): void
  /** Deletes the log of one session; nothing when it has none. */
  remove(sessionId: string): void
}

/** The timed update a line holds; none for an empty line, one half written when the app stopped, or one without a time. */
function timedUpdateOf(line: string): TimedUpdate[] {
  try {
    const entry = JSON.parse(line) as TimedUpdate
    return typeof entry.at === 'number' ? [entry] : []
  } catch {
    return []
  }
}

/** One JSON line `{ at, update }` per update, in `<directory>/<sessionId>.jsonl`. */
export function createAgentLog({
  directory,
  now,
}: {
  directory: string
  now: () => number
}): AgentLog {
  const fileOf = (sessionId: string): string =>
    join(directory, `${encodeURIComponent(sessionId)}.jsonl`)
  const readTimedHistory = (sessionId: string): TimedUpdate[] =>
    readLines(fileOf(sessionId)).flatMap(timedUpdateOf)
  return {
    append(sessionId, update, at) {
      mkdirSync(directory, { recursive: true })
      appendFileSync(fileOf(sessionId), `${JSON.stringify({ at, update })}\n`)
    },
    readHistory: (sessionId) => readTimedHistory(sessionId).map(({ update }) => update),
    readTimedHistory,
    prune(maxAgeMs) {
      const oldest = now() - maxAgeMs
      for (const file of logFilesIn(directory)) {
        if (lastWritten(file) < oldest) rmSync(file, { force: true })
      }
    },
    remove(sessionId) {
      rmSync(fileOf(sessionId), { force: true })
    },
  }
}

/** When the file was last written; never for one that cannot be read, so it is left alone. */
function lastWritten(file: string): number {
  try {
    return statSync(file).mtimeMs
  } catch {
    return Infinity
  }
}

/** The file's lines; none when it does not exist. */
function readLines(file: string): string[] {
  try {
    return readFileSync(file, 'utf8').split('\n')
  } catch {
    return []
  }
}

function logFilesIn(directory: string): string[] {
  try {
    return readdirSync(directory)
      .filter((name) => name.endsWith('.jsonl'))
      .map((name) => join(directory, name))
  } catch {
    return [] // No folder yet: nothing was ever logged.
  }
}
