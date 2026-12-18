import * as fs from 'node:fs'
import * as path from 'node:path'
import {
  askChangeOf,
  isFocusReport,
  isNavigationKey,
  parseAskReport,
  turnChangeOf,
  type AgentAsk,
  type AskReport,
} from '../../../core-shared/src/agent-sessions/ask.js'
import { endTurn, setTurn } from './agent-turns.js'
import { asksDirectory } from './claude-hook.js'
import { recordAgentOutputs } from './agent-outputs.js'
import { probeUntilArmed } from './agent-session-watcher.js'
import { makeLogger } from '../logger.js'

// One file per hook event, named by the time it was written and claimed by rename before it is
// read (as agent-session-watcher does). Oldest first, so a stop after a notification wins.
// The ask lives in main because both the hook and the keystrokes arrive here.

export type AskListener = (sessionId: string, ask: AgentAsk | null) => void
export type FirstPromptListener = (sessionId: string, prompt: string) => void

const logger = makeLogger('ask-watcher')
const asks = new Map<string, AgentAsk>()
const listeners = new Set<AskListener>()
const firstPromptListeners = new Set<FirstPromptListener>()
/** Terminals whose first prompt was told in this run of the app. */
const prompted = new Set<string>()

export function onAskChange(listener: AskListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The first prompt with text of each terminal, once per run of the app (session naming). */
export function onFirstPrompt(listener: FirstPromptListener): () => void {
  firstPromptListeners.add(listener)
  return () => firstPromptListeners.delete(listener)
}

function noteFirstPrompt(report: AskReport): void {
  if (report.event !== 'prompt' || report.prompt === '' || prompted.has(report.terminal)) return
  prompted.add(report.terminal)
  for (const listener of firstPromptListeners) listener(report.terminal, report.prompt)
}

function announce(sessionId: string, ask: AgentAsk | null): void {
  for (const listener of listeners) listener(sessionId, ask)
}

/** Every terminal that has an ask now, for a window that opens after one was raised. */
export function currentAsks(): Array<{ sessionId: string; ask: AgentAsk }> {
  return [...asks].map(([sessionId, ask]) => ({ sessionId, ask }))
}

/** The operator typed to the terminal, which answers whatever was asked. */
export function clearAsk(sessionId: string): void {
  if (asks.delete(sessionId)) announce(sessionId, null)
}

/** An ACP agent waits on a permission answer: shown like a hook's ask, until `clearAsk`. */
export function raiseAsk(sessionId: string, ask: AgentAsk): void {
  asks.set(sessionId, ask)
  announce(sessionId, ask)
}

// Claude Code's interrupt keys. An interrupted turn sends no Stop hook
// (https://code.claude.com/docs/en/hooks#stop), so the key itself ends it.
const INTERRUPT_KEYS: readonly string[] = ['\x1b', '\x03']

/** Input answers the ask, unless it only reports focus or moves a picker. A question waits for its
 * answered report instead, so only Esc or Ctrl+C, which also end the turn, lift it early. */
export function noteTerminalInput(sessionId: string, data: string): void {
  if (isFocusReport(data) || isNavigationKey(data)) return
  const interrupt = INTERRUPT_KEYS.includes(data)
  if (interrupt || asks.get(sessionId)?.endsOn !== 'answer') clearAsk(sessionId)
  if (interrupt) endTurn(sessionId)
}

/** A notification that would replace a question still being answered, which it only restates. */
function replacesQuestion(report: AskReport): boolean {
  return report.event === 'notification' && asks.get(report.terminal)?.endsOn === 'answer'
}

function applyAskReport(file: string): void {
  const claimed = `${file}.claimed`
  try {
    fs.renameSync(file, claimed)
  } catch {
    return // Already handled by an earlier event.
  }
  try {
    const report = parseAskReport(JSON.parse(fs.readFileSync(claimed, 'utf8')))
    if (report === null) return
    const inTurn = turnChangeOf(report)
    if (inTurn !== null) setTurn(report.terminal, inTurn)
    if (inTurn === false) void recordAgentOutputs(report.terminal)
    const change = askChangeOf(report)
    if (change.kind === 'set' && !replacesQuestion(report)) {
      asks.set(report.terminal, change.ask)
      announce(report.terminal, change.ask)
    } else if (change.kind === 'clear') clearAsk(report.terminal)
    noteFirstPrompt(report)
  } catch {
    // Not a report, or unreadable: nothing to record.
  } finally {
    fs.rmSync(claimed, { recursive: true, force: true })
  }
}

function applyDirectory(directory: string): void {
  let names: string[]
  try {
    names = fs.readdirSync(directory)
  } catch {
    return
  }
  const reports = names.filter((name) => name.endsWith('.json')).sort()
  for (const name of reports) applyAskReport(path.join(directory, name))
}

/** Watches for asks (`fs.watch`, ADR-005) and returns the way to stop. Any event re-reads the
 * directory; the first one, which proves the watch is armed, also picks up what arrived before it. */
export function startAskWatcher(): () => void {
  const directory = asksDirectory()
  fs.mkdirSync(directory, { recursive: true })
  // A file left by a previous run describes a question nobody is waiting on any more.
  for (const name of fs.readdirSync(directory))
    fs.rmSync(path.join(directory, name), { force: true })
  let armed = false
  let stopArmingProbe = (): void => undefined
  const watcher = fs.watch(directory, () => {
    armed = true
    stopArmingProbe()
    applyDirectory(directory)
  })
  watcher.on('error', (error) => logger.error('ask watch failed', { error: String(error) }))
  stopArmingProbe = probeUntilArmed(directory, () => armed)
  return () => {
    stopArmingProbe()
    watcher.close()
  }
}
