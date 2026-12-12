import React, { useState } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { Button, CodeBlock, RelativeTime } from '@terminator/extension-ui'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import type { AgentState } from '../../../../core-shared/src/types/index'
import type { SessionFacts } from '../../sidebar/session-facts'
import { planResume } from '../../sidebar/resume'
import { resumeSession } from '../../terminal/start-session'
import { revealSession } from '../../terminal/navigate-to-session'
import { openTerminal } from '../../mcp/renderer-tools'
import { useHandoffsStore } from '../../stores/handoffs.store'
import './HandoffCard.css'

type Step = Handoff['steps'][number]

export interface HandoffCardProps {
  handoff: Handoff
  /** The session that filed it, from sessionOfHandoff; null when none is known. */
  session: SessionFacts | null
  /** The titles of the open handoffs to do first. */
  waitsOn: string[]
  initiallyOpen: boolean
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

function isRunning(session: SessionFacts): boolean {
  return !session.isClosed && session.state !== 'exited'
}

function stateWords(session: SessionFacts): string {
  if (isRunning(session)) return RUNNING_STATE[session.state as keyof typeof RUNNING_STATE]
  return session.resumable ? 'closed, resumable' : 'closed'
}

/** "terminator · feat/env-tracking · Terminal 2 · needs you": where the handoff came from. */
function sessionLine(handoff: Handoff, session: SessionFacts | null): string {
  const filedFromShell = handoff.claudeSessionId === null && handoff.terminalId === null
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
function placeWords({ kind, folder, url }: Step['where']): string {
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

function SessionButton({ handoff, session }: Pick<HandoffCardProps, 'handoff' | 'session'>) {
  if (session !== null && isRunning(session)) {
    return <Button onClick={() => revealSession(session.sessionId)}>Open session</Button>
  }
  if (handoff.claudeSessionId === null) return null
  return (
    <Button icon={RotateCcw} onClick={() => void resumeHandoff(handoff, session)}>
      Resume session
    </Button>
  )
}

function HandoffStep({ step }: { step: Step }): React.JSX.Element {
  return (
    <li className="handoff-card__step">
      <span>
        {step.action}. {placeWords(step.where)}
      </span>
      {step.command !== undefined && <CodeBlock code={step.command} language="bash" />}
      <span className="handoff-card__note">Expect: {step.expect}</span>
      <span className="handoff-card__note">If not: {step.ifNot}</span>
    </li>
  )
}

function HandoffDetails({ handoff }: { handoff: Handoff }): React.JSX.Element {
  return (
    <>
      <p className="handoff-card__note">Why: {handoff.why}</p>
      <ol className="handoff-card__steps">
        {handoff.steps.map((step, index) => (
          <HandoffStep key={index} step={step} />
        ))}
      </ol>
      <p className="handoff-card__note">Done when: {handoff.doneWhen}</p>
    </>
  )
}

function HandoffActions({ handoff, session }: Pick<HandoffCardProps, 'handoff' | 'session'>) {
  const { complete, reopen } = useHandoffsStore.getState()
  if (handoff.status === 'done') {
    return (
      <>
        {handoff.doneBy === 'agent' && (
          <span className="handoff-card__muted">Done, checked by the agent</span>
        )}
        <Button onClick={() => void reopen(handoff.id)}>Reopen</Button>
      </>
    )
  }
  return (
    <>
      <SessionButton handoff={handoff} session={session} />
      <Button variant="primary" icon={Check} onClick={() => void complete(handoff.id)}>
        Mark done
      </Button>
    </>
  )
}

function HandoffFooter(props: Omit<HandoffCardProps, 'initiallyOpen'> & { open: boolean }) {
  const { handoff, session, waitsOn, open } = props
  return (
    <div className="handoff-card__row">
      {waitsOn.map((title) => (
        <span key={title} className="handoff-card__note">
          After: {title}
        </span>
      ))}
      {!open && <span className="handoff-card__muted">{handoff.steps.length} steps</span>}
      <span className="handoff-card__spacer" />
      <HandoffActions handoff={handoff} session={session} />
    </div>
  )
}

/** Whether the card shows its steps: a click toggles it, and it opens again when the screen
 * focuses it (https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes). */
function useExpanded(initiallyOpen: boolean): [boolean, () => void] {
  const [open, setOpen] = useState(initiallyOpen)
  const [focused, setFocused] = useState(initiallyOpen)
  if (focused !== initiallyOpen) {
    setFocused(initiallyOpen)
    if (initiallyOpen) setOpen(true)
  }
  return [open, () => setOpen(!open)]
}

/** One handoff: its title and session, and once opened its full steps. */
export function HandoffCard({ handoff, session, waitsOn, initiallyOpen }: HandoffCardProps) {
  const [open, toggle] = useExpanded(initiallyOpen)
  return (
    <article className="handoff-card" aria-label={handoff.title}>
      <div className="handoff-card__row">
        <button type="button" className="handoff-card__title" aria-expanded={open} onClick={toggle}>
          {handoff.title}
        </button>
        <span className="handoff-card__muted">
          <RelativeTime value={handoff.createdAt} />
        </span>
      </div>
      <div className="handoff-card__muted">{sessionLine(handoff, session)}</div>
      {open && <HandoffDetails handoff={handoff} />}
      <HandoffFooter handoff={handoff} session={session} waitsOn={waitsOn} open={open} />
    </article>
  )
}
