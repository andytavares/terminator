import React from 'react'
import type { LucideIcon } from 'lucide-react'
import './extension-ui.css'

/** Whether a thing blocks the merge: blocking, needs attention, ready, or neither. */
export type StateTagState = 'blocking' | 'attention' | 'ready' | 'neutral'

export interface StateTagProps {
  state: StateTagState
  /** The state in words, so colour is never the only signal. */
  label: string
  /** A lucide icon drawn in place of the dot. */
  icon?: LucideIcon
}

/** An outlined pill stating whether something blocks: "Must fix", "2 checks failing". */
export function StateTag({ state, label, icon: Icon }: StateTagProps): React.JSX.Element {
  return (
    <span className="tmui-state-tag" data-state={state}>
      {Icon ? (
        <Icon aria-hidden="true" />
      ) : (
        <span className="tmui-state-tag__dot" aria-hidden="true" />
      )}
      {label}
    </span>
  )
}
