import React, { forwardRef } from 'react'
import { MessageSquare, Plus } from 'lucide-react'
import { Button, Kbd, SegmentedControl } from '@terminator/extension-ui'
import { DeskSearch } from './DeskSearch'
import { useStartWorkStore } from './start-work'
import { startChat } from '../../terminal/chat'
import { useHomeView, type HomeViewName } from './home-view'
import { InsightsBar } from './InsightsBar'
import { useHomeLayout } from './home-layout'
import type { HomeLayout } from '../../../../core-shared/src/schemas/settings.schema'

const viewsFor = (layout: HomeLayout) =>
  [
    { value: 'desk', label: layout === 'tasks' ? 'Today' : 'Desk' },
    { value: 'insights', label: 'Insights' },
    { value: 'scheduled', label: 'Scheduled' },
  ] as const

/** "Saturday 18 October". */
function deskDate(now: number): string {
  const day = new Date(now)
  const formatPart = (options: Intl.DateTimeFormatOptions): string =>
    day.toLocaleDateString('en-GB', options)
  return `${formatPart({ weekday: 'long' })} ${formatPart({ day: 'numeric' })} ${formatPart({ month: 'long' })}`
}

const openStartWork = (): void => useStartWorkStore.getState().openLauncher()

/** Search, New chat and Start work on the Desk; the time window and repo filter on Insights; a new run on
 * Scheduled. */
const DeskHeaderTools = forwardRef<HTMLInputElement, { view: HomeViewName }>(
  function DeskHeaderTools({ view }, searchRef) {
    if (view === 'insights') return <InsightsBar />
    if (view === 'scheduled')
      return (
        <Button
          variant="primary"
          icon={Plus}
          onClick={() => useStartWorkStore.getState().openScheduledRun()}
        >
          New scheduled run
        </Button>
      )
    return (
      <>
        <DeskSearch ref={searchRef} />
        <Button icon={MessageSquare} onClick={() => void startChat()}>
          New chat <Kbd>⌘⌥N</Kbd>
        </Button>
        <Button variant="primary" icon={Plus} className="hd__start" onClick={openStartWork}>
          Start work <Kbd>⌘N</Kbd>
        </Button>
      </>
    )
  }
)

/** Home's title and date, the Desk | Insights | Scheduled switch, and the view's own tools. */
export const DeskHeader = forwardRef<HTMLInputElement, { now: number }>(function DeskHeader(
  { now },
  searchRef
) {
  const layout = useHomeLayout()
  const view = useHomeView((s) => s.view)
  const show = useHomeView((s) => s.show)
  return (
    <header className="hd">
      <h1 className="hd__title">Home</h1>
      <span className="hd__date">{deskDate(now)}</span>
      <SegmentedControl<HomeViewName>
        label="View"
        options={viewsFor(layout)}
        value={view}
        onChange={show}
        size="sm"
      />
      <span className="hd__spacer" />
      <DeskHeaderTools view={view} ref={searchRef} />
    </header>
  )
})
