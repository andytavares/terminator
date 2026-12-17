import React from 'react'
import { Check, CircleCheck, Flag, Lock, RotateCcw } from 'lucide-react'
import { Button, RelativeTime } from '@terminator/extension-ui'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import type { SessionFacts } from '../../sidebar/session-facts'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { isFiledFromShell, isRunning, SessionButton, sessionLine } from './handoff-session'
import { HandoffStep } from './HandoffStep'
import './HandoffReader.css'

export interface HandoffReaderProps {
  handoff: Handoff
  /** The session that filed it, from sessionOfHandoff; null when none is known. */
  session: SessionFacts | null
  /** The titles of the open handoffs to do first. */
  waitsOn: string[]
  /** The title of the handoff after this one in the queue, if any. */
  nextTitle: string | null
  onMarkDone: () => void
}

function DoneBanner({ handoff }: { handoff: Handoff }): React.JSX.Element {
  return (
    <div className="handoff-reader__banner">
      <CircleCheck aria-hidden="true" />
      <span className="handoff-reader__banner-words">
        {handoff.doneBy === 'agent' ? (
          'Checked by the agent'
        ) : (
          <>Done {handoff.doneAt !== null && <RelativeTime value={handoff.doneAt} />}, by you</>
        )}
      </span>
      <Button
        size="sm"
        icon={RotateCcw}
        shortcut="R"
        onClick={() => void useHandoffsStore.getState().reopen(handoff.id)}
      >
        Reopen
      </Button>
    </div>
  )
}

function ReaderSession({ handoff, session }: Pick<HandoffReaderProps, 'handoff' | 'session'>) {
  const live = session !== null && isRunning(session)
  return (
    <div className="handoff-reader__session">
      <span
        aria-hidden="true"
        className={live ? 'handoff-reader__dot handoff-reader__dot--live' : 'handoff-reader__dot'}
      />
      <span className="handoff-reader__session-words">
        {isFiledFromShell(handoff)
          ? 'filed from a shell, no session to open'
          : sessionLine(handoff, session)}
      </span>
      <SessionButton handoff={handoff} session={session} />
    </div>
  )
}

/** "1 of 2 steps" and a bar, once any step is ticked. */
function StepProgress({ handoff }: { handoff: Handoff }): React.JSX.Element | null {
  const done = handoff.ticked.length
  const total = handoff.steps.length
  if (done === 0) return null
  return (
    <div className="handoff-reader__progress">
      <span className="handoff-reader__track">
        <i style={{ width: `${(done / total) * 100}%` }} />
      </span>
      {`${done} of ${total} ${total === 1 ? 'step' : 'steps'}`}
    </div>
  )
}

function ReaderFooter(props: HandoffReaderProps): React.JSX.Element {
  const { handoff, waitsOn, nextTitle, onMarkDone } = props
  if (waitsOn.length > 0 && handoff.status === 'open') {
    return (
      <footer className="handoff-reader__footer">
        <Lock aria-hidden="true" className="handoff-reader__footer-icon" />
        <span className="handoff-reader__footer-words">Waits on: {waitsOn.join(', ')}</span>
      </footer>
    )
  }
  return (
    <footer className="handoff-reader__footer">
      <Flag aria-hidden="true" className="handoff-reader__footer-icon" />
      <span className="handoff-reader__footer-words">
        <span>Done when {handoff.doneWhen}</span>
        {nextTitle !== null && <span>Next: {nextTitle}</span>}
      </span>
      {handoff.status === 'open' && (
        <OpenHandoffButtons handoff={handoff} onMarkDone={onMarkDone} />
      )}
    </footer>
  )
}

/** Ticks the next step while one is left, else the whole handoff is the one primary action. */
function OpenHandoffButtons({
  handoff,
  onMarkDone,
}: Pick<HandoffReaderProps, 'handoff' | 'onMarkDone'>) {
  const nextStep = copyStepIndex(handoff)
  const tickNext = () => void useHandoffsStore.getState().tick(handoff.id, nextStep, true)
  return (
    <>
      {nextStep >= 0 && (
        <Button variant="primary" icon={Check} onClick={tickNext}>
          Mark step {nextStep + 1} done
        </Button>
      )}
      <Button
        variant={nextStep >= 0 ? 'secondary' : 'primary'}
        icon={Check}
        shortcut="E"
        onClick={onMarkDone}
      >
        Mark done
      </Button>
    </>
  )
}

/** The first step not ticked: its Copy button carries the C key. */
function copyStepIndex(handoff: Handoff): number {
  return handoff.steps.findIndex((_, index) => !handoff.ticked.includes(index))
}

/** One handoff in full: where it came from, why, its steps on a numbered rail, and what ends it. */
export function HandoffReader(props: HandoffReaderProps): React.JSX.Element {
  const { handoff, session } = props
  return (
    <article className="handoff-reader" aria-label={handoff.title}>
      <div className="handoff-reader__body">
        {handoff.status === 'done' && <DoneBanner handoff={handoff} />}
        <h2 className="handoff-reader__title">{handoff.title}</h2>
        <ReaderSession handoff={handoff} session={session} />
        <p className="handoff-reader__why">{handoff.why}</p>
        <StepProgress handoff={handoff} />
        <ol className="handoff-reader__steps">
          {handoff.steps.map((_, index) => (
            <HandoffStep
              key={index}
              handoff={handoff}
              index={index}
              copiesWithKey={index === copyStepIndex(handoff)}
            />
          ))}
        </ol>
      </div>
      <ReaderFooter {...props} />
    </article>
  )
}
