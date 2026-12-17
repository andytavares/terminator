import React, { useEffect, useRef } from 'react'
import { ListChecks, Search } from 'lucide-react'
import { Chip, EmptyState, Kbd, SegmentedControl } from '@terminator/extension-ui'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import type { SessionFacts } from '../../sidebar/session-facts'
import { useSessionFacts } from '../session/useSessionFacts'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { useExtensionRegistry } from '../../extensions/registry'
import { openHandoffSession, sessionOfHandoff } from './handoff-session'
import { groupBySession, unfinishedAfter } from './handoff-order'
import { HandoffRow } from './HandoffRow'
import { HandoffReader } from './HandoffReader'
import {
  blockerNumberOf,
  doneInLastMonth,
  onHandoffKeyDown,
  useHandoffActions,
  useHandoffQueue,
  type HandoffQueue,
} from './use-handoff-queue'
import '../screen-chrome.css'
import './HandoffsScreen.css'

const LAYOUT_OPTIONS = [
  { value: 'order', label: 'Order' },
  { value: 'session', label: 'By session' },
] as const

const NOTHING_TO_DO =
  'When an agent needs you to do something outside its terminal, like merge a pull request, its steps land here.'

/** "2 handoffs wait on you.": the page's headline, from the open handoffs. */
function headlineWords(open: number): string {
  if (open === 0) return 'Nothing waits on you.'
  return open === 1 ? '1 handoff waits on you.' : `${open} handoffs wait on you.`
}

/** "1 waits on another", or in Done "2 done in the last 30 days". */
function metaWords(queue: HandoffQueue): string {
  if (queue.view === 'done')
    return `${doneInLastMonth(queue.done, Date.now())} done in the last 30 days`
  const waiting = queue.open.filter((h) => unfinishedAfter(h, queue.all).length > 0).length
  return waiting > 0 ? `${waiting} waits on another` : ''
}

/** "api-gateway · rate-limits": the session a group of handoffs came from. */
function groupLabel(handoff: Handoff): string {
  return [handoff.workspaceName, handoff.branch].filter(Boolean).join(' · ') || handoff.projectDir
}

function FilterField(props: { queue: HandoffQueue; inputRef: React.Ref<HTMLInputElement> }) {
  const { queue, inputRef } = props
  return (
    <label className="wall__search handoffs-screen__filter">
      <Search aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        aria-label="Filter handoffs"
        placeholder="Filter handoffs"
        value={queue.filter}
        onChange={(event) => queue.setFilter(event.target.value)}
      />
      <Kbd>/</Kbd>
    </label>
  )
}

/** Order or By session; only while there is a list to arrange. */
function ArrangeControl({ queue }: { queue: HandoffQueue }): React.JSX.Element | null {
  if (queue.listed.length === 0) return null
  return (
    <SegmentedControl
      label="Arrange"
      options={LAYOUT_OPTIONS}
      value={queue.layout}
      onChange={queue.setLayout}
    />
  )
}

function HandoffsBar(props: { queue: HandoffQueue; inputRef: React.Ref<HTMLInputElement> }) {
  const { queue } = props
  const viewOptions = [
    { value: 'open', label: `Open ${queue.open.length}` },
    { value: 'done', label: `Done ${queue.done.length}` },
  ] as const
  const meta = metaWords(queue)
  return (
    <header className="wall__head">
      <div className="wall__head-text">
        <h1 className="wall__headline">{headlineWords(queue.open.length)}</h1>
        {meta !== '' && <p className="wall__meta">{meta}</p>}
      </div>
      <FilterField queue={queue} inputRef={props.inputRef} />
      <SegmentedControl
        label="Show"
        options={viewOptions}
        value={queue.view}
        onChange={queue.setView}
      />
      <ArrangeControl queue={queue} />
    </header>
  )
}

function HandoffQueueRows({
  queue,
  handoffs,
  showPlace,
}: {
  queue: HandoffQueue
  handoffs: Handoff[]
  showPlace: boolean
}) {
  return handoffs.map((handoff) => (
    <HandoffRow
      key={handoff.id}
      handoff={handoff}
      number={queue.listed.indexOf(handoff) + 1}
      blockerNumber={blockerNumberOf(handoff, queue.all, queue.open)}
      showPlace={showPlace}
      selected={handoff === queue.selected}
      onSelect={() => useHandoffsStore.getState().focus(handoff.id)}
    />
  ))
}

function QueueList({ queue }: { queue: HandoffQueue }): React.JSX.Element {
  if (queue.shown.length === 0) {
    return <p className="handoffs-screen__no-match">No handoff matches "{queue.filter}"</p>
  }
  if (queue.layout === 'order')
    return <HandoffQueueRows queue={queue} handoffs={queue.shown} showPlace />
  return (
    <>
      {groupBySession(queue.shown).map((group) => (
        <div key={group.sessionKey} className="handoffs-screen__group">
          <h3 className="handoffs-screen__group-heading">
            {groupLabel(group.handoffs[0])}{' '}
            <span className="handoffs-screen__group-count">{group.handoffs.length}</span>
          </h3>
          <HandoffQueueRows queue={queue} handoffs={group.handoffs} showPlace={false} />
        </div>
      ))}
    </>
  )
}

