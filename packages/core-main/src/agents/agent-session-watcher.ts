import * as fs from 'node:fs'
import * as path from 'node:path'
import type { AgentConversation, SessionSnapshot } from '../../../core-shared/src/types/index.js'
import { parseHookReport } from '../../../core-shared/src/agent-sessions/report.js'
import { listRecords, setAgent } from '../sessions/session-record-store.js'
import { reportDirectory } from './claude-hook.js'
import { recordAgentOutputs } from './agent-outputs.js'
import { makeLogger } from '../logger.js'

// Folding what the capture hook writes into the session records.
//
// The hook is a separate process with no route into this one, so a file is the
// channel: one per terminal, replaced each time that terminal's agent reports.
// Watching the directory is what makes a conversation resumable seconds after
// it starts, without polling.

export interface WatcherOptions {
  /** Where the named terminal lives, or null when this process does not know it. */
  snapshotFor: (sessionId: string) => SessionSnapshot | null
  /** The branch of the worktree an agent runs in, or null when it is not a worktree of the
   * project's repository. Absent: no branch is recorded. */
  branchOf?: (cwd: string, projectId: string) => Promise<string | null>
}

const logger = makeLogger('agent-session-watcher')

type HookReport = NonNullable<ReturnType<typeof parseHookReport>>

/** Adds the worktree's branch to a conversation already recorded, once git answers. It writes only
 * while the record still holds this conversation and its terminal is open. */
async function addBranch(
  snapshot: SessionSnapshot,
  conversation: AgentConversation,
  options: WatcherOptions
): Promise<void> {
  const branch = (await options.branchOf?.(conversation.cwd, snapshot.projectId)) ?? null
  if (branch === null) return
  const record = listRecords().find((r) => r.sessionId === snapshot.sessionId)
  if (record?.closedAt !== undefined || record?.agent?.sessionId !== conversation.sessionId) return
  await setAgent(snapshot, { ...conversation, branch }).catch(() => undefined)
}

function conversationOf(report: HookReport, branch: string | null): AgentConversation {
  return {
    agentId: report.provider,
    transport: 'tui',
    sessionId: report.sessionId,
    transcriptPath: report.transcriptPath,
    cwd: report.cwd,
    branch,
    capturedAt: report.at,
  }
}

/** Folds one report in and deletes it, so each is handled once however many events announce it;
 * one for a terminal this process cannot place is stale and deleted too. Renamed before it is read,
 * so a report the hook writes meanwhile lands as a new file instead of being deleted unread. */
function consume(file: string, options: WatcherOptions): void {
  const claimed = `${file}.claimed`
  try {
    fs.renameSync(file, claimed)
  } catch {
    return // Already handled by an earlier event.
  }
  try {
    const report = parseHookReport(JSON.parse(fs.readFileSync(claimed, 'utf8')))
    const snapshot = report && options.snapshotFor(report.terminal)
    if (report && snapshot) {
      const conversation = conversationOf(report, null)
      void setAgent(snapshot, conversation).then(() => {
        void recordAgentOutputs(snapshot.sessionId)
        return addBranch(snapshot, conversation, options)
      })
    }
  } catch {
    // Not a report, or unreadable: nothing to record.
  } finally {
    fs.rmSync(claimed, { recursive: true, force: true })
  }
}

function consumeDirectory(directory: string, options: WatcherOptions): void {
  let names: string[]
  try {
    names = fs.readdirSync(directory)
  } catch {
    return
  }
  for (const name of names) {
    if (name.endsWith('.json')) consume(path.join(directory, name), options)
  }
}

const ARMED_PROBE = '.armed'
const PROBE_RETRY_MS = 50
const PROBE_TRIES = 40

/** Writes the probe file until the watch reports it, which is the only proof the watch is armed:
 * macOS arms `fs.watch` a moment after it returns and has no event for it
 * (https://nodejs.org/api/fs.html#caveats). Returns how to stop trying. */
export function probeUntilArmed(directory: string, isArmed: () => boolean): () => void {
  const probe = path.join(directory, ARMED_PROBE)
  let timer: NodeJS.Timeout | undefined
  const tryOnce = (triesLeft: number): void => {
    if (isArmed() || triesLeft === 0) return
    fs.writeFileSync(probe, String(triesLeft))
    timer = setTimeout(() => tryOnce(triesLeft - 1), PROBE_RETRY_MS)
  }
  tryOnce(PROBE_TRIES)
  return () => {
    clearTimeout(timer)
    fs.rmSync(probe, { force: true })
  }
}

/** Watches for reported conversations (`fs.watch`, ADR-005) and returns the way to stop. The
 * directory is read at startup, for reports written while the app was closed, and once more when
 * the watch proves it is armed, for reports written before that. */
export function startAgentSessionWatcher(options: WatcherOptions): () => void {
  const directory = reportDirectory()
  fs.mkdirSync(directory, { recursive: true })
  let armed = false
  let stopProbing = (): void => undefined

  const watcher = fs.watch(directory, (_event, name) => {
    if (!armed) {
      armed = true
      stopProbing()
      consumeDirectory(directory, options)
    } else if (name === null) consumeDirectory(directory, options)
    else if (name.endsWith('.json')) consume(path.join(directory, name), options)
  })
  watcher.on('error', (error) =>
    logger.error('agent session report watch failed', { error: String(error) })
  )
  consumeDirectory(directory, options)
  stopProbing = probeUntilArmed(directory, () => armed)
  return () => {
    stopProbing()
    watcher.close()
  }
}
