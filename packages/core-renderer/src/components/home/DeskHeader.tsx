import React from 'react'
import { MessageSquare, Plus } from 'lucide-react'
import { Button, Kbd, SegmentedControl } from '@terminator/extension-ui'
import { useStartWorkStore } from './start-work'
import { startChat } from '../../terminal/chat'
import { useHomeView, type HomeViewName } from './home-view'
import { useDeskSelection } from './desk-selection'
import { InsightsBar } from './InsightsBar'
import { TopBarActions, TopBarTabs } from '../../shell/top-bar-slots'

const VIEWS = [
  { value: 'desk', label: 'Today' },
  { value: 'insights', label: 'Insights' },
  { value: 'scheduled', label: 'Scheduled' },
] as const

const openStartWork = (): void => useStartWorkStore.getState().openLauncher()

/** New chat and Start work on Today; the time window and repo filter on Insights; a new run on
 * Scheduled. First run has its own steps, so it shows none. */
function DeskHeaderTools({ view, firstRun }: { view: HomeViewName; firstRun: boolean }) {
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
  if (firstRun) return null
  return (
    <>
      <Button variant="ghost" icon={MessageSquare} onClick={() => void startChat()}>
        New chat <Kbd>⌘⌥N</Kbd>
      </Button>
      <Button variant="primary" icon={Plus} className="hd__start" onClick={openStartWork}>
        Start work <Kbd>⌘N</Kbd>
      </Button>
    </>
  )
}

/** Home's Today | Insights | Scheduled switch and the view's own tools, in the app's top bar. */
export function DeskHeader({ firstRun }: { firstRun: boolean }): React.JSX.Element {
  const view = useHomeView((s) => s.view)
  const show = useHomeView((s) => s.show)
  const chooseView = (next: HomeViewName) => {
    if (next === 'desk') useDeskSelection.getState().closeThread()
    show(next)
  }
  return (
    <>
      <TopBarTabs>
        <SegmentedControl<HomeViewName>
          label="View"
          options={VIEWS}
          value={view}
          onChange={chooseView}
          size="sm"
        />
      </TopBarTabs>
      <TopBarActions>
        <span className="hd">
          <DeskHeaderTools view={view} firstRun={firstRun} />
        </span>
      </TopBarActions>
    </>
  )
}
