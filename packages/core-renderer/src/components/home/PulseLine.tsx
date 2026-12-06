import React from 'react'
import { TASK_STATES, type TaskState } from '../../home/task-state'
import { useDeskFilter } from './desk-filter'
import { StateGlyph } from './StateGlyph'
import { PlanStrip } from './PlanStrip'
import { WaitedOnYou } from './SummaryLine'
import type { DeskState } from './useDeskModel'

/** Needs you is counted once, in its own section's heading, so the line leaves it out. */
const PULSE_STATES = TASK_STATES.filter((state) => state !== 'needs-you')

const WORDS: Record<Exclude<TaskState, 'needs-you'>, string> = {
  running: 'running',
  waiting: 'waiting on others',
  quiet: 'quiet',
  done: 'done',
}

/** Each state counts the open tasks in it. */
function pulseCounts(desk: Pick<DeskState, 'threads'>): Record<TaskState, number> {
  const live = desk.threads.filter((thread) => !thread.archived)
  return Object.fromEntries(
    TASK_STATES.map((state) => [state, live.filter((t) => t.state === state).length])
  ) as Record<TaskState, number>
}

/** The status line: the states other than Needs you as counts, the empty ones left out, each
 *  narrowing Home to its state; then the wait of the day and the plan's buttons. */
export function PulseLine({
  desk,
}: {
  desk: Pick<DeskState, 'threads' | 'now'>
}): React.JSX.Element {
  const pressed = useDeskFilter((s) => s.taskState)
  const setTaskState = useDeskFilter((s) => s.setTaskState)
  const counts = pulseCounts(desk)
  return (
    <div className="pulse" role="group" aria-label="Task states">
      {PULSE_STATES.filter((state) => counts[state] > 0).map((state) => (
        <button
          key={state}
          type="button"
          className="pulse__count"
          aria-pressed={pressed === state}
          onClick={() => setTaskState(pressed === state ? null : state)}
        >
          <span aria-hidden="true" className="pulse__glyph">
            <StateGlyph state={state} />
          </span>
          <b>{counts[state]}</b> {WORDS[state]}
        </button>
      ))}
      <WaitedOnYou now={desk.now} className="pulse__fact" />
      <PlanStrip now={desk.now} />
    </div>
  )
}
