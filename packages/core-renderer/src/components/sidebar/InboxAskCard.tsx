import React from 'react'
import { Button, Kbd } from '@terminator/extension-ui'
import type { DeskAsk } from '../../home/core-asks'
import { askingLaneOf } from '../../home/ask-threads'
import type { WorkThread } from '../../home/work-threads'
import { useExtensionRegistry } from '../../extensions/registry'
import { openAsk, runAskAction } from '../home/desk-actions'
import { ageLabel } from '../../home/desk-order'
import { StateGlyph } from '../home/StateGlyph'
import { useAsksOnHome } from '../home/asks-on-home'
import { laneLabel } from './inbox'

const MAX_CHOICES = 4
const ASKING_PREFIX = /^Needs you: /

/** The numbered choices the card offers; past four the card shows only Open. */
export function visibleChoices(ask: DeskAsk | undefined): NonNullable<DeskAsk['choices']> {
  const choices = ask?.choices ?? []
  return choices.length > MAX_CHOICES ? [] : choices
}

function questionOf(thread: WorkThread, ask: DeskAsk | undefined): string {
  return ask?.detail || thread.nowLine.replace(ASKING_PREFIX, '')
}

/** Whether Home is on screen and lists this ask with its answers, so the Inbox leaves it to Home. */
export function answeredOnHome(
  ask: DeskAsk | undefined,
  tabId: string | null,
  listed: ReadonlySet<string>
): boolean {
  return ask !== undefined && tabId === 'core.home' && listed.has(ask.id)
}

interface AskBodyProps {
  thread: WorkThread
  ask: DeskAsk | undefined
  now: number
}

/** The glyph, the full question, then "api · fix-login · Needs you · 4 min"; what a click opens.
 *  A guessed ask keeps the glyph's dashed ring. */
export function AskBody({ thread, ask, now }: AskBodyProps): React.JSX.Element {
  const lane = askingLaneOf(thread, ask)
  const since = ask ? ask.since : new Date(thread.lastActivity).toISOString()
  const where = lane ? laneLabel(lane) : thread.title
  return (
    <>
      <StateGlyph state={thread.state} inferred={ask?.inferred ?? thread.inferred} />
      <span className="inbox-ask__question">{questionOf(thread, ask)}</span>
      <span className="inbox-ask__meta">{`${where} · Needs you · ${ageLabel(since, now)}`}</span>
    </>
  )
}

interface AskActionsProps {
  ask: DeskAsk | undefined
  /** Opens the work item when no ask is known. */
  onOpenThread: () => void
}

/** What the card can do in place: each numbered choice (or an extension ask's primary action), then
 *  Open. On Home the answers stay on Home, so one question shows one set of answers. */
export function AskActions({ ask, onOpenThread }: AskActionsProps): React.JSX.Element {
  const tabId = useExtensionRegistry((s) => s.activeGlobalTabId)
  const listed = useAsksOnHome((s) => s.ids)
  const homeShown = answeredOnHome(ask, tabId, listed)
  return (
    <div className="inbox-ask__actions">
      {homeShown ? (
        <span className="inbox-ask__elsewhere">Answer on Home</span>
      ) : (
        <AskAnswers ask={ask} />
      )}
      <Button size="sm" variant="ghost" onClick={() => (ask ? void openAsk(ask) : onOpenThread())}>
        Open
      </Button>
    </div>
  )
}

/** Each numbered choice, or an extension ask's primary action. */
function AskAnswers({ ask }: { ask: DeskAsk | undefined }): React.JSX.Element | null {
  if (!ask) return null
  const choices = visibleChoices(ask)
  const primary =
    ask.source !== 'core' && !ask.choices ? ask.actions.find((a) => a.primary) : undefined
  return (
    <>
      {choices.map((choice) => (
        <Button
          key={choice.number}
          size="sm"
          className="inbox-ask__choice"
          onClick={() => void runAskAction(ask, `choice-${choice.number}`)}
        >
          <Kbd>{choice.number}</Kbd>
          {choice.label}
        </Button>
      ))}
      {primary && (
        <Button size="sm" onClick={() => void runAskAction(ask, primary.id)}>
          {primary.label}
        </Button>
      )}
    </>
  )
}
