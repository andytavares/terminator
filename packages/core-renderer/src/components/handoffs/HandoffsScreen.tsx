import React, { useEffect, useMemo, useState } from 'react'
import { SegmentedControl } from '@terminator/extension-ui'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import type { SessionFacts } from '../../sidebar/session-facts'
import { useSessionFacts } from '../session/useSessionFacts'
import { useHandoffsStore } from '../../stores/handoffs.store'
import { HandoffCard, sessionOfHandoff } from './HandoffCard'
import { groupBySession, orderHandoffs, unfinishedAfter } from './handoff-order'
import '../screen-chrome.css'
import './HandoffsScreen.css'

type View = 'open' | 'done'
type Layout = 'order' | 'session'

const LAYOUT_OPTIONS = [
  { value: 'order', label: 'Order' },
  { value: 'session', label: 'By session' },
] as const

const EMPTY_TEXT: Record<View, string> = {
  open: 'Nothing to do. Agents put steps for you here.',
  done: 'No handoff is done yet.',
}

/** What every card on the screen reads besides its own handoff. */
interface CardContext {
  all: Handoff[]
  facts: SessionFacts[]
  /** The card shown with its steps. */
  openId: string | undefined
}

function viewOptionsOf(openCount: number, doneCount: number) {
  return [
    { value: 'open', label: `Open ${openCount}` },
    { value: 'done', label: `Done ${doneCount}` },
  ] as const
}

function doneNewestFirst(handoffs: Handoff[]): Handoff[] {
  const done = handoffs.filter((h) => h.status === 'done')
  return done.sort((a, b) => (b.doneAt ?? '').localeCompare(a.doneAt ?? ''))
}

/** "api-gateway · rate-limits": the session a group of handoffs came from. */
function groupLabel(handoff: Handoff): string {
  return [handoff.workspaceName, handoff.branch].filter(Boolean).join(' · ') || handoff.projectDir
}

function HandoffCards({ handoffs, context }: { handoffs: Handoff[]; context: CardContext }) {
  return handoffs.map((handoff) => (
    <HandoffCard
      key={handoff.id}
      handoff={handoff}
      session={sessionOfHandoff(handoff, context.facts)}
      waitsOn={unfinishedAfter(handoff, context.all)}
      initiallyOpen={handoff.id === context.openId}
    />
  ))
}

function HandoffList(props: { handoffs: Handoff[]; layout: Layout; context: CardContext }) {
  const { handoffs, layout, context } = props
  if (layout === 'order') return <HandoffCards handoffs={handoffs} context={context} />
  return groupBySession(handoffs).map((group) => (
    <section key={group.sessionKey} className="handoffs-screen__group">
      <h3 className="handoffs-screen__group-heading">{groupLabel(group.handoffs[0])}</h3>
      <HandoffCards handoffs={group.handoffs} context={context} />
    </section>
  ))
}

function HandoffsBody(props: {
  handoffs: Handoff[]
  view: View
  layout: Layout
  context: CardContext
}) {
  const { handoffs, view, layout, context } = props
  if (handoffs.length === 0) return <p className="handoffs-screen__empty">{EMPTY_TEXT[view]}</p>
  return <HandoffList handoffs={handoffs} layout={layout} context={context} />
}

/** Every handoff, and the open ones in the order to do them and the done ones newest first. */
function useHandoffLists() {
  const handoffs = useHandoffsStore((s) => s.handoffs)
  const focusedId = useHandoffsStore((s) => s.focusedId)
  const open = useMemo(() => orderHandoffs(handoffs), [handoffs])
  const done = useMemo(() => doneNewestFirst(handoffs), [handoffs])
  return { handoffs, focusedId, open, done }
}

/** Every handoff from every session: the open ones in the order to do them, or the done ones. */
export function HandoffsScreen(): React.JSX.Element {
  const { handoffs, focusedId, open, done } = useHandoffLists()
  const facts = useSessionFacts()
  const [view, setView] = useState<View>('open')
  const [layout, setLayout] = useState<Layout>('order')
  const shown = view === 'open' ? open : done
  const viewOptions = viewOptionsOf(open.length, done.length)
  const focused = shown.find((each) => each.id === focusedId)
  const context = { all: handoffs, facts, openId: (focused ?? shown[0])?.id }
  useEffect(() => () => useHandoffsStore.getState().focus(null), [])
  return (
    <div className="wall">
      <div className="wall__bar">
        <h2 className="wall__title">Handoffs</h2>
        <span className="wall__meta">{open.length} open, in the order to do them</span>
        <SegmentedControl label="Show" options={viewOptions} value={view} onChange={setView} />
        <SegmentedControl
          label="Arrange"
          options={LAYOUT_OPTIONS}
          value={layout}
          onChange={setLayout}
        />
      </div>
      <div className="handoffs-screen__list">
        <HandoffsBody handoffs={shown} view={view} layout={layout} context={context} />
      </div>
    </div>
  )
}
