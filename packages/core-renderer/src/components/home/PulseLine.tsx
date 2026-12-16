import React from 'react'
import { TASK_STATES, type TaskState } from '../../home/task-state'
import { useDeskFilter } from './desk-filter'
import { StateGlyph } from './StateGlyph'
import { PlanStrip } from './PlanStrip'
import { WaitedOnYou } from './WaitedOnYou'
import type { DeskState } from './useDeskModel'

const WORDS: Record<TaskState, string> = {
  'needs-you': 'needs you',
  running: 'running',
  waiting: 'waiting on others',
  quiet: 'quiet',
  done: 'done',
}

/** "Saturday 18 October". */
function deskDate(now: number): string {
  const day = new Date(now)
  const formatPart = (options: Intl.DateTimeFormatOptions): string =>
    day.toLocaleDateString('en-GB', options)
  return `${formatPart({ weekday: 'long' })} ${formatPart({ day: 'numeric' })} ${formatPart({ month: 'long' })}`
}

/** Each state counts the open tasks in it. */
export function pulseCounts(desk: Pick<DeskState, 'threads'>): Record<TaskState, number> {
  const live = desk.threads.filter((thread) => !thread.archived)
  return Object.fromEntries(
    TASK_STATES.map((state) => [state, live.filter((t) => t.state === state).length])
  ) as Record<TaskState, number>
}

/** One state's count; pressing it narrows Home to that state, and pressing it again lifts that. */
function PulseCount({ state, count }: { state: TaskState; count: number }): React.JSX.Element {
  const pressed = useDeskFilter((s) => s.taskState)
  const setTaskState = useDeskFilter((s) => s.setTaskState)
  return (
    <button
      type="button"
      className="pulse__count"
      aria-pressed={pressed === state}
      onClick={() => setTaskState(pressed === state ? null : state)}
    >
      <span aria-hidden="true" className="pulse__glyph">
        <StateGlyph state={state} />
      </span>
      <b>{count}</b> {WORDS[state]}
    </button>
  )
}

/** The status line: the date, then every state that has tasks as a count that narrows Home to it,
 *  then the wait of the day and the plan's offer, which needs tasks to pick from. */
export function PulseLine({
  desk,
}: {
  desk: Pick<DeskState, 'threads' | 'now'>
}): React.JSX.Element {
  const counts = pulseCounts(desk)
  const withTasks = TASK_STATES.filter((state) => counts[state] > 0)
  return (
    <div className="pulse" role="group" aria-label="Task states">
      <span className="pulse__date">{deskDate(desk.now)}</span>
      {withTasks.map((state) => (
        <PulseCount key={state} state={state} count={counts[state]} />
      ))}
      <WaitedOnYou now={desk.now} className="pulse__fact" />
      {withTasks.length > 0 && <PlanStrip now={desk.now} />}
    </div>
  )
}
