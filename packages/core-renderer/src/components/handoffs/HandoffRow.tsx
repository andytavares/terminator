import React from 'react'
import { Check, Lock } from 'lucide-react'
import type { Handoff } from '../../../../core-shared/src/schemas/handoff.schema'
import { compactAge } from '../home/thread-format'
import { useNow } from '../session/useNow'
import './HandoffRow.css'

export interface HandoffRowProps {
  handoff: Handoff
  /** Its place in the order to do them. */
  number: number
  /** The queue number of the open handoff it waits on, or null when it waits on none. */
  blockerNumber: number | null
  /** False under a By-session heading, which already names the workspace and branch. */
  showPlace: boolean
  selected: boolean
  onSelect: () => void
}

const DONE_BY: Record<NonNullable<Handoff['doneBy']>, string> = {
  operator: 'done by you',
  agent: 'checked by the agent',
}

/** "api-gateway · rate-limits · done by you": the row's second line. */
function rowSubLine({ handoff, showPlace }: Pick<HandoffRowProps, 'handoff' | 'showPlace'>) {
  const place = showPlace ? [handoff.workspaceName, handoff.branch] : []
  const doneBy = handoff.doneBy === null ? null : DONE_BY[handoff.doneBy]
  return [...place, handoff.status === 'done' ? doneBy : null].filter(Boolean).join(' · ')
}

/** A done handoff counts its age from when it was done, an open one from when it was filed. */
function ageFrom(handoff: Handoff): string {
  return handoff.status === 'done' && handoff.doneAt !== null ? handoff.doneAt : handoff.createdAt
}

function handoffRowClass({ handoff, blockerNumber, selected }: HandoffRowProps): string {
  const classes = ['handoff-row']
  if (selected) classes.push('handoff-row--selected')
  if (blockerNumber !== null) classes.push('handoff-row--waits')
  if (handoff.status === 'done') classes.push('handoff-row--done')
  return classes.join(' ')
}

/** One handoff in the queue: its number, title, where it came from and how old it is. */
export function HandoffRow(props: HandoffRowProps): React.JSX.Element {
  const { handoff, number, blockerNumber, selected, onSelect } = props
  const subLine = rowSubLine(props)
  const now = useNow()
  return (
    <button
      type="button"
      className={handoffRowClass(props)}
      aria-label={handoff.title}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
    >
      <span className="handoff-row__number" aria-hidden="true">
        {handoff.status === 'done' ? <Check /> : number}
      </span>
      <span className="handoff-row__title">{handoff.title}</span>
      <span className="handoff-row__age">{compactAge(now - Date.parse(ageFrom(handoff)))}</span>
      <span className="handoff-row__sub">
        {blockerNumber !== null && (
          <span className="handoff-row__lock">
            <Lock aria-hidden="true" />
            After {blockerNumber}
          </span>
        )}
        {subLine !== '' && <span className="handoff-row__place">{subLine}</span>}
      </span>
    </button>
  )
}
