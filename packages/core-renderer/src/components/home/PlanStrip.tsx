import React from 'react'
import { plural } from '@terminator/extension-sdk/plain'
import { Button } from '@terminator/extension-ui'
import { FOCUS_LIMIT, localDateKey } from '../../home/focus'
import { useFocusStore } from '../../home/focus-store'
import { usePlan } from './usePlan'
import { usePlanSheet } from './plan-sheet'

/** The plan's offer, for the end of the status line: what it is for and its two buttons, hidden once today's plan is started or skipped. */
export function PlanStrip({ now }: { now: number }): React.JSX.Element | null {
  const dismissedOn = useFocusStore((s) => s.planDismissedOn)
  const dismissPlan = useFocusStore((s) => s.dismissPlan)
  const carried = usePlan(now).carried.length
  if (dismissedOn === localDateKey(now)) return null
  const carriedNote = carried > 0 ? `${carried} ${plural(carried, 'task')} carried over · ` : ''
  return (
    <span className="plan-strip__actions">
      <span className="plan-strip__hint">{`Pick up to ${FOCUS_LIMIT} tasks to focus on today.`}</span>
      <Button
        size="sm"
        title={`${carriedNote}pick up to ${FOCUS_LIMIT} to focus on · press P`}
        aria-keyshortcuts="P"
        onClick={() => usePlanSheet.getState().show()}
      >
        Plan today
      </Button>
      <Button size="sm" variant="ghost" onClick={() => dismissPlan(Date.now())}>
        Skip today
      </Button>
    </span>
  )
}
