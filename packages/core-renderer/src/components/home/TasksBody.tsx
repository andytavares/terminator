import React, { Suspense, lazy, useEffect } from 'react'
import { PulseLine } from './PulseLine'
import { NeedsYou } from './NeedsYou'
import { TaskList } from './TaskList'
import { HomeFooter } from './HomeFooter'
import { FirstRun, useFirstTaskUse, useShowsFirstRun } from './FirstRun'
import { TodayHeadline } from './TodayHeadline'
import { LiveNow } from './LiveNow'
import { TodayCard } from './TodayCard'
import { HomeHandoffs } from '../handoffs/HomeHandoffs'
import { useDeskFilter } from './desk-filter'
import { usePlanSheet } from './plan-sheet'
import { useSessionFacts } from '../session/useSessionFacts'
import type { DeskController } from './use-desk-controller'
import type { DeskState } from './useDeskModel'
import './TasksBody.css'

const PlanSheet = lazy(() => import('./PlanSheet').then((m) => ({ default: m.PlanSheet })))

export interface TasksBodyProps {
  desk: DeskState & { searching: boolean; allAskCount: number }
  controller: DeskController
  /** The search field, drawn at the end of the date line. */
  search: React.ReactNode
}

/** Closing Home closes the sheet, so the sheet never waits open for the next visit. */
function useSheetOpen(): boolean {
  const open = usePlanSheet((s) => s.open)
  useEffect(() => () => usePlanSheet.getState().hide(), [])
  return open
}

/** Records a use once the first task appears after first run. */
function useFirstRunOf(desk: TasksBodyProps['desk']): boolean {
  const firstRun = useShowsFirstRun(desk)
  useFirstTaskUse(firstRun, desk.allThreads.length)
  return firstRun
}

function useWorkingSessions() {
  const facts = useSessionFacts()
  return facts.filter((f) => f.state === 'working' && !f.isClosed)
}

/** The left column: the headline, the asks as amber sheets, then the tasks. */
function TodayMain(props: TasksBodyProps & { working: number }): React.JSX.Element {
  const { desk, controller } = props
  const pressed = useDeskFilter((s) => s.taskState)
  const showQueue = pressed === null || pressed === 'needs-you'
  const quietWhileSearching = desk.asks.length === 0 && desk.searching
  return (
    <div className="today__main">
      <TodayHeadline now={desk.now} asks={desk.allAskCount} working={props.working}>
        {props.search}
      </TodayHeadline>
      <PulseLine desk={desk} />
      {showQueue && !quietWhileSearching && (
        <NeedsYou desk={desk} cursor={controller.cursor} handlers={controller.handlers} />
      )}
      {showQueue && <HomeHandoffs />}
      {pressed !== 'needs-you' && <TaskList />}
      <HomeFooter />
    </div>
  )
}

/** Today in two columns: the work on the left, live terminals and today's numbers on the right. */
function Today(props: TasksBodyProps): React.JSX.Element {
  const working = useWorkingSessions()
  return (
    <div className="today">
      <TodayMain {...props} working={working.length} />
      <aside className="today__side" aria-label="Right now">
        <LiveNow working={working} />
        <TodayCard doneToday={props.desk.doneToday} />
      </aside>
    </div>
  )
}

/** Home's Today, or the first-run steps before there is anything to show. */
export function TasksBody(props: TasksBodyProps): React.JSX.Element {
  const sheetOpen = useSheetOpen()
  const firstRun = useFirstRunOf(props.desk)
  return (
    <div className="desk__body tasks-body">
      {firstRun ? <FirstRun /> : <Today {...props} />}
      {sheetOpen && !firstRun && (
        <Suspense fallback={null}>
          <PlanSheet now={props.desk.now} />
        </Suspense>
      )}
    </div>
  )
}
