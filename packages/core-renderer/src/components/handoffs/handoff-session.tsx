import React from 'react'
import { RotateCcw } from 'lucide-react'
import { Button } from '@terminator/extension-ui'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import type { AgentState } from '../../../../core-shared/src/types/index'
import type { SessionFacts } from '../../sidebar/session-facts'
import { planResume } from '../../sidebar/resume'
import { resumeSession } from '../../terminal/start-session'
import { revealSession } from '../../terminal/navigate-to-session'
import { openTerminal } from '../../mcp/renderer-tools'

// Where a handoff came from and how to get back to its session.

export type Step = Handoff['steps'][number]

interface HandoffSessionProps {
  handoff: Handoff
  /** The session that filed it, from sessionOfHandoff; null when none is known. */
  session: SessionFacts | null
}

/** The session that filed the handoff: its terminal, else the session its Claude conversation ran in. */
export function sessionOfHandoff(handoff: Handoff, facts: SessionFacts[]): SessionFacts | null {
  const { terminalId, claudeSessionId } = handoff
  return (
    facts.find((f) => terminalId !== null && f.sessionId === terminalId) ??
    facts.find((f) => claudeSessionId !== null && f.agent?.sessionId === claudeSessionId) ??
    null
  )
}

const RUNNING_STATE: Record<Exclude<AgentState, 'exited'>, string> = {
  working: 'working',
  'awaiting-input': 'needs you',
  idle: 'at the prompt',
}

export function isRunning(session: SessionFacts): boolean {
  return !session.isClosed && session.state !== 'exited'
}

function stateWords(session: SessionFacts): string {
  if (isRunning(session)) return RUNNING_STATE[session.state as keyof typeof RUNNING_STATE]
  return session.resumable ? 'closed, resumable' : 'closed'
}

/** "terminator · feat/env-tracking · Terminal 2 · needs you": where the handoff came from. */
export function sessionLine(handoff: Handoff, session: SessionFacts | null): string {
  const filedFromShell = isFiledFromShell(handoff)
  const live = session === null ? ['closed'] : [session.name, stateWords(session)]
  const parts = [handoff.workspaceName, handoff.branch, ...(filedFromShell ? ['No session'] : live)]
  return parts.filter((part) => part !== null && part !== '').join(' · ')
}

const PLACE_WORDS: Record<Step['where']['kind'], string> = {
  'mac-terminal': 'In a Mac terminal',
  environment: 'In the environment',
  browser: 'In a browser',
  app: 'In the app',
  other: '',
}

/** "In a Mac terminal, in ~/repos/terminator": where the operator does the step. */
export function placeWords({ kind, folder, url }: Step['where']): string {
  const at = folder !== undefined ? `in ${folder}` : url !== undefined ? `at ${url}` : ''
  return [PLACE_WORDS[kind], at].filter(Boolean).join(', ')
}

/** Brings the conversation back: through its session record while one is kept, else with
 * `claude --resume` in a new terminal in the folder it ran in. */
async function resumeHandoff(handoff: Handoff, session: SessionFacts | null): Promise<void> {
  if (session !== null && planResume(session) !== null) return resumeSession(session)
  await openTerminal({
    cwd: handoff.projectDir,
    command: `claude --resume ${handoff.claudeSessionId}`,
  })
}

/** Opens the running session, else resumes it; false when the handoff has no session to open. */
export function openHandoffSession({ handoff, session }: HandoffSessionProps): boolean {
  if (session !== null && isRunning(session)) {
    revealSession(session.sessionId)
    return true
  }
  if (handoff.claudeSessionId === null) return false
  void resumeHandoff(handoff, session)
  return true
}

export function SessionButton({ handoff, session }: HandoffSessionProps) {
  if (session !== null && isRunning(session)) {
    return (
      <Button shortcut="O" onClick={() => openHandoffSession({ handoff, session })}>
        Open session
      </Button>
    )
  }
  if (handoff.claudeSessionId === null) return null
  return (
    <Button icon={RotateCcw} shortcut="O" onClick={() => openHandoffSession({ handoff, session })}>
      Resume session
    </Button>
  )
}

/** Filed with neither a terminal nor a Claude conversation: there is no session to open. */
export function isFiledFromShell(handoff: Handoff): boolean {
  return handoff.claudeSessionId === null && handoff.terminalId === null
}
