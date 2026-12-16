import React, { Suspense, lazy, useEffect, useMemo, useRef } from 'react'
import { DeskHeader } from './DeskHeader'
import { askMatches, useDeskFilter } from './desk-filter'
import { useHomeView } from './home-view'
import { TasksBody } from './TasksBody'
import { usePlanSheet } from './plan-sheet'
import { useDeskModel, type DeskState } from './useDeskModel'
import { useDeskController, type DeskController } from './use-desk-controller'
import { useDeskKeys } from './use-desk-keys'
import { useOpenRequestedResume } from './desk-selection'
import './HomeScreen.css'

// Shown on demand, so each is its own chunk (https://react.dev/reference/react/lazy).
const Insights = lazy(() => import('./Insights').then((m) => ({ default: m.Insights })))
const ScheduledView = lazy(() =>
  import('./ScheduledView').then((m) => ({ default: m.ScheduledView }))
)

export interface HomeScreenProps {
  /** Quick actions is ⌘P everywhere now; the Desk draws no button for it. */
  onOpenQuickActions?: () => void
}

/** Home loads lazily, so it can mount while someone works a menu; taking focus then would close
 * their place in it. Anywhere else, Home takes focus so its single-letter keys work at once. */
function takeFocusUnlessInAMenu(root: HTMLElement | null): void {
  if (document.activeElement?.closest('[aria-haspopup], [popover]')) return
  root?.focus({ preventScroll: true })
}

/**
 * The launch view: what waits on you, what is in flight, and today.
 *
 * Single-letter keys act while focus is inside this section and never in a field or a terminal.
 */
export function HomeScreen(_props: HomeScreenProps = {}): React.JSX.Element {
  const desk = useShownAsks(useDeskModel())
  const view = useHomeView((s) => s.view)
  const rootRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const controller = useDeskController(desk)
  const onKeyDown = useRootKeys(controller, searchRef)
  useOpenRequestedResume()

  useEffect(() => takeFocusUnlessInAMenu(rootRef.current), [])

  return (
    <section className="desk" aria-label="Home" tabIndex={-1} ref={rootRef} onKeyDown={onKeyDown}>
      <DeskHeader ref={searchRef} now={desk.now} />
      <Suspense fallback={null}>
        {view === 'insights' ? (
          <Insights />
        ) : view === 'scheduled' ? (
          <ScheduledView />
        ) : (
          <TasksBody desk={desk} controller={controller} />
        )}
      </Suspense>
    </section>
  )
}

/** ⌘K goes to the search field; the Desk's own keys are read after it. */
function useRootKeys(
  controller: DeskController,
  searchRef: React.RefObject<HTMLInputElement | null>
) {
  const onDeskKey = useDeskKeys(controller.onCommand)
  return (event: React.KeyboardEvent): void => {
    // The Plan sheet is modal: its keys are its own, and the Desk behind it must not re-render mid-press.
    if (usePlanSheet.getState().open) return
    if (event.metaKey && event.key === 'k') {
      event.preventDefault()
      event.stopPropagation()
      searchRef.current?.focus()
      return
    }
    onDeskKey(event)
  }
}

/** The asks that match the search text; counts and the badge keep counting all of them. */
function useShownAsks(desk: DeskState): DeskState & { searching: boolean } {
  const text = useDeskFilter((s) => s.text)
  return useMemo(
    () => ({
      ...desk,
      asks: desk.asks.filter((ask) => askMatches(ask, text)),
      searching: text.trim() !== '',
    }),
    [desk, text]
  )
}
