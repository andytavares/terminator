import React, { Suspense, lazy, useEffect } from 'react'
import { PulseLine } from './PulseLine'
import { NeedsYou } from './NeedsYou'
import { TaskList } from './TaskList'
import { HomeFooter } from './HomeFooter'
import { FirstRun, useFirstTaskUse, useIsFirstRun } from './FirstRun'
import { HomeHandoffs } from '../handoffs/HomeHandoffs'
import { useDeskFilter } from './desk-filter'
import { usePlanSheet } from './plan-sheet'
import type { DeskController } from './use-desk-controller'
import type { DeskState } from './useDeskModel'
import './TasksBody.css'

const PlanSheet = lazy(() => import('./PlanSheet').then((m) => ({ default: m.PlanSheet })))

export interface TasksBodyProps {
  desk: DeskState & { searching: boolean }
  controller: DeskController
}

/** Closing Home closes the sheet, so the sheet never waits open for the next visit. */
function useSheetOpen(): boolean {
  const open = usePlanSheet((s) => s.open)
  useEffect(() => () => usePlanSheet.getState().hide(), [])
  return open
}

/** First run shows only with no workspace and nothing else on Home: a scratch terminal or a run
 * with no workspace still shows. Records a use once the first task appears after it. */
function useFirstRunOf(desk: TasksBodyProps['desk']): boolean {
  const firstRun = useIsFirstRun() && desk.asks.length === 0 && desk.allThreads.length === 0
  useFirstTaskUse(firstRun, desk.allThreads.length)
  return firstRun
}

/** Home's Tasks layout: the status line, what needs you, then the tasks in a fixed order. */
export function TasksBody({ desk, controller }: TasksBodyProps): React.JSX.Element {
  const pressed = useDeskFilter((s) => s.taskState)
  const sheetOpen = useSheetOpen()
  const firstRun = useFirstRunOf(desk)
  const showQueue = pressed === null || pressed === 'needs-you'
  const quietWhileSearching = desk.asks.length === 0 && desk.searching
  if (firstRun) {
    return (
      <div className="desk__body tasks-body">
        <FirstRun />
      </div>
    )
  }
  return (
    <div className="desk__body tasks-body">
      <PulseLine desk={desk} />
      {showQueue && !quietWhileSearching && (
        <NeedsYou desk={desk} cursor={controller.cursor} handlers={controller.handlers} />
      )}
      {showQueue && <HomeHandoffs />}
      {pressed !== 'needs-you' && <TaskList />}
      <HomeFooter />
      {sheetOpen && (
        <Suspense fallback={null}>
          <PlanSheet now={desk.now} />
        </Suspense>
      )}
    </div>
  )
}
