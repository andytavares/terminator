import React from 'react'
import { ArrowRight } from 'lucide-react'
import { plural } from '@terminator/extension-sdk/plain'
import { LivePreview } from '../session/LivePreview'
import { StateGlyph } from './StateGlyph'
import { useExtensionRegistry } from '../../extensions/registry'
import { revealSession } from '../../terminal/navigate-to-session'
import type { SessionFacts } from '../../sidebar/session-facts'

/** Home shows this many live terminals; the Wall shows them all. */
const LIVE_NOW_LIMIT = 3

const openWall = (): void => useExtensionRegistry.getState().setActiveGlobalTab('core.overview')

/** One working terminal, read-only: its name and repo, then its live screen. A press opens it. */
function LiveTerminal({ facts }: { facts: SessionFacts }): React.JSX.Element {
  return (
    <article className="live-now__tile" aria-label={facts.name}>
      <button
        type="button"
        className="live-now__cap"
        onClick={() => revealSession(facts.sessionId)}
      >
        <StateGlyph state="running" />
        <b>{facts.name}</b>
        {facts.projectName && <span>{facts.projectName}</span>}
      </button>
      <LivePreview sessionId={facts.sessionId} className="live-now__preview" />
    </article>
  )
}

/** A greyed example terminal. Start work in the top bar is the page's one action. */
function NothingLive(): React.JSX.Element {
  return (
    <>
      <div className="live-now__tile live-now__tile--example" aria-hidden="true">
        <span className="live-now__cap">
          <b>Your task</b>
          <span>your-repo</span>
        </span>
        <pre className="live-now__example-lines">{'❯ npm test\n14 passed'}</pre>
      </div>
      <p className="live-now__empty">No terminal is working now. Start work sets one going.</p>
    </>
  )
}

/** Up to three working terminals, with the way to the Wall for the rest. */
export function LiveNow({ working }: { working: readonly SessionFacts[] }): React.JSX.Element {
  return (
    <section className="live-now" aria-label="Live now">
      <div className="today-sect">
        <h2>Live now</h2>
        <span className="today-sect__count">
          {`${working.length} ${plural(working.length, 'terminal')}`}
        </span>
        <button type="button" className="today-sect__link" onClick={openWall}>
          Wall <ArrowRight aria-hidden="true" />
        </button>
      </div>
      {working.length === 0 && <NothingLive />}
      {working.slice(0, LIVE_NOW_LIMIT).map((facts) => (
        <LiveTerminal key={facts.sessionId} facts={facts} />
      ))}
    </section>
  )
}