function HandoffKeyHint({ keys, words }: { keys: string[]; words: string }): React.JSX.Element {
  return (
    <span className="handoffs-screen__hint">
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
      {words}
    </span>
  )
}

function HandoffKeyHints({ view }: { view: HandoffQueue['view'] }): React.JSX.Element {
  return (
    <div className="handoffs-screen__hints">
      <HandoffKeyHint keys={['J', 'K']} words="move" />
      {view === 'open' ? (
        <>
          <HandoffKeyHint keys={['E']} words="mark done" />
          <HandoffKeyHint keys={['O']} words="open session" />
          <HandoffKeyHint keys={['C']} words="copy command" />
        </>
      ) : (
        <HandoffKeyHint keys={['R']} words="reopen" />
      )}
    </div>
  )
}

function NothingDone({ queue }: { queue: HandoffQueue }): React.JSX.Element {
  return (
    <EmptyState
      icon={ListChecks}
      heading="No handoff is done yet"
      description="When you or an agent marks a handoff done, it moves here."
      actions={[{ label: 'Show open', onSelect: () => queue.setView('open') }]}
    />
  )
}

/** A greyed handoff row that shows what lands here. */
function ExampleHandoff(): React.JSX.Element {
  return (
    <div className="wall__example handoff-row" aria-hidden="true">
      <span className="handoff-row__number">1</span>
      <span className="handoff-row__title">Merge pull request #3, then rotate the API key</span>
      <span className="handoff-row__age">12 m</span>
      <span className="handoff-row__sub">
        <span className="handoff-row__place">api-gateway · docs/tidy · 3 steps</span>
        <Chip>Example</Chip>
      </span>
    </div>
  )
}

function EmptyQueue({ queue }: { queue: HandoffQueue }): React.JSX.Element {
  if (queue.view === 'done') return <NothingDone queue={queue} />
  const showDone = {
    label: `Show done (${queue.done.length})`,
    onSelect: () => queue.setView('done'),
  }
  const goHome = {
    label: 'Go to Home',
    onSelect: () => useExtensionRegistry.getState().setActiveGlobalTab('core.home'),
  }
  return (
    <div className="handoffs-screen__empty">
      <ExampleHandoff />
      <EmptyState
        icon={ListChecks}
        description={NOTHING_TO_DO}
        actions={[queue.done.length > 0 ? showDone : goHome]}
        hint="You'll get a notice when a new one arrives."
      />
    </div>
  )
}

interface BodyProps {
  queue: HandoffQueue
  facts: SessionFacts[]
  markDone: (handoff: Handoff) => void
  onKeyDown: (event: React.KeyboardEvent) => void
}

function SelectedReader({ queue, facts, markDone }: BodyProps): React.JSX.Element | null {
  const { selected } = queue
  if (selected === undefined) return null
  const next = queue.view === 'open' ? queue.open[queue.open.indexOf(selected) + 1] : undefined
  return (
    <HandoffReader
      key={selected.id}
      handoff={selected}
      session={sessionOfHandoff(selected, facts)}
      waitsOn={unfinishedAfter(selected, queue.all).map((h) => h.title)}
      nextTitle={next?.title ?? null}
      onMarkDone={() => markDone(selected)}
    />
  )
}

function HandoffsBody(props: BodyProps): React.JSX.Element {
  const { queue } = props
  if (queue.listed.length === 0) return <EmptyQueue queue={queue} />
  return (
    <div className="handoffs-screen__body" onKeyDown={props.onKeyDown}>
      <section className="handoffs-screen__queue" aria-label="Queue">
        <div className="handoffs-screen__rows">
          <QueueList queue={queue} />
        </div>
        <HandoffKeyHints view={queue.view} />
      </section>
      <SelectedReader {...props} />
    </div>
  )
}

/** Every handoff from every session: a queue in the order to do them, and the selected one in full. */
export function HandoffsScreen(): React.JSX.Element {
  const queue = useHandoffQueue()
  const facts = useSessionFacts()
  const filterRef = useRef<HTMLInputElement>(null)
  const { markDone, run } = useHandoffActions({
    queue,
    openSessionOf: (handoff) =>
      openHandoffSession({ handoff, session: sessionOfHandoff(handoff, facts) }),
    focusFilter: () => filterRef.current?.focus(),
  })
  useEffect(() => () => useHandoffsStore.getState().focus(null), [])
  return (
    <div className="wall handoffs-screen">
      <HandoffsBar queue={queue} inputRef={filterRef} />
      <HandoffsBody
        queue={queue}
        facts={facts}
        markDone={markDone}
        onKeyDown={onHandoffKeyDown(run)}
      />
    </div>
  )
}
